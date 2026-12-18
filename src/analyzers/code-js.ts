import { builtinModules } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import type { GraphBuilder } from '../builder';
import { fileId } from '../builder';
import type { Snapshot } from '../scan';
import { dirOf, joinPosix, toPosix } from '../shared/fsutil';
import { JS_EXT, SFC_EXT, scriptOf } from './lang';

const BUILTIN = new Set(builtinModules);
const EXT_TRY = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs', '/index.vue'];

export type Resolver = (from: string, spec: string) => { file?: string; pkg?: string } | undefined;

interface WorkspacePkg { name: string; dir: string; entries: string[]; exportsMap: Record<string, string> }

function pickExport(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    for (const k of ['source', 'development', 'import', 'types', 'default', 'require', 'node']) {
      const r = pickExport(o[k]);
      if (r) return r;
    }
  }
  return undefined;
}

export function packageNameOf(spec: string) {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/** 저장소 안의 파일만 보고 import 경로를 풉니다. node_modules가 없어도 같은 답을 냅니다. */
export function createResolver(snap: Snapshot, codeFiles: Set<string>): Resolver {
  const fileSet = new Set(snap.files);
  const dirSet = new Set<string>(['']);
  for (const f of snap.files) {
    let d = dirOf(f);
    while (d && !dirSet.has(d)) {
      dirSet.add(d);
      d = dirOf(d);
    }
  }
  const root = snap.dir;
  const rel = (abs: string) => toPosix(abs).slice(toPosix(root).length + 1);

  const host: ts.ModuleResolutionHost = {
    fileExists: (f) => fileSet.has(rel(f)),
    readFile: (f) => (fileSet.has(rel(f)) ? snap.read(rel(f)) : undefined),
    directoryExists: (d) => (toPosix(d) === toPosix(root) ? true : dirSet.has(rel(d))),
    realpath: (p) => p,
    getCurrentDirectory: () => root,
  };

  // tsconfig/jsconfig 를 폴더별로 읽어 둡니다
  const configByDir = new Map<string, ts.CompilerOptions>();
  const configFiles = snap.files.filter((f) => /(^|\/)(tsconfig|jsconfig)(\.[\w-]+)?\.json$/.test(f));
  const parseHost: ts.ParseConfigHost = {
    useCaseSensitiveFileNames: true,
    readDirectory: () => [],
    fileExists: (f) => fileSet.has(rel(f)),
    readFile: (f) => (fileSet.has(rel(f)) ? snap.read(rel(f)) : undefined),
  };
  const parsed: { dir: string; file: string; options: ts.CompilerOptions }[] = [];
  for (const cf of configFiles) {
    const abs = join(root, cf);
    const read = ts.readConfigFile(abs, (p) => parseHost.readFile(p));
    if (read.error || !read.config) continue;
    const res = ts.parseJsonConfigFileContent(read.config, parseHost, join(root, dirOf(cf)), undefined, abs);
    parsed.push({ dir: dirOf(cf), file: cf, options: res.options });
  }
  for (const p of parsed) {
    const prev = configByDir.get(p.dir);
    const hasPaths = !!p.options.paths;
    const isMain = /(^|\/)(tsconfig|jsconfig)\.json$/.test(p.file);
    if (!prev || (hasPaths && !prev.paths) || (isMain && !!prev.paths === hasPaths && !prev.paths)) configByDir.set(p.dir, p.options);
  }
  const optionsFor = (file: string): ts.CompilerOptions => {
    let d = dirOf(file);
    for (;;) {
      const o = configByDir.get(d);
      if (o) return o;
      if (!d) break;
      d = dirOf(d);
    }
    return {};
  };
  const normalized = new Map<ts.CompilerOptions, ts.CompilerOptions>();
  const norm = (o: ts.CompilerOptions) => {
    let n = normalized.get(o);
    if (!n) {
      n = {
        ...o,
        allowJs: true,
        resolveJsonModule: true,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        module: ts.ModuleKind.ESNext,
        allowArbitraryExtensions: true,
      };
      normalized.set(o, n);
    }
    return n;
  };

  // 모노레포 워크스페이스 패키지
  const workspace = new Map<string, WorkspacePkg>();
  for (const f of snap.files) {
    if (!f.endsWith('package.json') || f.split('/').pop() !== 'package.json') continue;
    try {
      const pj = JSON.parse(snap.read(f));
      if (!pj.name) continue;
      const dir = dirOf(f);
      const exportsMap: Record<string, string> = {};
      if (pj.exports && typeof pj.exports === 'object' && !Array.isArray(pj.exports)) {
        const keys = Object.keys(pj.exports);
        if (keys.some((k) => k.startsWith('.'))) {
          for (const k of keys) {
            const v = pickExport(pj.exports[k]);
            if (v) exportsMap[k] = v;
          }
        } else {
          const v = pickExport(pj.exports);
          if (v) exportsMap['.'] = v;
        }
      } else if (typeof pj.exports === 'string') exportsMap['.'] = pj.exports;
      const entries = [exportsMap['.'], pj.source, pj.module, pj.main, pj.types, 'src/index', 'index'].filter(Boolean) as string[];
      workspace.set(pj.name, { name: pj.name, dir, entries, exportsMap });
    } catch {
      /* 깨진 package.json 은 건너뜁니다 */
    }
  }

  const tryFile = (p: string) => {
    for (const e of EXT_TRY) {
      const c = p + e;
      if (codeFiles.has(c)) return c;
    }
    // dist/index.js 를 가리키면 src/index.ts 를 찾아봅니다
    const srcGuess = p.replace(/(^|\/)(dist|build|lib)\//, '$1src/').replace(/\.(m|c)?js$/, '');
    if (srcGuess !== p) for (const e of EXT_TRY) if (codeFiles.has(srcGuess + e)) return srcGuess + e;
    return undefined;
  };

  const resolveWorkspace = (spec: string) => {
    const name = packageNameOf(spec);
    const pkg = workspace.get(name);
    if (!pkg) return undefined;
    const sub = spec.slice(name.length);
    if (!sub) {
      for (const e of pkg.entries) {
        const f = tryFile(joinPosix(pkg.dir, e));
        if (f) return f;
      }
      return undefined;
    }
    const mapped = pkg.exportsMap[`.${sub}`];
    return tryFile(joinPosix(pkg.dir, mapped ?? sub.slice(1))) ?? tryFile(joinPosix(pkg.dir, 'src', sub.slice(1)));
  };

  const cache = new Map<string, { file?: string; pkg?: string } | undefined>();
  return (from, spec) => {
    const key = `${dirOf(from)}\0${spec}`;
    if (cache.has(key)) return cache.get(key);
    let out: { file?: string; pkg?: string } | undefined;
    const clean = spec.split('?')[0];
    if (clean.startsWith('.') || clean.startsWith('/')) {
      out = { file: tryFile(clean.startsWith('/') ? joinPosix(clean) : joinPosix(dirOf(from), clean)) };
    }
    if (!out?.file) {
      const res = ts.resolveModuleName(clean, join(root, from), norm(optionsFor(from)), host);
      const r = res.resolvedModule?.resolvedFileName;
      if (r && !r.includes('/node_modules/')) {
        const relPath = rel(r);
        out = { file: codeFiles.has(relPath) ? relPath : tryFile(relPath.replace(/\.d\.ts$/, '')) };
      }
    }
    if (!out?.file && !clean.startsWith('.')) {
      const ws = resolveWorkspace(clean);
      if (ws) out = { file: ws };
      else if (!clean.startsWith('/')) {
        const name = packageNameOf(clean.replace(/^node:/, ''));
        const looksAliased = /^[~#@]\//.test(clean) || clean.startsWith('$');
        if (!clean.startsWith('node:') && !BUILTIN.has(name) && !looksAliased && /^[@\w]/.test(name)) out = { pkg: name };
      }
    }
    cache.set(key, out);
    return out;
  };
}

export function analyzeJsImports(snap: Snapshot, b: GraphBuilder, codeFiles: Set<string>, resolve: Resolver) {
  let unresolved = 0;
  for (const file of codeFiles) {
    if (!JS_EXT.test(file) && !SFC_EXT.test(file)) continue;
    const text = scriptOf(file, snap.read(file));
    const info = ts.preProcessFile(text, true, true);
    for (const imp of info.importedFiles) {
      const spec = imp.fileName;
      if (/\.(css|scss|sass|less|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|md|mdx|json|html|txt|wasm|glsl)(\?.*)?$/.test(spec)) continue;
      const r = resolve(file, spec);
      if (r?.file) b.addEdge('import', fileId(file), fileId(r.file), 'code');
      else if (r?.pkg) b.addEdge('import', fileId(file), packageNode(b, r.pkg, 'npm'), 'code');
      else if (spec.startsWith('.')) unresolved++;
    }
  }
  if (unresolved) b.warnings.push(`JS/TS 상대 경로 import ${unresolved}개를 파일로 찾지 못했습니다`);
}

export function packageNode(b: GraphBuilder, name: string, ecosystem: string) {
  const group = b.ensureGroup('group:packages', 'code', '외부 패키지', { tags: ['external'] });
  const id = `pkg:${name}`;
  b.addNode({ id, kind: 'package', layer: 'code', label: name, parent: group, detail: ecosystem, tags: ['external'] });
  return id;
}
