import ts from 'typescript';
import type { Resolver } from './code-js';
import { JS_EXT, SFC_EXT, scriptOf } from './lang';
import type { Snapshot } from '../scan';
import { baseName, dirOf } from '../shared/fsutil';

export interface ClientCall {
  file: string;
  line: number;
  method: string; // GET, POST ... 또는 '?'
  path: string; // 정규화 전 경로 (호스트 뺀 부분)
  host?: string;
  /** 앞쪽에 모르는 값(baseURL 등)이 붙어 있음 */
  unknownPrefix: boolean;
  via: string;
}

export interface RouteDef {
  file: string;
  line: number;
  method: string; // GET ... 또는 ANY
  path: string;
  handler?: string;
  framework: string;
  /** 같은 파일을 어디에 걸었는지 몰라서 앞쪽이 빠졌을 수 있음 */
  partial?: boolean;
}

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
const SERVER_CTORS = /^(new\s+)?(express(\.Router)?|Router|express\.default|fastify|Fastify|Koa|KoaRouter|Hono|OpenAPIHono|Elysia|createRouter|polka|restify\.createServer)\s*(<[^>]*>)?\s*\(/;
const SERVER_IMPORTS = /from\s+['"](express|fastify|koa|@koa\/router|koa-router|hono|elysia|polka|restify)['"]|require\(\s*['"](express|fastify|koa|hono)['"]\s*\)/;
const FETCH_LIKE = /^(fetch|\$fetch|ofetch|ky|request|fetcher|http|api|apiFetch|apiRequest|\w*(?:Fetch|Fetcher|Request|Api|API|Client|Http))$/;
const SWR_LIKE = /^(useSWR|useSWRImmutable|useSWRInfinite|useFetch|useLazyFetch)$/;
const STATIC_PREFIX = /^\/(static|assets|images?|img|fonts|icons?|favicon|public|_next|__)/;

/** 모든 JS 파일의 문자열 상수 (API 경로 상수를 다른 파일에 모아 두는 경우가 많습니다) */
export type ConstTable = Map<string, string | null>; // null = 이름이 겹쳐 쓸 수 없음

const kindOf = (file: string) =>
  file.endsWith('.tsx') || SFC_EXT.test(file) ? ts.ScriptKind.TSX : file.endsWith('.jsx') ? ts.ScriptKind.JSX : /\.(m|c)?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;

const parseCache = new WeakMap<Snapshot, Map<string, ts.SourceFile>>();
export function parse(snap: Snapshot, file: string) {
  let m = parseCache.get(snap);
  if (!m) parseCache.set(snap, (m = new Map()));
  let sf = m.get(file);
  if (!sf) {
    sf = ts.createSourceFile(file, scriptOf(file, snap.read(file)), ts.ScriptTarget.Latest, true, kindOf(file));
    m.set(file, sf);
  }
  return sf;
}

const unwrap = (e: ts.Expression): ts.Expression => {
  while (ts.isAsExpression(e) || ts.isParenthesizedExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
  return e;
};

/** 문자열이 될 값을 경로 모양으로 풉니다. ${...} 는 :p 로 바꿉니다 */
function evalString(e: ts.Expression, consts: ConstTable, params = new Set<string>()): { text: string; unknownPrefix: boolean } | undefined {
  e = unwrap(e);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { text: e.text, unknownPrefix: false };
  if (ts.isTemplateExpression(e)) {
    let text = e.head.text;
    let unknownPrefix = false;
    for (const span of e.templateSpans) {
      const v = evalString(span.expression, consts, params);
      if (v && !v.unknownPrefix && !/^:p/.test(v.text)) text += v.text;
      else if (!text && span.literal.text.startsWith('/')) unknownPrefix = true; // `${BASE_URL}/users`
      else if (!text && v && v.unknownPrefix) {
        text = v.text;
        unknownPrefix = true;
      } else text += ':p';
      text += span.literal.text;
    }
    return { text, unknownPrefix };
  }
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const l = evalString(e.left, consts, params);
    const r = evalString(e.right, consts, params);
    if (!l && r?.text.startsWith('/')) return { text: r.text, unknownPrefix: true };
    if (!l) return undefined;
    return { text: l.text + (r && !r.unknownPrefix ? r.text : ':p'), unknownPrefix: l.unknownPrefix };
  }
  if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e)) {
    const name = e.getText();
    const v = consts.get(name);
    if (typeof v === 'string') return { text: v, unknownPrefix: v.startsWith('\u0000') };
    return { text: ':p', unknownPrefix: false };
  }
  if (ts.isCallExpression(e)) {
    // API.USER(id) 처럼 경로를 만드는 함수 상수
    const v = consts.get(e.expression.getText());
    if (typeof v === 'string') return { text: v, unknownPrefix: false };
  }
  return { text: ':p', unknownPrefix: false };
}

