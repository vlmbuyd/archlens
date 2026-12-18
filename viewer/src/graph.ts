import type { DEdge, DiffStatus, DNode, EdgeKind, Layer, Model } from '../../src/shared/model';

export const LEAF_KINDS = new Set(['file', 'endpoint', 'external', 'image', 'container', 'job', 'resource', 'package']);

export interface Filters {
  layers: Record<Layer, boolean>;
  showAux: boolean; // 테스트와 설정 파일
  showPackages: boolean; // 외부 패키지
}

export interface Tree {
  byId: Map<string, DNode>;
  parent: Map<string, string | undefined>; // 접힌 체인을 건너뛴 화면용 부모
  children: Map<string, string[]>;
  roots: string[];
  /** 한 칸짜리 폴더를 이어 붙인 화면 이름 */
  label: Map<string, string>;
  edges: DEdge[];
  /** 컨테이너 안에 든 잎 노드 수와 바뀐 상태별 수 */
  counts: Map<string, { leaves: number; added: number; removed: number; changed: number }>;
}

const passes = (n: DNode, f: Filters) => {
  if (!f.layers[n.layer]) return false;
  if (!f.showAux && n.tags?.some((t) => t === 'test' || t === 'config')) return false;
  if (!f.showPackages && (n.kind === 'package' || n.id === 'group:packages')) return false;
  return true;
};

/** 필터를 거친 노드로 화면용 트리를 만듭니다 */
export function buildTree(model: Model, f: Filters): Tree {
  const all = new Map(model.nodes.map((n) => [n.id, n]));
  const keep = new Set<string>();
  for (const n of model.nodes) {
    if (!passes(n, f)) continue;
    const isLeaf = LEAF_KINDS.has(n.kind) || n.kind === 'workflow';
    if (!isLeaf) continue;
    // 잎을 남기면 조상도 남깁니다
    let cur: DNode | undefined = n;
    while (cur && !keep.has(cur.id)) {
      keep.add(cur.id);
      cur = cur.parent ? all.get(cur.parent) : undefined;
    }
  }
  // 그룹 노드를 직접 가리키는 관계가 있으면 그룹도 남깁니다
  const byId = new Map([...keep].map((id) => [id, all.get(id)!]));
  const rawChildren = new Map<string, string[]>();
  for (const id of keep) {
    const p = byId.get(id)!.parent;
    if (p && keep.has(p)) rawChildren.set(p, [...(rawChildren.get(p) ?? []), id]);
  }
  // 자식이 폴더 하나뿐인 폴더는 이어 붙입니다 (src/main/java/com/... 같은 깊은 경로)
  const passThrough = (id: string) => {
    const n = byId.get(id)!;
    const ch = rawChildren.get(id) ?? [];
    return n.kind === 'dir' && ch.length === 1 && byId.get(ch[0])!.kind === 'dir';
  };
  const parent = new Map<string, string | undefined>();
  const label = new Map<string, string>();
  for (const id of keep) {
    if (passThrough(id)) continue;
    const n = byId.get(id)!;
    let p = n.parent && keep.has(n.parent) ? n.parent : undefined;
    let prefix = '';
    while (p && passThrough(p)) {
      prefix = byId.get(p)!.label + prefix;
      const pp = byId.get(p)!.parent;
      p = pp && keep.has(pp) ? pp : undefined;
    }
    parent.set(id, p);
    label.set(id, n.kind === 'dir' ? prefix + n.label : n.label);
  }
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const [id, p] of parent) {
    if (p) children.set(p, [...(children.get(p) ?? []), id]);
    else roots.push(id);
  }
  const order = (ids: string[]) =>
    ids.sort((a, b) => {
      const A = byId.get(a)!;
      const B = byId.get(b)!;
      const ca = children.has(a) ? 0 : 1;
      const cb = children.has(b) ? 0 : 1;
      return ca - cb || (label.get(a) ?? '').localeCompare(label.get(b) ?? '') || A.id.localeCompare(B.id);
    });
  order(roots);
  for (const ch of children.values()) order(ch);
  const layerRank: Record<Layer, number> = { arch: 3, code: 0, api: 1, infra: 2 };
  roots.sort((a, b) => layerRank[byId.get(a)!.layer] - layerRank[byId.get(b)!.layer]);

  const counts = new Map<string, { leaves: number; added: number; removed: number; changed: number }>();
  const visit = (id: string) => {
    const ch = children.get(id);
    const n = byId.get(id)!;
    const c = { leaves: 0, added: 0, removed: 0, changed: 0 };
    if (!ch) {
      c.leaves = 1;
      if (n.diff && n.diff !== 'unchanged') c[n.diff] = 1;
    } else {
      for (const k of ch) {
        const r = visit(k);
        c.leaves += r.leaves;
        c.added += r.added;
        c.removed += r.removed;
        c.changed += r.changed;
      }
    }
    counts.set(id, c);
    return c;
  };
  roots.forEach(visit);

  const visible = new Set(parent.keys());
  const resolveId = (id: string): string | undefined => {
    // 이어 붙여 사라진 폴더를 가리키면 그 아래 폴더로
    let cur: string | undefined = id;
    while (cur && !visible.has(cur)) cur = rawChildren.get(cur)?.[0];
    return cur;
  };
  const edges: DEdge[] = [];
  for (const e of model.edges) {
    const s = keep.has(e.source) ? resolveId(e.source) : undefined;
    const t = keep.has(e.target) ? resolveId(e.target) : undefined;
    if (s && t && f.layers[e.layer]) edges.push(s === e.source && t === e.target ? e : { ...e, source: s, target: t });
  }
  return { byId, parent, children, roots, label, edges, counts };
}

