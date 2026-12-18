import type { GraphBuilder } from '../builder';
import { fileId } from '../builder';
import { sha1 } from '../shared/fsutil';
import type { ClientCall, RouteDef } from './api-js';

/** 경로를 비교할 수 있는 모양으로: 매개변수는 모두 :p */
export function normPath(p: string) {
  let s = p.split(/[?#]/)[0];
  s = s
    .split('/')
    .map((seg) => (/^(:\w*|\{[^}]*\}|\[[^\]]*\]|<[^>]*>|\$\{[^}]*\}|\*+)$/.test(seg) || /^:p$/.test(seg) ? ':p' : seg))
    .join('/');
  s = s.replace(/\/{2,}/g, '/').replace(/\/$/, '');
  return s.startsWith('/') ? s || '/' : `/${s}`;
}

const segs = (p: string) => p.split('/').filter(Boolean);
const segEq = (a: string, b: string) => a === b || a === ':p' || b === ':p';

function tailMatch(longer: string[], shorter: string[]) {
  if (shorter.length === 0 || shorter.length > longer.length) return false;
  const off = longer.length - shorter.length;
  if (!shorter.some((s) => s !== ':p')) return false;
  return shorter.every((s, i) => segEq(longer[off + i], s));
}

export function matchScore(call: { path: string; method: string; unknownPrefix?: boolean }, route: { path: string; method: string }) {
  if (!(route.method === 'ANY' || call.method === '?' || call.method === route.method)) return 0;
  const a = segs(normPath(call.path));
  const b = segs(normPath(route.path));
  const methodBonus = call.method === route.method ? 0.1 : 0;
  if (a.length === b.length && a.every((s, i) => segEq(s, b[i]))) {
    const exact = a.filter((s, i) => s === b[i]).length / Math.max(1, a.length);
    return 3 + exact + methodBonus;
  }
  if (tailMatch(b, a)) return 2 + methodBonus; // 프론트가 /users, 백엔드가 /api/users (baseURL 에 /api)
  if (tailMatch(a, b)) return 1.5 + methodBonus; // 프론트가 /api/users, 백엔드가 /users (context-path, 프록시)
  return 0;
}

export function apiGroupOf(path: string) {
  const parts = segs(normPath(path));
  const out: string[] = [];
  for (const p of parts) {
    if (p === ':p') break;
    out.push(p);
    if (!/^(api|v\d+|rest|public|internal|admin)$/i.test(p)) break;
  }
  return `/${out.join('/')}`;
}

export const endpointId = (method: string, path: string) => `api:${method} ${normPath(path)}`;

export function linkApi(b: GraphBuilder, calls: ClientCall[], routes: RouteDef[]) {
  const groupFor = (path: string) => {
    const g = apiGroupOf(path);
    return b.ensureGroup(`apigroup:${g}`, 'api', g === '/' ? '/' : g, { detail: 'API' });
  };
  // 같은 메서드+경로는 한 노드
  const byId = new Map<string, RouteDef[]>();
  for (const r of routes) {
    const id = endpointId(r.method, r.path);
    byId.set(id, [...(byId.get(id) ?? []), r]);
  }
  for (const [id, defs] of byId) {
    const r = defs[0];
    b.addNode({
      id,
      kind: 'endpoint',
      layer: 'api',
      label: `${r.method === 'ANY' ? '*' : r.method} ${normPath(r.path).replace(/:p/g, '{}')}`,
      parent: groupFor(r.path),
      path: r.file,
      line: r.line,
      detail: defs.map((d) => d.handler).filter(Boolean).join(', ') || r.framework,
      hash: sha1(defs.map((d) => `${d.file}#${d.handler}`).sort().join('|')),
      tags: [r.framework],
      meta: { method: r.method, route: r.path, framework: r.framework, handlers: defs.map((d) => ({ file: d.file, line: d.line, handler: d.handler })) },
    });
    for (const d of defs) b.addEdge('handles', id, fileId(d.file), 'api', { label: d.handler?.split('.').pop() });
  }

  const routeList = [...byId.values()].map((defs) => defs[0]);
  let unmatched = 0;
  for (const c of calls) {
    if (c.host) {
      const gid = b.ensureGroup('group:external-api', 'api', '바깥 서비스', { tags: ['external'] });
      const id = `ext:${c.host}`;
      b.addNode({ id, kind: 'external', layer: 'api', label: c.host, parent: gid, detail: '외부 API', tags: ['external'] });
      b.addEdge('calls', fileId(c.file), id, 'api', { label: `${c.method === '?' ? '' : `${c.method} `}${normPath(c.path)}`.trim(), meta: { line: c.line } });
      continue;
    }
    let best: RouteDef[] = [];
    let bestScore = 0;
    for (const r of routeList) {
      const s = matchScore(c, r);
      if (s > bestScore) {
        best = [r];
        bestScore = s;
      } else if (s && s === bestScore) best.push(r);
    }
    if (best.length) {
      for (const r of best) {
        b.addEdge('calls', fileId(c.file), endpointId(r.method, r.path), 'api', {
          label: c.via,
          meta: { line: c.line, confidence: bestScore >= 3 ? 'high' : 'medium', callPath: c.path },
        });
      }
      continue;
    }
    unmatched++;
    const method = c.method === '?' ? 'ANY' : c.method;
    const id = `api:? ${method} ${normPath(c.path)}`;
    b.addNode({
      id,
      kind: 'endpoint',
      layer: 'api',
      label: `${method === 'ANY' ? '?' : method} ${normPath(c.path).replace(/:p/g, '{}')}`,
      parent: groupFor(c.path),
      detail: routeList.length ? '백엔드에서 찾지 못함' : '이 저장소 밖의 서버',
      tags: routeList.length ? ['unmatched'] : ['client-only'],
      meta: { method, route: c.path, unmatched: routeList.length > 0, unknownPrefix: c.unknownPrefix },
    });
    b.addEdge('calls', fileId(c.file), id, 'api', { label: c.via, meta: { line: c.line } });
  }
  return { endpoints: byId.size, calls: calls.length, unmatched };
}