function collectConsts(sf: ts.SourceFile, table: ConstTable) {
  const put = (k: string, v: string) => {
    if (table.has(k) && table.get(k) !== v) table.set(k, null);
    else table.set(k, v);
  };
  const local: ConstTable = new Map();
  const visitObj = (prefix: string, obj: ts.ObjectLiteralExpression) => {
    for (const p of obj.properties) {
      if (!ts.isPropertyAssignment(p) || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) continue;
      const key = `${prefix}.${p.name.text}`;
      const init = unwrap(p.initializer);
      if (ts.isObjectLiteralExpression(init)) visitObj(key, init);
      else if (ts.isArrowFunction(init) && !ts.isBlock(init.body)) {
        const v = evalString(init.body as ts.Expression, local);
        if (v && v.text.startsWith('/')) put(key, v.text);
      } else {
        const v = evalString(init, local);
        if (v && (ts.isStringLiteral(init) || ts.isTemplateExpression(init) || ts.isNoSubstitutionTemplateLiteral(init) || ts.isBinaryExpression(init))) put(key, v.text);
      }
    }
  };
  const visit = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isVariableDeclarationList(n.parent) && n.parent.flags & ts.NodeFlags.Const) {
      const init = unwrap(n.initializer);
      if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init) || ts.isTemplateExpression(init)) {
        const v = evalString(init, local);
        if (v) {
          local.set(n.name.text, v.text);
          if (v.text.startsWith('/') || /^https?:\/\//.test(v.text)) put(n.name.text, v.text);
        }
      } else if (ts.isObjectLiteralExpression(init)) visitObj(n.name.text, init);
      else if (ts.isArrowFunction(init) && !ts.isBlock(init.body)) {
        const v = evalString(init.body as ts.Expression, local);
        if (v && v.text.startsWith('/')) put(n.name.text, v.text);
      } else if (/import\.meta\.env|process\.env/.test(init.getText()) && /url|host|base|api|endpoint|server/i.test(n.name.text)) {
        // 환경 변수에서 오는 주소: 앞쪽을 모른다고 표시합니다
        put(n.name.text, '\u0000');
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

export function buildConstTable(snap: Snapshot, jsFiles: string[]): ConstTable {
  const table: ConstTable = new Map();
  for (const f of jsFiles) collectConsts(parse(snap, f), table);
  return table;
}

function pathLike(v: { text: string; unknownPrefix: boolean } | undefined) {
  if (!v) return undefined;
  let text = v.text.replace(/\u0000/g, '');
  let host: string | undefined;
  let unknownPrefix = v.unknownPrefix || v.text.startsWith('\u0000');
  const abs = /^(https?:)?\/\/([^/?#]+)(.*)$/.exec(text);
  if (abs) {
    host = abs[2];
    text = abs[3] || '/';
  } else if (!text.startsWith('/')) {
    if (unknownPrefix && text.length) text = `/${text}`;
    else return undefined;
  }
  text = text.split(/[?#]/)[0];
  if (STATIC_PREFIX.test(text) && !host) return undefined;
  if (/\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|map|woff2?|ttf|mp4|mp3|html?|txt|md|pdf)$/i.test(text)) return undefined;
  if (text === '/' && !host && !unknownPrefix) return undefined;
  if (host && /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/.test(host)) {
    host = undefined;
    unknownPrefix = true;
  }
  return { path: text || '/', host, unknownPrefix };
}

function methodFromOptions(arg: ts.Expression | undefined, consts: ConstTable) {
  if (!arg) return undefined;
  const a = unwrap(arg);
  if (!ts.isObjectLiteralExpression(a)) return undefined;
  for (const p of a.properties) {
    if (ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === 'method') {
      const v = evalString(p.initializer, consts);
      if (v && /^[a-z]+$/i.test(v.text)) return v.text.toUpperCase();
    }
  }
  return undefined;
}

function objProp(arg: ts.Expression | undefined, name: string) {
  if (!arg) return undefined;
  const a = unwrap(arg);
  if (!ts.isObjectLiteralExpression(a)) return undefined;
  for (const p of a.properties) {
    if (ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === name) return p.initializer;
    if (ts.isShorthandPropertyAssignment(p) && p.name.text === name) return p.name;
  }
  return undefined;
}

export interface JsApiResult {
  calls: ClientCall[];
  routes: RouteDef[];
  /** Express류 app.use('/prefix', router) */
  mounts: { file: string; prefix: string; target: string }[];
  nestPrefix?: string;
  /** 다른 파일에서 import 한 axios 인스턴스 이름 -> baseURL */
  instances: Map<string, string | null>;
}

const lineOf = (sf: ts.SourceFile, n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

function nextRoute(file: string): { path: string; methods?: string[] } | undefined {
  const app = /(^|\/)app\/(.*\/)?route\.(ts|js|mjs)$/.exec(file);
  const pagesApi = /(^|\/)pages\/(api\/.*)\.(ts|js|tsx|jsx)$/.exec(file);
  const seg = app ? (app[2] ?? '') : pagesApi ? pagesApi[2].replace(/\/index$/, '') : undefined;
  if (seg === undefined) return undefined;
  const path = `/${seg}`
    .split('/')
    .filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@'))
    .map((s) => (/^\[.*\]$/.test(s) ? ':p' : s))
    .join('/');
  return { path: `/${path}`.replace(/\/$/, '') || '/', methods: pagesApi ? ['ANY'] : undefined };
}

export function analyzeJsApi(snap: Snapshot, files: string[], consts: ConstTable, resolve: Resolver): JsApiResult {
  const out: JsApiResult = { calls: [], routes: [], mounts: [], instances: new Map() };
  // 1차: axios.create 로 만든 인스턴스 (파일을 넘어 쓰므로 미리 모읍니다)
  for (const file of files) {
    const sf = parse(snap, file);
    const visit = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        const init = unwrap(n.initializer);
        if (ts.isCallExpression(init) && /^(axios\.create|ky\.(create|extend)|ofetch\.create|\$fetch\.create|create(Api|Client|Fetch|Http)\w*)$/.test(init.expression.getText())) {
          const opt = init.arguments[0];
          const base = objProp(opt, 'baseURL') ?? objProp(opt, 'prefixUrl') ?? objProp(opt, 'baseUrl');
          const v = base ? evalString(base, consts) : undefined;
          const val = v && !v.unknownPrefix && v.text.startsWith('/') ? v.text : '\u0000';
          const prev = out.instances.get(n.name.text);
          out.instances.set(n.name.text, prev !== undefined && prev !== val ? null : val);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }

  for (const file of files) {
    const sf = parse(snap, file);
    const text = sf.text;
    const serverFile = SERVER_IMPORTS.test(text);
    const receivers = new Map<string, string>(); // 서버 객체 이름 -> 앞에 붙는 경로
    const nr = nextRoute(file);
    if (nr) {
      const methods = new Set<string>();
      for (const st of sf.statements) {
        const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) : undefined;
        if (!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
        if (ts.isFunctionDeclaration(st) && st.name && /^[A-Z]+$/.test(st.name.text)) methods.add(st.name.text);
        if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && /^[A-Z]+$/.test(d.name.text)) methods.add(d.name.text);
        if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) for (const el of st.exportClause.elements) if (/^[A-Z]+$/.test(el.name.text)) methods.add(el.name.text);
      }
      for (const m of nr.methods ?? (methods.size ? [...methods] : ['ANY'])) {
        if (HTTP_METHODS.has(m.toLowerCase()) || m === 'ANY') out.routes.push({ file, line: 1, method: m, path: nr.path, handler: m === 'ANY' ? 'handler' : m, framework: 'next' });
      }
    }

    // 서버 객체 찾기
    const findReceivers = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        const t = unwrap(n.initializer).getText();
        if (SERVER_CTORS.test(t)) {
          const base = /\.basePath\(\s*['"`]([^'"`]+)['"`]/.exec(t)?.[1] ?? '';
          receivers.set(n.name.text, base);
        }
      }
      if (ts.isParameter(n) && ts.isIdentifier(n.name) && n.type && /\b(Express|Application|Router|FastifyInstance|Hono|Elysia|KoaRouter)\b/.test(n.type.getText())) receivers.set(n.name.text, '');
      ts.forEachChild(n, findReceivers);
    };
    findReceivers(sf);
    if (serverFile) for (const name of ['app', 'router', 'server', 'fastify', 'api', 'routes']) if (!receivers.has(name) && new RegExp(`\\b${name}\\s*\\.\\s*(get|post|put|patch|delete|use|route)\\s*\\(`).test(text)) receivers.set(name, '');

    const importOf = new Map<string, string>(); // 지역 이름 -> 모듈 지정자
    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.importClause) {
        const spec = st.moduleSpecifier.text;
        if (st.importClause.name) importOf.set(st.importClause.name.text, spec);
        const nb = st.importClause.namedBindings;
        if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) importOf.set(el.name.text, spec);
        if (nb && ts.isNamespaceImport(nb)) importOf.set(nb.name.text, spec);
      }
    }
    const requireOf = /(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const m of text.matchAll(requireOf)) importOf.set(m[1], m[2]);

    const visit = (n: ts.Node) => {
      // NestJS
      if (ts.isClassDeclaration(n) && n.name) {
        const decos = ts.canHaveDecorators(n) ? ts.getDecorators(n) ?? [] : [];
        const ctrl = decos.find((d) => ts.isCallExpression(d.expression) && /^Controller$/.test(d.expression.expression.getText()));
        if (ctrl && ts.isCallExpression(ctrl.expression)) {
          const a = ctrl.expression.arguments[0];
          const base = a ? (evalString(objProp(a, 'path') ?? a, consts)?.text ?? '') : '';
          for (const mem of n.members) {
            if (!ts.isMethodDeclaration(mem)) continue;
            for (const d of (ts.canHaveDecorators(mem) ? ts.getDecorators(mem) : undefined) ?? []) {
              if (!ts.isCallExpression(d.expression)) continue;
              const name = d.expression.expression.getText();
              if (!/^(Get|Post|Put|Patch|Delete|Head|Options|All)$/.test(name)) continue;
              const sub = d.expression.arguments[0] ? (evalString(d.expression.arguments[0], consts)?.text ?? '') : '';
              out.routes.push({ file, line: lineOf(sf, mem), method: name === 'All' ? 'ANY' : name.toUpperCase(), path: joinRoute(base, sub), handler: `${n.name.text}.${mem.name.getText()}`, framework: 'nest' });
            }
          }
        }
      }
      if (ts.isCallExpression(n)) {
        const callee = n.expression;
        const args = n.arguments;
        const calleeText = callee.getText();
        if (/\.setGlobalPrefix$/.test(calleeText) && args[0]) out.nestPrefix = evalString(args[0], consts)?.text;

        if (ts.isPropertyAccessExpression(callee)) {
          const method = callee.name.text;
          const recv = unwrap(callee.expression);
          // router.route('/x').get(...)
          let recvName = ts.isIdentifier(recv) ? recv.text : undefined;
          let routePrefix = '';
          if (!recvName && ts.isCallExpression(recv) && ts.isPropertyAccessExpression(recv.expression) && recv.expression.name.text === 'route' && ts.isIdentifier(recv.expression.expression)) {
            recvName = recv.expression.expression.text;
            routePrefix = recv.arguments[0] ? (evalString(recv.arguments[0], consts)?.text ?? '') : '';
          }
          if (recvName && receivers.has(recvName)) {
            const base = receivers.get(recvName) ?? '';
            if (method === 'use' && args.length >= 2) {
              const p = evalString(args[0], consts);
              const last = unwrap(args[args.length - 1]);
              if (p && p.text.startsWith('/') && ts.isIdentifier(last)) {
                const spec = importOf.get(last.text);
                const target = spec ? resolve(file, spec)?.file : file;
                if (target) out.mounts.push({ file, prefix: joinRoute(base, p.text), target });
              }
            } else if ((HTTP_METHODS.has(method) || method === 'all') && (routePrefix || args.length >= 2)) {
              const p = routePrefix ? { text: routePrefix } : evalString(args[0], consts);
              if (p && (p.text.startsWith('/') || p.text === '*')) {
                const h = args[args.length - 1];
                const handler = h && (ts.isIdentifier(h) || ts.isPropertyAccessExpression(h)) ? h.getText() : undefined;
                out.routes.push({ file, line: lineOf(sf, n), method: method === 'all' ? 'ANY' : method.toUpperCase(), path: joinRoute(base, p.text), handler, framework: 'express' });
              }
            }
            ts.forEachChild(n, visit);
            return;
          }
          // 클라이언트: api.get('/x'), axios.post('/x', body)
          if (HTTP_METHODS.has(method) && args[0]) {
            const p = pathLike(evalString(args[0], consts));
            if (p) {
              const inst = recvName ? out.instances.get(recvName) : undefined;
              if (inst && inst !== '\u0000' && !p.host) {
                p.path = joinRoute(inst, p.path);
              } else if (inst === '\u0000' || inst === null) p.unknownPrefix = true;
              out.calls.push({ file, line: lineOf(sf, n), method: method.toUpperCase(), ...p, via: calleeText.length > 40 ? method : calleeText });
            }
          } else if (method === 'request' && args[0]) {
            const url = objProp(args[0], 'url');
            const p = url ? pathLike(evalString(url, consts)) : undefined;
            if (p) out.calls.push({ file, line: lineOf(sf, n), method: methodFromOptions(args[0], consts) ?? 'GET', ...p, via: calleeText });
          }
        } else if (ts.isIdentifier(callee)) {
          const name = callee.text;
          if (SWR_LIKE.test(name) && args[0]) {
            const p = pathLike(evalString(args[0], consts));
            if (p) out.calls.push({ file, line: lineOf(sf, n), method: 'GET', ...p, via: name });
          } else if (FETCH_LIKE.test(name) && args[0]) {
            const first = unwrap(args[0]);
            let p = pathLike(evalString(first, consts));
            let method = methodFromOptions(args[1], consts);
            if (!p && ts.isObjectLiteralExpression(first)) {
              const url = objProp(first, 'url');
              p = url ? pathLike(evalString(url, consts)) : undefined;
              method = methodFromOptions(first, consts);
            }
            if (!p && args[1] && (ts.isStringLiteral(first) && /^(GET|POST|PUT|PATCH|DELETE)$/i.test(first.text))) {
              p = pathLike(evalString(args[1], consts));
              method = first.text.toUpperCase();
            }
            if (p) {
              const inst = out.instances.get(name);
              if (inst && inst !== '\u0000' && !p.host) p.path = joinRoute(inst, p.path);
              out.calls.push({ file, line: lineOf(sf, n), method: method ?? (name === 'fetch' || SWR_LIKE.test(name) ? 'GET' : '?'), ...p, via: name });
            }
          }
        }
      }
      if (ts.isNewExpression(n) && n.expression.getText() === 'EventSource' && n.arguments?.[0]) {
        const p = pathLike(evalString(n.arguments[0], consts));
        if (p) out.calls.push({ file, line: lineOf(sf, n), method: 'GET', ...p, via: 'EventSource' });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

export function joinRoute(a: string, b: string) {
  const s = `${a ?? ''}/${b ?? ''}`.replace(/\/{2,}/g, '/');
  const t = s.length > 1 ? s.replace(/\/$/, '') : s;
  return t.startsWith('/') ? t : `/${t}`;
}

export const jsApiFiles = (codeFiles: Iterable<string>) => [...codeFiles].filter((f) => JS_EXT.test(f) || SFC_EXT.test(f));
export const isNextRouteFile = (f: string) => !!nextRoute(f) && !baseName(f).startsWith('_') && !!dirOf(f);
