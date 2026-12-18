import type { DiffStatus, DNode, Explain, ExplainFile, ExplainModule, FileRole, Model } from '../../src/shared/model';

/**
 * 아키텍처 카드 안으로 들어간 화면의 배치.
 * 서버 > 기능 > 파일, 저장소 > 쓰는 곳과 표, CI > 단계 순서로 보여 줍니다.
 * 카드마다 쉬운 문장을 붙여서 코드를 열지 않아도 무슨 일을 하는지 알 수 있게 합니다.
 */

export type DrillKind = 'arch' | 'module' | 'file' | 'table' | 'way' | 'use' | 'step' | 'trigger';

export interface DrillCard {
  id: string;
  kind: DrillKind;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  sub?: string;
  text?: string;
  chips?: string[];
  /** 아키텍처 노드면 아이콘과 이동에 씁니다 */
  node?: DNode;
  fileRole?: FileRole;
  fields?: { name: string; type: string; note?: string }[];
  diff?: DiffStatus;
  /** 두 번 누르면 들어갈 경로 */
  drill?: string[];
  /** 두 번 누르면 상세 설계도에서 열 노드 */
  open?: string;
  big?: boolean;
}

export interface DrillEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  tone: 'calls' | 'data' | 'import' | 'infra';
  dashed?: boolean;
}

