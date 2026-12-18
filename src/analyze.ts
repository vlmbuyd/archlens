import { GraphBuilder } from './builder';
import { analyzeJsApi, buildConstTable, joinRoute, jsApiFiles, type RouteDef } from './analyzers/api-js';
import { linkApi } from './analyzers/api-link';
import { pythonRoutes, springRoutes } from './analyzers/api-server';
import { analyzeJsImports, createResolver } from './analyzers/code-js';
import { analyzeJvm, analyzePython } from './analyzers/code-jvm-py';
import { analyzeInfra } from './analyzers/infra';
import { analyzeArch } from './analyzers/arch';
import { analyzeExplain } from './analyzers/explain';
import { isCodeFile, isConfigFile, isTestFile } from './analyzers/lang';
import type { Snapshot } from './scan';
import { sha1 } from './shared/fsutil';
import type { Layer, Model } from './shared/model';

export interface AnalyzeOptions {
  name: string;
  /** 모델에 적을 저장소 경로 (편집기로 열기에 씁니다) */
  root: string;
  layers?: Layer[];
}

export function analyzeSnapshot(snap: Snapshot, opts: AnalyzeOptions): Model {
  const layers = new Set<Layer>(opts.layers ?? ['arch', 'code', 'api', 'infra']);
  const b = new GraphBuilder();
  const codeFiles = new Set(snap.files.filter((f) => isCodeFile(f) && !/\.min\.(js|mjs)$/.test(f)));

  for (const f of codeFiles) {
    const tags: string[] = [];
    if (isTestFile(f)) tags.push('test');
    if (isConfigFile(f)) tags.push('config');
    b.ensureFile(f, sha1(snap.read(f)), tags.length ? { tags } : {});
  }

  const resolve = createResolver(snap, codeFiles);
  analyzeJsImports(snap, b, codeFiles, resolve);
  analyzeJvm(snap, b, codeFiles);
  analyzePython(snap, b, codeFiles);

  let apiStats = { endpoints: 0, calls: 0, unmatched: 0 };
  if (layers.has('api')) {
    const prod = [...codeFiles].filter((f) => !isTestFile(f) && !isConfigFile(f));
    const jsFiles = jsApiFiles(prod);
    const consts = buildConstTable(snap, jsFiles);
    const js = analyzeJsApi(snap, jsFiles, consts, resolve);
    // app.use('/api', router) 를 따라 라우터 파일의 앞 경로를 붙입니다
    const prefixOf = (file: string, seen = new Set<string>()): string => {
      if (seen.has(file)) return '';
      seen.add(file);
      const m = js.mounts.find((x) => x.target === file && x.file !== file);
      return m ? joinRoute(prefixOf(m.file, seen), m.prefix) : '';
    };
    const routes: RouteDef[] = js.routes.map((r) => {
      if (r.framework === 'express') {
        const pre = prefixOf(r.file);
        return pre ? { ...r, path: joinRoute(pre, r.path) } : r;
      }
      if (r.framework === 'nest' && js.nestPrefix) return { ...r, path: joinRoute(js.nestPrefix, r.path) };
      return r;
    });
    routes.push(...springRoutes(snap, prod), ...pythonRoutes(snap, prod));
    apiStats = linkApi(b, js.calls, routes);
  }
  if (layers.has('infra') || layers.has('arch')) analyzeInfra(snap, b);
  if (layers.has('arch')) analyzeArch(snap, b, opts.name);
  const explained = layers.has('arch') ? analyzeExplain(snap, b) : undefined;

  const nodes = [...b.nodes.values()];
  const edges = [...b.edges.values()].filter((e) => b.nodes.has(e.source) && b.nodes.has(e.target));
  return {
    version: 1,
    name: opts.name,
    root: opts.root,
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
    warnings: b.warnings,
    stats: {
      files: nodes.filter((n) => n.kind === 'file').length,
      imports: edges.filter((e) => e.kind === 'import').length,
      endpoints: apiStats.endpoints,
      apiCalls: apiStats.calls,
      unmatchedCalls: apiStats.unmatched,
      infra: nodes.filter((n) => n.layer === 'infra' && n.kind !== 'group').length,
      arch: nodes.filter((n) => n.layer === 'arch').length,
    },
    explain: explained?.explain,
    overview: explained?.overview,
  };
}