export const isContainer = (t: Tree, id: string) => t.children.has(id);

export function ancestors(t: Tree, id: string) {
  const out: string[] = [];
  let p = t.parent.get(id);
  while (p) {
    out.push(p);
    p = t.parent.get(p);
  }
  return out;
}

/** 화면에 담을 만큼만 위에서부터 펼칩니다 */
export function defaultExpanded(t: Tree, budget = 45): Set<string> {
  const expanded = new Set<string>();
  let frontier = [...t.roots];
  let visibleCount = frontier.length;
  while (frontier.length) {
    const next: string[] = [];
    const candidates = frontier.filter((id) => isContainer(t, id)).sort((a, b) => t.children.get(a)!.length - t.children.get(b)!.length);
    for (const id of candidates) {
      const add = t.children.get(id)!.length - 1;
      if (visibleCount + add > budget) continue;
      expanded.add(id);
      visibleCount += add;
      next.push(...t.children.get(id)!);
    }
    frontier = next;
  }
  return expanded;
}

export interface VisNode {
  id: string;
  node: DNode;
  label: string;
  parent?: string;
  container: 'open' | 'closed' | false;
  counts?: { leaves: number; added: number; removed: number; changed: number };
  /** 변경 보기에서 주변 맥락으로만 보이는 노드 */
  context?: boolean;
}

export interface VisEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  count: number;
  diff: DiffStatus;
  labels: string[];
  members: DEdge[];
}

const diffRank: Record<DiffStatus, number> = { unchanged: 0, changed: 1, removed: 2, added: 3 };

function aggregate(t: Tree, edges: DEdge[], repOf: (id: string) => string | undefined): VisEdge[] {
  const map = new Map<string, VisEdge>();
  for (const e of edges) {
    const s = repOf(e.source);
    const tg = repOf(e.target);
    if (!s || !tg || s === tg) continue;
    // 접힌 상자가 제 안의 펼친 노드를 가리키는 일은 없지만, 펼친 상자와 그 자식 사이는 그리지 않습니다
    if (ancestors(t, tg).includes(s) || ancestors(t, s).includes(tg)) continue;
    const key = `${e.kind}|${s}|${tg}`;
    const d = e.diff ?? 'unchanged';
    const prev = map.get(key);
    if (prev) {
      prev.count += Number(e.meta?.count ?? 1);
      if (diffRank[d] > diffRank[prev.diff]) prev.diff = d;
      if (e.label && !prev.labels.includes(e.label)) prev.labels.push(e.label);
      prev.members.push(e);
    } else map.set(key, { id: key, source: s, target: tg, kind: e.kind, count: Number(e.meta?.count ?? 1), diff: d, labels: e.label ? [e.label] : [], members: [e] });
  }
  // 한 상자로 묶인 관계가 일부만 바뀌었으면 '바뀜'으로 보입니다
  for (const v of map.values()) {
    if (v.members.length > 1 && v.diff !== 'unchanged' && v.members.some((m) => (m.diff ?? 'unchanged') !== v.diff)) v.diff = 'changed';
  }
  return [...map.values()];
}

