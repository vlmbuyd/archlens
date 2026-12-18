import { Background, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react';
import { memo, useEffect, useMemo, useState } from 'react';
import type { Model } from '../../src/shared/model';
import type { DrillCard, DrillColumn, DrillLayout } from './drill';
import { FILE_GLYPH, FILE_ROLE_LABEL, Glyph, NodeIcon, TechChip, type Glyph as GlyphName } from './icons';
import { DIFF_LABEL, ROLE_LABEL } from './labels';

type CardData = { card: DrillCard; dim: boolean; selected: boolean; fresh: boolean };

const SIDES = [
  ['l', Position.Left],
  ['r', Position.Right],
  ['t', Position.Top],
  ['b', Position.Bottom],
] as const;
const handles = SIDES.flatMap(([k, p]) => [
  <Handle key={`s${k}`} id={`s${k}`} type="source" position={p} className="bp-handle" isConnectable={false} />,
  <Handle key={`t${k}`} id={`t${k}`} type="target" position={p} className="bp-handle" isConnectable={false} />,
]);

const KIND_GLYPH: Partial<Record<DrillCard['kind'], GlyphName>> = { module: 'folder', table: 'model', way: 'cache', step: 'loop', trigger: 'entry' };

function accentOf(c: DrillCard) {
  if (c.kind === 'file') {
    const r = c.fileRole;
    if (r === 'api' || r === 'entry' || r === 'screen') return 'var(--api)';
    if (r === 'data' || r === 'model') return 'var(--data)';
    if (r === 'client') return 'var(--edge-calls)';
    return 'var(--code)';
  }
  if (c.kind === 'table' || c.kind === 'way') return 'var(--data)';
  if (c.kind === 'step' || c.kind === 'trigger') return 'var(--infra)';
  if (c.kind === 'module') return 'var(--api)';
  return undefined;
}

const DrillNode = memo(({ data }: NodeProps) => {
  const { card: c, dim, selected, fresh } = data as unknown as CardData;
  const role = String(c.node?.meta?.role ?? '');
  const accent = accentOf(c);
  const glyph: GlyphName | undefined = c.kind === 'file' ? FILE_GLYPH[c.fileRole ?? 'other'] : KIND_GLYPH[c.kind];
  const tech = c.big ? ((c.node?.meta?.tech as string[]) ?? []).slice(0, 5) : [];
  const sub = c.kind === 'file' ? FILE_ROLE_LABEL[c.fileRole ?? 'other'] : c.sub ?? (c.node ? (c.node.detail && c.node.detail !== ROLE_LABEL[role] ? c.node.detail : ROLE_LABEL[role]) : undefined);
  return (
    <div
      className={`dr-card kind-${c.kind} ${c.node ? `role-${role}` : ''} ${c.big ? 'big' : ''} ${c.diff ? `diff-${c.diff}` : ''} ${dim ? 'dim' : ''} ${selected ? 'selected' : ''} ${fresh ? 'fresh' : ''} ${c.drill || c.open ? 'can-open' : ''}`}
      style={accent ? ({ ['--accent' as string]: accent } as React.CSSProperties) : undefined}
    >
      {handles}
      <div className="dr-head">
        {c.node ? (
          <NodeIcon node={c.node} size={c.big ? 44 : 30} />
        ) : (
          <span className="ar-icon dr-glyph" style={{ width: 30, height: 30 }}>
            <Glyph name={glyph ?? 'other'} size={16} />
          </span>
        )}
        <div className="ar-titles">
          <div className="ar-name" title={c.title}>{c.title}</div>
          {sub && !c.big && <div className={`dr-sub ${c.kind === 'module' && sub.includes('/') ? 'mono' : ''}`} title={sub}>{sub}</div>}
          {c.big && <div className="ar-role">{ROLE_LABEL[role] ?? ''}</div>}
        </div>
        {c.diff && <span className={`bp-diff-tag ${c.diff}`}>{DIFF_LABEL[c.diff]}</span>}
      </div>
      {c.big && c.sub && <p className="dr-text">{c.sub}</p>}
      {c.text && <p className="dr-text">{c.text}</p>}
      {c.fields && (
        <ul className="dr-fields">
          {c.fields.slice(0, 10).map((f) => (
            <li key={f.name}>
              <b>{f.name}</b>
              <span>{f.type}</span>
              {f.note && <em>{f.note}</em>}
            </li>
          ))}
          {c.fields.length > 10 && <li className="muted">외 {c.fields.length - 10}개</li>}
        </ul>
      )}
      {tech.length > 0 && <div className="ar-tech">{tech.map((t) => <TechChip key={t} name={t} />)}</div>}
      {c.chips && c.chips.length > 0 && (
        <div className="dr-chips">
          {c.chips.map((t) => <span key={t}>{t}</span>)}
        </div>
      )}
      {(c.drill || c.open) && !c.big && <span className="dr-open" aria-hidden>›</span>}
    </div>
  );
});

const ColNode = memo(({ data }: NodeProps) => {
  const { col } = data as unknown as { col: DrillColumn };
  return (
    <div className="dr-col">
      <div className="ar-lane-title">{col.title}</div>
    </div>
  );
});

const nodeTypes = { card: DrillNode, col: ColNode };

const TONE: Record<string, string> = { calls: 'var(--edge-calls)', data: 'var(--data)', import: 'var(--edge-import)', infra: 'var(--edge-infra)' };

interface Props {
  model: Model;
  layout: DrillLayout;
  pathKey: string;
  selected?: string;
  fresh: Set<string>;
  onSelect(id: string | undefined): void;
  onOpen(card: DrillCard): void;
}

function Pane({ layout, pathKey, selected, fresh, onSelect, onOpen }: Props) {
  const rf = useReactFlow();
  const [hover, setHover] = useState<string>();
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => rf.fitView({ padding: 0.12, maxZoom: 1.05, duration: 200 })));
    // 들어갈 때마다 화면에 맞춥니다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathKey]);

  const byId = useMemo(() => new Map(layout.cards.map((c) => [c.id, c])), [layout]);
  const focus = hover ?? (selected && byId.has(selected) ? selected : undefined);
  const near = useMemo(() => {
    if (!focus) return undefined;
    const s = new Set([focus]);
    for (const e of layout.edges) {
      if (e.source === focus) s.add(e.target);
      if (e.target === focus) s.add(e.source);
    }
    return s;
  }, [focus, layout.edges]);

  const nodes: Node[] = useMemo(
    () => [
      ...layout.columns.map(
        (col, i) =>
          ({
            id: `col:${i}`,
            type: 'col',
            position: { x: col.x, y: col.y },
            data: { col },
            width: col.w,
            height: col.h,
            style: { width: col.w, height: col.h },
            draggable: false,
            selectable: false,
            zIndex: 0,
          }) satisfies Node,
      ),
      ...layout.cards.map(
        (c) =>
          ({
            id: c.id,
            type: 'card',
            position: { x: c.x, y: c.y },
            data: { card: c, dim: !!near && !near.has(c.id), selected: c.id === selected, fresh: fresh.has(c.id) || (!!c.open && fresh.has(c.open)) } as unknown as Record<string, unknown>,
            width: c.w,
            height: c.h,
            style: { width: c.w, height: c.h },
            draggable: false,
            zIndex: 2,
          }) satisfies Node,
      ),
    ],
    [layout, near, selected, fresh],
  );

  const edges: Edge[] = useMemo(
    () =>
      layout.edges
        .filter((e) => byId.has(e.source) && byId.has(e.target))
        .map((e) => {
          const s = byId.get(e.source)!;
          const t = byId.get(e.target)!;
          const dx = t.x + t.w / 2 - (s.x + s.w / 2);
          const dy = t.y + t.h / 2 - (s.y + s.h / 2);
          const sameCol = Math.abs(s.x - t.x) < 20;
          let sh: string;
          let th: string;
          if (sameCol) [sh, th] = ['sr', 'tr'];
          else if (Math.abs(dy) > Math.abs(dx) * 1.2) [sh, th] = dy > 0 ? ['sb', 'tt'] : ['st', 'tb'];
          else [sh, th] = dx > 0 ? ['sr', 'tl'] : ['sl', 'tr'];
          const hot = !!focus && (e.source === focus || e.target === focus);
          const color = TONE[e.tone];
          return {
            id: e.id,
            source: e.source,
            target: e.target,
            sourceHandle: sh,
            targetHandle: th,
            type: 'default',
            animated: e.tone === 'calls',
            label: e.label && (hot || !focus) ? e.label : undefined,
            labelBgPadding: [6, 3],
            labelBgBorderRadius: 6,
            labelStyle: { fontSize: 11, fill: 'var(--text)', fontFamily: 'var(--font)' },
            labelBgStyle: { fill: 'var(--panel)', stroke: 'var(--line)' },
            markerEnd: { type: MarkerType.ArrowClosed, color, width: 15, height: 15 },
            style: { stroke: color, strokeWidth: hot ? 2.3 : 1.5, opacity: focus && !hot ? 0.15 : 0.9, strokeDasharray: e.dashed ? '5 5' : undefined },
            zIndex: hot ? 4 : 1,
          } satisfies Edge;
        }),
    [layout.edges, byId, focus],
  );

  return (
    <div className="bp-pane">
      {layout.empty && !layout.cards.length ? (
        <div className="bp-empty">{layout.empty}</div>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          minZoom={0.1}
          maxZoom={2}
          nodesDraggable={false}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_, n) => (n.type === 'card' ? onSelect(n.id) : onSelect(undefined))}
          onNodeDoubleClick={(_, n) => {
            const c = byId.get(n.id);
            if (c) onOpen(c);
          }}
          onNodeMouseEnter={(_, n) => n.type === 'card' && setHover(n.id)}
          onNodeMouseLeave={() => setHover(undefined)}
          onPaneClick={() => onSelect(undefined)}
        >
          <Background gap={24} size={1} />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
      )}
    </div>
  );
}

export function DrillPane(props: Props) {
  return (
    <ReactFlowProvider>
      <Pane {...props} />
    </ReactFlowProvider>
  );
}
