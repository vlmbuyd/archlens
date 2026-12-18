import type { Snapshot } from '../scan';
import type { RouteDef } from './api-js';
import { joinRoute } from './api-js';
import { JVM_EXT, PY_EXT, lineAt } from './lang';

const stripComments = (t: string) =>
  t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:"])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));

/** 어노테이션 인자에서 경로 문자열들 */
function pathsOf(args: string | undefined): string[] {
  if (!args) return [''];
  const named = /\b(?:value|path)\s*=\s*(\{[^}]*\}|\[[^\]]*\]|"[^"]*")/.exec(args);
  const src = named ? named[1] : /^\s*(\{[^}]*\}|\[[^\]]*\]|"[^"]*")/.exec(args)?.[1] ?? (/^\s*\w+\s*=/.test(args) ? '""' : args);
  const list = [...src.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  return list.length ? list : [''];
}

function methodsOf(kind: string, args: string | undefined): string[] {
  if (kind !== 'Request') return [kind.toUpperCase()];
  const m = /method\s*=\s*(\{[^}]*\}|\[[^\]]*\]|[\w.]+)/.exec(args ?? '');
  if (!m) return ['ANY'];
  return [...m[1].matchAll(/(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/g)].map((x) => x[1]);
}

/** Spring (Java, Kotlin) */
export function springRoutes(snap: Snapshot, files: string[]): RouteDef[] {
  const routes: RouteDef[] = [];
  let contextPath = '';
  for (const f of snap.files) {
    if (!/(^|\/)application(-\w+)?\.(ya?ml|properties)$/.test(f) || /\/test\//.test(f)) continue;
    const t = snap.read(f);
    const m = /context-path\s*[:=]\s*["']?([^\s"'#]+)/.exec(t);
    if (m && (!contextPath || /application\.(ya?ml|properties)$/.test(f))) contextPath = m[1];
  }
  for (const file of files) {
    if (!JVM_EXT.test(file)) continue;
    const raw = snap.read(file);
    if (!/Mapping\b/.test(raw)) continue;
    const text = stripComments(raw);
    // 클래스 선언과 그 앞의 어노테이션
    const classRe = /((?:@[\w.]+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)*)(?:(?:public|internal|open|abstract|final|data|sealed|private|protected)\s+)*(class|interface)\s+(\w+)/g;
    const classes: { at: number; name: string; prefix: string[]; skip: boolean }[] = [];
    for (const m of text.matchAll(classRe)) {
      const annos = m[1] ?? '';
      const rm = /@RequestMapping\s*(?:\(((?:[^()]|\([^()]*\))*)\))?/.exec(annos);
      const isCtrl = /@(Rest)?Controller\b/.test(annos) || !!rm;
      const isClient = /@(FeignClient|HttpExchange)\b/.test(annos);
      classes.push({ at: m.index! + m[0].length, name: m[3], prefix: rm ? pathsOf(rm[1]) : [''], skip: !isCtrl || isClient });
    }
    const mapRe = /@(Get|Post|Put|Delete|Patch|Request)Mapping\b\s*(?:\(((?:[^()]|\([^()]*\))*)\))?/g;
    for (const m of text.matchAll(mapRe)) {
      const at = m.index!;
      const owner = [...classes].reverse().find((c) => c.at <= at);
      if (!owner || owner.skip) continue;
      const after = text.slice(at + m[0].length, at + m[0].length + 600);
      const fn = /\bfun\s+(\w+)|(?<![@\w.])([a-z_]\w*)\s*\(/.exec(after.replace(/@[\w.]+(\s*\((?:[^()]|\([^()]*\))*\))?/g, (s) => ' '.repeat(s.length)));
      const handler = `${owner.name}.${fn?.[1] ?? fn?.[2] ?? '?'}`;
      for (const pre of owner.prefix)
        for (const p of pathsOf(m[2]))
          for (const method of methodsOf(m[1], m[2]))
            routes.push({ file, line: lineAt(raw, at), method, path: joinRoute(contextPath, joinRoute(pre, p)), handler, framework: 'spring' });
    }
  }
  return routes;
}

/** FastAPI, Flask */
export function pythonRoutes(snap: Snapshot, files: string[]): RouteDef[] {
  const routes: RouteDef[] = [];
  for (const file of files) {
    if (!PY_EXT.test(file)) continue;
    const text = snap.read(file);
    if (!/@\w+\.(get|post|put|patch|delete|route|api_route)\(/.test(text)) continue;
    const prefixes = new Map<string, string>();
    for (const m of text.matchAll(/(\w+)\s*=\s*(?:APIRouter|Blueprint)\(([^)]*)\)/g)) {
      prefixes.set(m[1], /(?:prefix|url_prefix)\s*=\s*['"]([^'"]*)['"]/.exec(m[2])?.[1] ?? '');
    }
    const re = /@(\w+)\.(get|post|put|patch|delete|route|api_route)\(\s*['"]([^'"]*)['"]([^)]*)\)\s*\n(?:\s*@[^\n]*\n)*\s*(?:async\s+)?def\s+(\w+)/g;
    for (const m of text.matchAll(re)) {
      const [, recv, kind, path, rest, fn] = m;
      const methods = kind === 'route' || kind === 'api_route' ? ([...(/methods\s*=\s*\[([^\]]*)\]/.exec(rest)?.[1] ?? '"GET"').matchAll(/['"](\w+)['"]/g)].map((x) => x[1].toUpperCase())) : [kind.toUpperCase()];
      for (const method of methods)
        routes.push({ file, line: lineAt(text, m.index!), method, path: joinRoute(prefixes.get(recv) ?? '', path.replace(/<(?:\w+:)?(\w+)>/g, ':$1')), handler: fn, framework: kind === 'route' ? 'flask' : 'fastapi' });
    }
  }
  return routes;
}