/** 전체 보기: 펼친 상자는 틀로, 접힌 상자는 하나의 카드로 */
export function fullView(t: Tree, expanded: Set<string>): { nodes: VisNode[]; edges: VisEdge[] } {
  const nodes: VisNode[] = [];
  const walk = (id: string, parent?: string) => {
    const n = t.byId.get(id)!;
    const container = isContainer(t, id) ? (expanded.has(id) ? 'open' : 'closed') : false;
    nodes.push({ id, node: n, label: t.label.get(id) ?? n.label, parent, container, counts: t.counts.get(id) });
    if (container === 'open') for (const c of t.children.get(id)!) walk(c, id);
  };
  t.roots.forEach((r) => walk(r));
  const shown = new Set(nodes.map((n) => n.id));
  const repOf = (id: string) => {
    const chain = [id, ...ancestors(t, id)].reverse(); // 맨 위부터
    for (const c of chain) {
      if (!shown.has(c)) return undefined;
      if (isContainer(t, c) && !expanded.has(c)) return c;
    }
    return id;
  };
  return { nodes, edges: aggregate(t, t.edges, repOf) };
}

/** 변경 보기: 바뀐 것과 그 바로 옆 노드만, 조상 상자는 모두 펼쳐서 */
export function changesView(t: Tree, contextLimit = 40): { nodes: VisNode[]; edges: VisEdge[]; empty: boolean } {
  const core = new Set<string>();
  for (const [id, n] of t.byId) if (t.parent.has(id) && !isContainer(t, id) && n.diff && n.diff !== 'unchanged') core.add(id);
  for (const e of t.edges) {
    if (e.diff === 'added' || e.diff === 'removed') {
      core.add(e.source);
      core.add(e.target);
    }
  }
  for (const id of [...core]) if (isContainer(t, id)) core.delete(id); // 상자 자체는 맥락으로만
  const context = new Set<string>();
  const degree = new Map<string, number>();
  for (const e of t.edges) {
    const a = core.has(e.source);
    const b = core.has(e.target);
    if (a !== b) {
      const other = a ? e.target : e.source;
      if (!isContainer(t, other)) degree.set(other, (degree.get(other) ?? 0) + 1);
    }
  }
  for (const [id] of [...degree].sort((x, y) => y[1] - x[1]).slice(0, contextLimit)) context.add(id);
  const leaves = new Set([...core, ...context]);
  const containers = new Set<string>();
  for (const id of leaves) for (const a of ancestors(t, id)) containers.add(a);
  const nodes: VisNode[] = [];
  const walk = (id: string, parent?: string) => {
    if (!leaves.has(id) && !containers.has(id)) return;
    const n = t.byId.get(id)!;
    const isBox = containers.has(id);
    nodes.push({ id, node: n, label: t.label.get(id) ?? n.label, parent, container: isBox ? 'open' : false, counts: t.counts.get(id), context: !isBox && context.has(id) });
    if (isBox) for (const c of t.children.get(id)!) walk(c, id);
  };
  t.roots.forEach((r) => walk(r));
  const shown = new Set(nodes.filter((n) => !n.container).map((n) => n.id));
  const edges = aggregate(
    t,
    t.edges.filter((e) => shown.has(e.source) && shown.has(e.target) && (core.has(e.source) || core.has(e.target))),
    (id) => (shown.has(id) ? id : undefined),
  );
  return { nodes, edges, empty: core.size === 0 };
}

export function neighbors(edges: VisEdge[], id: string) {
  const out = new Set<string>([id]);
  for (const e of edges) {
    if (e.source === id) out.add(e.target);
    if (e.target === id) out.add(e.source);
  }
  return out;
}