export interface DrillColumn {
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DrillLayout {
  cards: DrillCard[];
  edges: DrillEdge[];
  columns: DrillColumn[];
  /** 비어 있을 때 보여 줄 문장 */
  empty?: string;
}

const HEAD = 40;
const GAP = 16;
const COL_GAP = 96;
const PAD = 16;

export function findModule(model: Model, moduleId: string): { sys: string; module: ExplainModule } | undefined {
  const sys = moduleId.split('#')[0];
  const m = model.explain?.[sys]?.modules?.find((x) => x.id === moduleId);
  return m ? { sys, module: m } : undefined;
}

export function findFile(model: Model, fileId: string): { sys: string; module: ExplainModule; file: ExplainFile } | undefined {
  for (const [sys, e] of Object.entries(model.explain ?? {}))
    for (const m of e.modules ?? []) {
      const f = m.files.find((x) => x.id === fileId);
      if (f) return { sys, module: m, file: f };
    }
  return undefined;
}

/** 들어갈 수 있는 노드인지 */
export function canDrill(model: Model, id: string) {
  if (id.includes('#')) return !!findModule(model, id);
  const e = model.explain?.[id];
  if (!e) return false;
  return !!(e.modules?.length || e.uses?.length || e.tables?.length || e.steps?.length || model.edges.some((x) => x.layer === 'arch' && (x.target === id || x.source === id)));
}

export function moduleDiff(model: Model, m: ExplainModule): DiffStatus | undefined {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const ds = m.files.map((f) => byId.get(f.id)?.diff ?? 'unchanged');
  if (ds.every((d) => d === 'added')) return 'added';
  if (ds.some((d) => d !== 'unchanged')) return 'changed';
  return undefined;
}

function column(cards: DrillCard[], x: number, top = HEAD) {
  let y = top;
  for (const c of cards) {
    c.x = x;
    c.y = y;
    y += c.h + GAP;
  }
  return y - GAP;
}

function archCard(model: Model, id: string, extra: Partial<DrillCard> = {}): DrillCard | undefined {
  const n = model.nodes.find((x) => x.id === id);
  if (!n) return undefined;
  return { id: n.id, kind: 'arch', x: 0, y: 0, w: 220, h: 64, title: n.label, sub: n.detail, node: n, diff: n.diff !== 'unchanged' ? n.diff : undefined, drill: canDrill(model, n.id) ? [n.id] : undefined, ...extra };
}

function toneOf(model: Model, target: string): DrillEdge['tone'] {
  if (target.startsWith('arch:store:')) return 'data';
  if (target.startsWith('arch:app:')) return 'calls';
  if (/^arch:(ci|deploy|cloud):/.test(target)) return 'infra';
  void model;
  return 'calls';
}

const shortText = (s: string, max = 120) => (s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : s);

/** 기능 카드 높이: 문장 길이에 맞춰 대강 정합니다 */
const textHeight = (text: string | undefined, width: number) => {
  if (!text) return 0;
  // 한글 12.5px 기준 한 글자 폭은 약 12.5px, 영문과 공백은 그 절반쯤입니다
  const units = [...text].reduce((s, ch) => s + (/[\u3131-\uD7A3]/.test(ch) ? 1 : 0.55), 0);
  const perLine = Math.max(8, (width - 30) / 12.6);
  return Math.min(5, Math.ceil(units / perLine)) * 19 + 2;
};

export function drillLayout(model: Model, path: string[]): DrillLayout {
  const last = path[path.length - 1];
  if (last.includes('#')) {
    const hit = findModule(model, last);
    if (!hit) return { cards: [], edges: [], columns: [], empty: '이 기능을 찾지 못했습니다. 코드가 바뀌어 폴더 구성이 달라졌을 수 있습니다.' };
    return moduleLayout(model, hit.sys, hit.module);
  }
  const n = model.nodes.find((x) => x.id === last);
  const e = model.explain?.[last];
  if (!n || !e) return { cards: [], edges: [], columns: [], empty: '이 구성 요소를 찾지 못했습니다.' };
  if (n.kind === 'system') {
    const mods = e.modules ?? [];
    if (mods.length === 1) return moduleLayout(model, n.id, mods[0]);
    return systemLayout(model, n, e);
  }
  if (n.kind === 'store') return storeLayout(model, n, e);
  if (n.kind === 'workflow') return ciLayout(model, n, e);
  return externalLayout(model, n, e);
}

function systemLayout(model: Model, n: DNode, e: Explain): DrillLayout {
  const mods = [...(e.modules ?? [])];
  const archE = model.edges.filter((x) => x.layer === 'arch');
  const incoming = [...new Set(archE.filter((x) => x.target === n.id).map((x) => x.source))].filter((id) => !/^arch:ci:/.test(id));
  const outgoing = new Set(archE.filter((x) => x.source === n.id).map((x) => x.target));
  for (const m of mods) for (const u of m.uses) outgoing.add(u);
  outgoing.delete(n.id);

  const left = incoming.map((id) => archCard(model, id)).filter(Boolean) as DrillCard[];
  const right = [...outgoing].map((id) => archCard(model, id)).filter(Boolean) as DrillCard[];
  right.sort((a, b) => (a.node!.kind === 'store' ? 0 : 1) - (b.node!.kind === 'store' ? 0 : 1));

  const W = 290;
  const cols = mods.length <= 3 ? 1 : mods.length <= 8 ? 2 : 3;
  const modCards: DrillCard[] = mods.map((m) => {
    const chips: string[] = [];
    if (m.apis.length) chips.push(`API ${m.apis.length}`);
    chips.push(`파일 ${m.files.length}`);
    const h = 74 + textHeight(m.text, W) + 6;
    return { id: m.id, kind: 'module', x: 0, y: 0, w: W, h, title: m.title, sub: m.title !== m.name ? m.name : m.dir, text: m.text, chips, diff: moduleDiff(model, m), drill: [n.id, m.id] };
  });

  const leftX = 0;
  const midX = left.length ? 220 + COL_GAP : 0;
  // 기능 카드는 열마다 높이를 맞춰 쌓습니다
  const colH = new Array(cols).fill(HEAD);
  for (const c of modCards) {
    const i = colH.indexOf(Math.min(...colH));
    c.x = midX + i * (W + GAP);
    c.y = colH[i];
    colH[i] += c.h + GAP;
  }
  const midW = cols * W + (cols - 1) * GAP;
  const rightX = midX + midW + COL_GAP;
  const hL = column(left, leftX);
  const hR = column(right, rightX);
  const maxH = Math.max(hL, hR, Math.max(...colH) - GAP);

  const edges: DrillEdge[] = [];
  for (const l of left) {
    const targets = modCards.filter((c) => mods.find((m) => m.id === c.id)?.usedBy.includes(l.id));
    const kind = archE.find((x) => x.source === l.id && x.target === n.id)?.kind;
    for (const t of targets.length ? targets : modCards.filter((c) => mods.find((m) => m.id === c.id)?.apis.length).slice(0, targets.length ? 0 : 3))
      edges.push({ id: `${l.id}->${t.id}`, source: l.id, target: t.id, label: kind === 'calls' ? 'API' : undefined, tone: kind === 'calls' ? 'calls' : 'import' });
  }
  for (const m of mods)
    for (const u of m.uses) if (right.some((r) => r.id === u)) edges.push({ id: `${m.id}->${u}`, source: m.id, target: u, tone: toneOf(model, u) });

  const columns: DrillColumn[] = [];
  if (left.length) columns.push({ title: '이 서버를 부르는 쪽', x: leftX - PAD, y: 0, w: 220 + PAD * 2, h: maxH + PAD });
  columns.push({ title: `${n.label} 안의 기능 ${mods.length}개`, x: midX - PAD, y: 0, w: midW + PAD * 2, h: maxH + PAD });
  if (right.length) columns.push({ title: '쓰는 것', x: rightX - PAD, y: 0, w: 220 + PAD * 2, h: maxH + PAD });
  if (!['server', 'service'].includes(String(n.meta?.role))) {
    if (left.length) columns[0].title = '이것을 쓰는 쪽';
  }
  return { cards: [...left, ...modCards, ...right], edges, columns, empty: mods.length ? undefined : '안쪽 코드 파일을 찾지 못했습니다.' };
}

const STAGES: { title: string; roles: FileRole[] }[] = [
  { title: '입구', roles: ['entry', 'api', 'screen'] },
  { title: '처리', roles: ['state', 'component', 'client', 'logic'] },
  { title: '저장과 형식', roles: ['data', 'model', 'shape', 'config', 'util', 'other'] },
];

function moduleLayout(model: Model, sysId: string, m: ExplainModule): DrillLayout {
  const byId = new Map(model.nodes.map((x) => [x.id, x]));
  const W = 268;
  const fileCard = (f: ExplainFile): DrillCard => {
    const n = byId.get(f.id);
    const text = f.text;
    return { id: f.id, kind: 'file', x: 0, y: 0, w: W, h: 62 + textHeight(text, W) + 4, title: f.name, text, fileRole: f.role, diff: n?.diff && n.diff !== 'unchanged' ? n.diff : undefined, open: f.id };
  };
  const callers = m.usedBy.map((id) => archCard(model, id)).filter(Boolean) as DrillCard[];
  const targets = [...new Set(m.files.flatMap((f) => f.uses))].filter((u) => u !== sysId).map((id) => archCard(model, id)).filter(Boolean) as DrillCard[];
  targets.sort((a, b) => (a.node!.kind === 'store' ? 0 : 1) - (b.node!.kind === 'store' ? 0 : 1));

  const cards: DrillCard[] = [];
  const columns: DrillColumn[] = [];
  let x = 0;
  let maxH = 0;
  const placeCol = (title: string, list: DrillCard[], w: number) => {
    if (!list.length) return;
    const h = column(list, x);
    maxH = Math.max(maxH, h);
    columns.push({ title, x: x - PAD, y: 0, w: w + PAD * 2, h: 0 });
    cards.push(...list);
    x += w + COL_GAP;
  };
  placeCol('부르는 쪽', callers, 220);
  for (const st of STAGES) placeCol(st.title, m.files.filter((f) => st.roles.includes(f.role)).map(fileCard), W);
  placeCol('쓰는 것', targets, 220);
  for (const c of columns) c.h = maxH + PAD;

  const ids = new Set(cards.map((c) => c.id));
  const edges: DrillEdge[] = [];
  for (const f of m.files) {
    for (const t of f.imports) if (ids.has(t) && t !== f.id) edges.push({ id: `${f.id}->${t}`, source: f.id, target: t, tone: 'import' });
    for (const u of f.uses) if (ids.has(u)) edges.push({ id: `${f.id}->${u}`, source: f.id, target: u, tone: toneOf(model, u) });
  }
  for (const c of callers)
    for (const f of m.files.filter((f) => f.role === 'api' && f.apis.length)) edges.push({ id: `${c.id}->${f.id}`, source: c.id, target: f.id, label: 'API', tone: 'calls' });
  return { cards, edges: edges.slice(0, 160), columns };
}

function storeLayout(model: Model, n: DNode, e: Explain): DrillLayout {
  const uses = e.uses ?? [];
  const W = 280;
  const useCards: DrillCard[] = uses.map((u, i) => {
    const sys = model.nodes.find((x) => x.id === u.system);
    const title = `${sys?.label ?? u.system}${u.moduleTitle && u.moduleTitle !== sys?.label ? ` > ${u.moduleTitle}` : ''}`;
    const chips = u.ways.map((w) => w.replace(/\s*\(.*\)$/, '')).filter((w) => w.length < 14);
    return { id: `use:${n.id}:${i}`, kind: 'use', x: 0, y: 0, w: W, h: 70 + textHeight(u.text, W) + (chips.length ? 26 : 0), title, text: u.text, chips, node: sys, drill: u.module ? [u.system, u.module] : [u.system] };
  });
  // 코드에서 쓰는 곳을 못 찾았으면 연결된 구성 요소라도 보여 줍니다
  if (!useCards.length) {
    for (const x of model.edges.filter((x) => x.layer === 'arch' && x.target === n.id)) {
      const c = archCard(model, x.source, { w: W });
      if (c) useCards.push(c);
    }
  }
  const center: DrillCard = { id: n.id, kind: 'arch', x: 0, y: 0, w: 300, h: 92 + textHeight(e.what, 300), title: n.label, sub: e.what, node: n, big: true };
  const right: DrillCard[] = [];
  for (const t of e.tables ?? []) {
    right.push({ id: `table:${n.id}:${t.name}`, kind: 'table', x: 0, y: 0, w: 260, h: 66 + t.fields.slice(0, 10).reduce((a, f) => a + (f.note ? 41 : 25), 0) + (t.fields.length > 10 ? 24 : 0), title: t.name, sub: `${t.entity} 파일에서 정의`, fields: t.fields, open: `file:${t.file}` });
  }
  for (const w of e.ways ?? []) right.push({ id: `way:${n.id}:${w.name}`, kind: 'way', x: 0, y: 0, w: 260, h: 60 + textHeight(w.text, 260), title: w.name, text: w.text });
  const hL = column(useCards, 0);
  const cx = (useCards.length ? W + COL_GAP : 0);
  const rx = cx + 300 + COL_GAP;
  const hR = column(right, rx);
  const maxH = Math.max(hL, hR, HEAD + center.h);
  center.x = cx;
  center.y = HEAD + Math.max(0, (Math.max(hL, hR) - HEAD - center.h) / 2);
  const edges: DrillEdge[] = useCards.map((u, i) => ({ id: `${u.id}->c`, source: u.id, target: n.id, tone: 'data', label: uses[i]?.ways.length ? undefined : undefined }));
  for (const r of right) edges.push({ id: `c->${r.id}`, source: n.id, target: r.id, tone: 'data', dashed: true });
  const columns: DrillColumn[] = [];
  if (useCards.length) columns.push({ title: '쓰는 곳과 쓰는 방식', x: -PAD, y: 0, w: W + PAD * 2, h: maxH + PAD });
  if (right.length) columns.push({ title: e.tables?.length ? `안에 있는 표 ${e.tables.length}개` : '쓰는 방식의 뜻', x: rx - PAD, y: 0, w: 260 + PAD * 2, h: maxH + PAD });
  return { cards: [...useCards, center, ...right], edges, columns };
}

function externalLayout(model: Model, n: DNode, e: Explain): DrillLayout {
  const uses = e.uses ?? [];
  const W = 280;
  let left: DrillCard[] = uses.map((u, i) => {
    const sys = model.nodes.find((x) => x.id === u.system);
    return { id: `use:${n.id}:${i}`, kind: 'use', x: 0, y: 0, w: W, h: 70 + textHeight(u.text, W), title: `${sys?.label ?? u.system}${u.moduleTitle && u.moduleTitle !== sys?.label ? ` > ${u.moduleTitle}` : ''}`, text: u.text, node: sys, drill: u.module ? [u.system, u.module] : [u.system] };
  });
  if (!left.length) left = model.edges.filter((x) => x.layer === 'arch' && x.target === n.id).map((x) => archCard(model, x.source, { w: W })).filter(Boolean) as DrillCard[];
  const center: DrillCard = { id: n.id, kind: 'arch', x: 0, y: 0, w: 300, h: 92 + textHeight(e.what, 300), title: n.label, sub: e.what, node: n, big: true };
  const hL = column(left, 0);
  center.x = left.length ? W + COL_GAP : 0;
  center.y = HEAD + Math.max(0, (hL - HEAD - center.h) / 2);
  const edges: DrillEdge[] = left.map((l) => ({ id: `${l.id}->c`, source: l.id, target: n.id, tone: toneOf(model, n.id) }));
  const columns: DrillColumn[] = left.length ? [{ title: String(n.meta?.role) === 'deploy' ? '여기로 배포하는 작업' : '쓰는 곳', x: -PAD, y: 0, w: W + PAD * 2, h: Math.max(hL, HEAD + center.h) + PAD }] : [];
  return { cards: [...left, center], edges, columns };
}

function ciLayout(model: Model, n: DNode, e: Explain): DrillLayout {
  const triggers = ((n.meta?.triggers as string[]) ?? []).map((t) => ({ push: '코드를 올릴 때', pull_request: 'PR을 열거나 고칠 때', workflow_dispatch: '손으로 실행할 때', schedule: '정해진 시간마다', release: '릴리스를 만들 때' })[t] ?? t);
  const archE = model.edges.filter((x) => x.layer === 'arch' && x.source === n.id);
  const builds = archE.filter((x) => x.kind === 'runs').map((x) => archCard(model, x.target)).filter(Boolean) as DrillCard[];
  const deploys = archE.filter((x) => x.kind === 'deploys').map((x) => archCard(model, x.target)).filter(Boolean) as DrillCard[];
  const W = 240;
  const cards: DrillCard[] = [];
  const edges: DrillEdge[] = [];
  const columns: DrillColumn[] = [];
  const trig: DrillCard = { id: `trigger:${n.id}`, kind: 'trigger', x: 0, y: HEAD, w: 200, h: 60 + triggers.length * 20, title: '언제 도나요', chips: triggers };
  cards.push(trig);
  let x = 200 + COL_GAP / 1.5;
  let prev = trig.id;
  const steps = e.steps ?? [];
  steps.forEach((s, i) => {
    const c: DrillCard = { id: `step:${n.id}:${i}`, kind: 'step', x, y: HEAD, w: W, h: 70 + textHeight(s.text, W), title: `${i + 1}. ${s.title}`, text: s.text };
    cards.push(c);
    edges.push({ id: `${prev}->${c.id}`, source: prev, target: c.id, tone: 'infra' });
    prev = c.id;
    x += W + COL_GAP / 1.5;
  });
  const stepH = Math.max(trig.h, ...cards.map((c) => c.h));
  if (deploys.length) {
    const h = column(deploys, x, HEAD);
    cards.push(...deploys);
    for (const d of deploys) edges.push({ id: `${prev}->${d.id}`, source: prev, target: d.id, tone: 'infra', label: '배포' });
    columns.push({ title: '배포하는 곳', x: x - PAD, y: 0, w: 220 + PAD * 2, h: Math.max(h, HEAD + stepH) + PAD });
  }
  if (builds.length) {
    const top = HEAD + stepH + 110;
    let bx = 200 + COL_GAP / 1.5;
    for (const b of builds) {
      b.x = bx;
      b.y = top;
      bx += 220 + GAP;
    }
    cards.push(...builds);
    const first = cards.find((c) => c.kind === 'step');
    for (const b of builds) edges.push({ id: `${b.id}->${first?.id ?? trig.id}`, source: b.id, target: first?.id ?? trig.id, tone: 'infra', label: '빌드할 코드' });
  }
  columns.unshift({ title: `${n.label} 작업 순서`, x: -PAD, y: 0, w: x - COL_GAP / 1.5 + PAD * 2, h: HEAD + stepH + PAD });
  return { cards, edges, columns };
}

export const textShort = shortText;
