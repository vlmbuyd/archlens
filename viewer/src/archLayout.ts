import type { DEdge, DNode, Model } from '../../src/shared/model';

export type LaneKey = 'client' | 'shared' | 'core' | 'data' | 'external' | 'ops';

export interface ArchCard {
  id: string;
  node: DNode;
  role: string;
  lane: LaneKey;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 이 구성 요소 안에서 바뀐 파일 수 */
  files?: { added: number; changed: number; removed: number };
}

export interface ArchLane {
  key: LaneKey;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArchLayout {
  cards: ArchCard[];
  lanes: ArchLane[];
  edges: DEdge[];
}

const LANE_OF: Record<string, LaneKey> = {
  web: 'client',
  desktop: 'client',
  mobile: 'client',
  library: 'shared',
  server: 'core',
  service: 'core',
  app: 'core',
  tool: 'core',
  store: 'data',
  external: 'external',
  ci: 'ops',
  deploy: 'ops',
  cloud: 'ops',
};
const ROLE_RANK = ['web', 'desktop', 'mobile', 'library', 'server', 'service', 'app', 'tool', 'store', 'external', 'ci', 'deploy', 'cloud'];
const MAIN: LaneKey[] = ['client', 'shared', 'core', 'data', 'external'];

const CARD_W = 236;
const SMALL_W = 212;
const LANE_PAD = 20;
const LANE_HEAD = 46;
const LANE_GAP = 72;
const ROW_GAP = 18;

const heightOf = (role: string, n: DNode) => {
  if (['web', 'desktop', 'mobile', 'library', 'server', 'service', 'app', 'tool'].includes(role)) return (n.meta?.tech as string[])?.length ? 128 : 100;
  return 74;
};

export const roleOf = (n: DNode) => String(n.meta?.role ?? (n.kind === 'store' ? 'store' : 'app'));

/** 바뀐 파일을 가장 깊은 구성 요소에 나눠 담습니다 */
function changedFiles(model: Model, systems: DNode[]) {
  const roots = systems
    .map((n) => ({ id: n.id, root: String(n.meta?.root ?? '') }))
    .filter((r) => r.root)
    .sort((a, b) => b.root.length - a.root.length);
  const out = new Map<string, { added: number; changed: number; removed: number }>();
  for (const f of model.nodes) {
    if (f.kind !== 'file' || !f.path || !f.diff || f.diff === 'unchanged') continue;
    const hit = roots.find((r) => r.root === '.' || f.path === r.root || f.path!.startsWith(`${r.root}/`));
    if (!hit) continue;
    const c = out.get(hit.id) ?? { added: 0, changed: 0, removed: 0 };
    c[f.diff]++;
    out.set(hit.id, c);
  }
  return out;
}

export function archLayout(model: Model): ArchLayout {
  const nodes = model.nodes.filter((n) => n.layer === 'arch');
  const ids = new Set(nodes.map((n) => n.id));
  const edges = model.edges.filter((e) => e.layer === 'arch' && ids.has(e.source) && ids.has(e.target) && e.source !== e.target);
  const files = changedFiles(model, nodes.filter((n) => n.kind === 'system'));

  const byLane = new Map<LaneKey, DNode[]>();
  for (const n of nodes) {
    const lane = LANE_OF[roleOf(n)] ?? 'core';
    byLane.set(lane, [...(byLane.get(lane) ?? []), n]);
  }
  for (const list of byLane.values())
    list.sort((a, b) => ROLE_RANK.indexOf(roleOf(a)) - ROLE_RANK.indexOf(roleOf(b)) || a.label.localeCompare(b.label));

  // 이웃의 순서 평균으로 몇 번 다시 정렬해 선이 덜 엇갈리게 합니다
  const nbrs = new Map<string, string[]>();
  for (const e of edges) {
    nbrs.set(e.source, [...(nbrs.get(e.source) ?? []), e.target]);
    nbrs.set(e.target, [...(nbrs.get(e.target) ?? []), e.source]);
  }
  const mainLanes = MAIN.filter((k) => byLane.get(k)?.length);
  for (let pass = 0; pass < 4; pass++) {
    const rank = new Map<string, number>();
    for (const k of mainLanes) byLane.get(k)!.forEach((n, i) => rank.set(n.id, i / Math.max(1, byLane.get(k)!.length - 1)));
    for (const k of mainLanes) {
      const list = byLane.get(k)!;
      const score = new Map(
        list.map((n, i) => {
          const r = (nbrs.get(n.id) ?? []).map((o) => rank.get(o)).filter((v): v is number => v !== undefined);
          return [n.id, r.length ? r.reduce((s, v) => s + v, 0) / r.length : i / Math.max(1, list.length - 1)];
        }),
      );
      list.sort((a, b) => score.get(a.id)! - score.get(b.id)!);
    }
  }

  const cards: ArchCard[] = [];
  const lanes: ArchLane[] = [];
  let x = 0;
  let maxH = 0;
  for (const k of mainLanes) {
    const list = byLane.get(k)!;
    const w = k === 'data' || k === 'external' ? SMALL_W : CARD_W;
    let y = LANE_HEAD;
    for (const n of list) {
      const role = roleOf(n);
      const h = heightOf(role, n);
      cards.push({ id: n.id, node: n, role, lane: k, x: x + LANE_PAD, y, width: w, height: h, files: files.get(n.id) });
      y += h + ROW_GAP;
    }
    maxH = Math.max(maxH, y - ROW_GAP + LANE_PAD);
    lanes.push({ key: k, title: laneTitle(k, list), x, y: 0, width: w + LANE_PAD * 2, height: 0 });
    x += w + LANE_PAD * 2 + LANE_GAP;
  }
  for (const l of lanes) l.height = maxH;
  const totalW = Math.max(x - LANE_GAP, 0);

  // 빌드와 배포는 아래 띠에, 이어진 구성 요소 아래쪽에 둡니다
  const ops = byLane.get('ops') ?? [];
  if (ops.length) {
    const top = (lanes.length ? maxH : 0) + 64;
    const center = new Map(cards.map((c) => [c.id, c.x + c.width / 2]));
    const want = ops.map((n) => {
      const xs = (nbrs.get(n.id) ?? []).map((o) => center.get(o)).filter((v): v is number => v !== undefined);
      return { n, cx: xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : Infinity };
    });
    // 이어진 곳이 없는 항목은 이어진 항목 뒤에 둡니다
    const placedOps: { n: DNode; cx: number }[] = [];
    for (const w of want.filter((w) => w.cx !== Infinity).sort((a, b) => a.cx - b.cx)) placedOps.push(w);
    for (const w of want.filter((w) => w.cx === Infinity)) placedOps.push(w);
    // 배포 대상은 그것을 배포하는 워크플로 옆에 오도록 한 번 더 맞춥니다
    const OPS_W = 212;
    const GAP = 20;
    let cursor = LANE_PAD;
    const opsCards: ArchCard[] = [];
    for (const w of placedOps) {
      const role = roleOf(w.n);
      let cx = w.cx;
      if (cx === Infinity) {
        const ox = (nbrs.get(w.n.id) ?? []).map((o) => opsCards.find((c) => c.id === o)).filter(Boolean) as ArchCard[];
        cx = ox.length ? ox[0].x + ox[0].width + GAP + OPS_W / 2 : cursor + OPS_W / 2;
      }
      const left = Math.max(cursor, cx - OPS_W / 2);
      const card: ArchCard = { id: w.n.id, node: w.n, role, lane: 'ops', x: left, y: top + LANE_HEAD, width: OPS_W, height: 74 };
      opsCards.push(card);
      cursor = left + OPS_W + GAP;
    }
    cards.push(...opsCards);
    const right = Math.max(totalW, cursor - GAP + LANE_PAD);
    lanes.push({ key: 'ops', title: '빌드와 배포', x: 0, y: top, width: right, height: LANE_HEAD + 74 + LANE_PAD });
  }
  return { cards, lanes, edges };
}

function laneTitle(k: LaneKey, list: DNode[]) {
  if (k === 'client') return '사용자 화면';
  if (k === 'shared') return '공유 코드';
  if (k === 'data') return '데이터';
  if (k === 'external') return '외부 서비스';
  return list.every((n) => ['server', 'service'].includes(roleOf(n))) ? '서버' : '앱과 서비스';
}
