import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTree, defaultExpanded, fullView } from '../viewer/src/graph';
import { layout } from '../viewer/src/layout';
import { viewerDir } from './paths';
import type { Model } from './shared/model';

/** 뷰어와 모델을 파일 하나에 담은 HTML. 서버 없이 열 수 있습니다 */
export function exportHtml(model: Model): string {
  const dir = viewerDir();
  let html = readFileSync(join(dir, 'index.html'), 'utf8');
  const assets = join(dir, 'assets');
  const files = readdirSync(assets);
  html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/assets\/([^"]+)"[^>]*>/g, (_, f) => `<style>${readFileSync(join(assets, f), 'utf8')}</style>`);
  html = html.replace(/<script type="module" crossorigin src="\.\/assets\/([^"]+)"><\/script>/g, (_, f) => {
    const js = readFileSync(join(assets, f), 'utf8').replace(/<\/script/gi, '<\\/script');
    return `<script type="module">${js}</script>`;
  });
  if (!files.length) throw new Error('뷰어 파일이 없습니다');
  const data = JSON.stringify(model).replace(/</g, '\\u003c');
  return html.replace('<head>', `<head>\n<script>window.__ARCHLENS_MODEL__=${data}</script>`);
}

const CANVAS_COLOR: Record<string, string> = { added: '4', removed: '1', changed: '3' };
const LAYER_COLOR: Record<string, string | undefined> = { arch: '5', code: undefined, api: '6', infra: '2' };

/** atlas, Obsidian 에서 여는 JSON Canvas. 처음 화면에 보이는 정도로 펼쳐 그립니다 */
export async function exportCanvas(model: Model, budget = 80): Promise<string> {
  const tree = buildTree(model, { layers: { arch: false, code: true, api: true, infra: true }, showAux: false, showPackages: false });
  const vis = fullView(tree, defaultExpanded(tree, budget));
  const placed = await layout(vis.nodes, vis.edges);
  const byId = new Map(vis.nodes.map((n) => [n.id, n]));
  const abs = (id: string) => {
    let x = 0;
    let y = 0;
    let cur: string | undefined = id;
    while (cur) {
      const p = placed.nodes.get(cur);
      if (!p) break;
      x += p.x;
      y += p.y;
      cur = byId.get(cur)?.parent;
    }
    return { x: Math.round(x), y: Math.round(y) };
  };
  const safe = (id: string) => id.replace(/[^\w-]/g, '_').slice(0, 120);
  const nodes = vis.nodes.map((v) => {
    const p = placed.nodes.get(v.id)!;
    const { x, y } = abs(v.id);
    const color = (v.node.diff && CANVAS_COLOR[v.node.diff]) || LAYER_COLOR[v.node.layer];
    if (v.container === 'open') return { id: safe(v.id), type: 'group', x, y, width: Math.round(p.width), height: Math.round(p.height), label: v.label, ...(color ? { color } : {}) };
    const lines = [`**${v.label}**`];
    if (v.container === 'closed') lines.push(`${v.counts?.leaves ?? 0}개 항목`);
    if (v.node.detail) lines.push(v.node.detail);
    if (v.node.path && v.node.kind !== 'dir') lines.push(`\`${v.node.path}\``);
    return { id: safe(v.id), type: 'text', x, y, width: Math.round(p.width), height: Math.round(Math.max(p.height, 60)), text: lines.join('\n\n'), ...(color ? { color } : {}) };
  });
  const edges = vis.edges.map((e) => ({
    id: safe(e.id),
    fromNode: safe(e.source),
    toNode: safe(e.target),
    fromSide: 'right',
    toSide: 'left',
    ...(e.count > 1 || e.labels.length ? { label: [e.labels.slice(0, 2).join(', '), e.count > 1 ? `${e.count}` : ''].filter(Boolean).join(' ') } : {}),
    ...(CANVAS_COLOR[e.diff] ? { color: CANVAS_COLOR[e.diff] } : e.kind === 'calls' ? { color: '5' } : {}),
  }));
  return JSON.stringify({ nodes, edges }, null, 2);
}
