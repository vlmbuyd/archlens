import ELK from 'elkjs/lib/elk.bundled.js';
import type { VisEdge, VisNode } from './graph';
import { DIFF_LABEL, badgeOf, leafLabel } from './labels';

const elk = new ELK();

export interface Placed {
  nodes: Map<string, { x: number; y: number; width: number; height: number }>; // 부모 기준 좌표
  edges: Map<string, { points: { x: number; y: number }[] }>; // 전체 기준 좌표
}

let canvas: CanvasRenderingContext2D | null = null;
export function textWidth(text: string, font = '500 13px Pretendard, system-ui, sans-serif') {
  if (typeof document === 'undefined') return text.length * 7.4;
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) return text.length * 7.4;
  canvas.font = font;
  return canvas.measureText(text).width;
}

export function sizeOf(n: VisNode) {
  if (n.container === 'closed') {
    const w = Math.max(textWidth(n.label, '600 13px Pretendard, system-ui, sans-serif') + 56, 150);
    return { width: Math.min(w, 340), height: 58 };
  }
  const detail = n.node.detail ? textWidth(n.node.detail, '400 11px Pretendard, system-ui, sans-serif') : 0;
  const badge = badgeOf(n).text;
  const badgeW = badge ? textWidth(badge, '700 9.5px Pretendard, system-ui, sans-serif') + 10 + 6 : 0;
  const diff = n.node.diff && n.node.diff !== 'unchanged' ? textWidth(DIFF_LABEL[n.node.diff], '600 10px Pretendard, system-ui, sans-serif') + 12 + 6 : 0;
  const row = textWidth(leafLabel(n)) + badgeW + diff;
  const w = Math.ceil(Math.max(row, detail) + 20 + 3 + 10);
  return { width: Math.min(Math.max(w, 110), 380), height: n.node.detail ? 50 : 36 };
}

export async function layout(nodes: VisNode[], edges: VisEdge[], direction: 'RIGHT' | 'DOWN' = 'RIGHT'): Promise<Placed> {
  const kids = new Map<string | undefined, VisNode[]>();
  for (const n of nodes) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  const build = (n: VisNode): any => {
    const ch = kids.get(n.id);
    if (n.container === 'open' && ch?.length) {
      return {
        id: n.id,
        layoutOptions: {
          'elk.padding': '[top=40,left=16,bottom=16,right=16]',
          'elk.nodeLabels.placement': 'INSIDE V_TOP H_LEFT',
        },
        children: ch.map(build),
      };
    }
    return { id: n.id, ...sizeOf(n) };
  };
  const graph = {
    id: '__root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': '56',
      'elk.layered.spacing.edgeNodeBetweenLayers': '20',
      'elk.spacing.nodeNode': '20',
      'elk.spacing.edgeEdge': '8',
      'elk.spacing.componentComponent': '48',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.separateConnectedComponents': 'true',
      'elk.json.edgeCoords': 'ROOT',
    },
    children: (kids.get(undefined) ?? []).map(build),
    edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  };
  const res = await elk.layout(graph as any);
  const placed: Placed = { nodes: new Map(), edges: new Map() };
  const walk = (n: any) => {
    if (n.id !== '__root') placed.nodes.set(n.id, { x: n.x ?? 0, y: n.y ?? 0, width: n.width ?? 0, height: n.height ?? 0 });
    for (const c of n.children ?? []) walk(c);
    for (const e of n.edges ?? []) {
      const s = e.sections?.[0];
      if (s) placed.edges.set(e.id, { points: [s.startPoint, ...(s.bendPoints ?? []), s.endPoint] });
    }
  };
  walk(res);
  return placed;
}
