import { Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Model } from '../../src/shared/model';
import { archLayout, type ArchCard, type ArchLane } from './archLayout';
import { NodeIcon, TechChip } from './icons';
import { DIFF_LABEL, ROLE_LABEL } from './labels';

type CardData = { card: ArchCard; dim: boolean; selected: boolean; fresh: boolean };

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

const CardNode = memo(({ data }: NodeProps) => {
  const { card, dim, selected, fresh } = data as unknown as CardData;
  const n = card.node;
  const tech = ((n.meta?.tech as string[]) ?? []).slice(0, 3);
  const diff = n.diff && n.diff !== 'unchanged' ? n.diff : undefined;
  const f = card.files;
  const big = card.lane === 'client' || card.lane === 'shared' || card.lane === 'core';
  const sub = big ? ROLE_LABEL[card.role] ?? card.role : n.detail && n.detail !== ROLE_LABEL[card.role] ? n.detail : ROLE_LABEL[card.role];
  return (
    <div className={`ar-card role-${card.role} lane-${card.lane} ${big ? 'big' : 'small'} ${diff ? `diff-${diff}` : ''} ${dim ? 'dim' : ''} ${selected ? 'selected' : ''} ${fresh ? 'fresh' : ''}`}>
      {handles}
      <div className="ar-head">
        <NodeIcon node={n} size={big ? 38 : 34} />
        <div className="ar-titles">
          <div className="ar-name" title={n.label}>{n.label}</div>
          <div className="ar-role">{sub}</div>
        </div>
        {diff && <span className={`bp-diff-tag ${diff}`}>{DIFF_LABEL[diff]}</span>}
      </div>
      {big && tech.length > 0 && (
        <div className="ar-tech">
          {tech.map((t) => <TechChip key={t} name={t} />)}
        </div>
      )}
      {big && (
        <div className="ar-foot">
          <span>{Number(n.meta?.files ?? 0) > 0 ? `파일 ${n.meta?.files}개` : ''}</span>
          {f && (
            <span className="ar-files">
              {f.added > 0 && <b className="added">+{f.added}</b>}
              {f.changed > 0 && <b className="changed">~{f.changed}</b>}
              {f.removed > 0 && <b className="removed">-{f.removed}</b>}
            </span>
          )}
        </div>
      )}
    </div>
  );
});

const LaneNode = memo(({ data }: NodeProps) => {
  const { lane } = data as unknown as { lane: ArchLane };
  return (
    <div className={`ar-lane lane-${lane.key}`}>
      <div className="ar-lane-title">{lane.title}</div>
    </div>
  );
});

const nodeTypes = { card: CardNode, lane: LaneNode };

const DIFF_COLOR: Record<string, string> = { added: 'var(--added)', removed: 'var(--removed)' };

function edgeColor(kind: string, targetRole: string) {
  if (kind === 'calls') return 'var(--edge-calls)';
  if (targetRole === 'store') return 'var(--data)';
  if (kind === 'deploys' || kind === 'runs') return 'var(--edge-infra)';
  return 'var(--edge-import)';
}

interface Props {
  model: Model;
  selected?: string;
  fresh: Set<string>;
  onSelect(id: string | undefined): void;
  onOpen(id: string): void;
}

function Pane({ model, selected, fresh, onSelect, onOpen }: Props) {
  const layout = useMemo(() => archLayout(model), [model]);
  const [hover, setHover] = useState<string>();
  const rf = useReactFlow();
  const fitted = useRef(false);
  const shape = layout.cards.map((c) => c.id).join('|');

  useEffect(() => {
    if (fitted.current || !layout.cards.length) return;
    fitted.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => rf.fitView({ padding: 0.12, maxZoom: 1.05, duration: 0 })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  const focus = hover ?? selected;
  const near = useMemo(() => {
    if (!focus) return undefined;
    const s = new Set([focus]);
    for (const e of layout.edges) {
      if (e.source === focus) s.add(e.target);
      if (e.target === focus) s.add(e.source);
    }
    return s;
  }, [focus, layout.edges]);

  const byId = useMemo(() => new Map(layout.cards.map((c) => [c.id, c])), [layout]);

  const nodes: Node[] = useMemo(
    () => [
      ...layout.lanes.map(
        (l) =>
          ({
            id: `lane:${l.key}`,
            type: 'lane',
            position: { x: l.x, y: l.y },
            data: { lane: l },
            width: l.width,
            height: l.height,
            style: { width: l.width, height: l.height },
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
            data: { card: c, dim: !!near && !near.has(c.id), selected: c.id === selected, fresh: fresh.has(c.id) } as unknown as Record<string, unknown>,
            width: c.width,
            height: c.height,
            style: { width: c.width, height: c.height },
            draggable: false,
            zIndex: 2,
          }) satisfies Node,
      ),
    ],
    [layout, near, selected, fresh],
  );

  const edges: Edge[] = useMemo(
    () =>
      layout.edges.map((e) => {
        const s = byId.get(e.source)!;
        const t = byId.get(e.target)!;
        let sh: string;
        let th: string;
        const sOps = s.lane === 'ops';
        const tOps = t.lane === 'ops';
        if (sOps !== tOps) [sh, th] = sOps ? ['st', 'tb'] : ['sb', 'tt'];
        else if (s.lane === t.lane && !sOps) [sh, th] = s.y < t.y ? ['sb', 'tt'] : ['st', 'tb'];
        else [sh, th] = s.x < t.x ? ['sr', 'tl'] : ['sl', 'tr'];
        const hot = !!focus && (e.source === focus || e.target === focus);
        const diff = e.diff && e.diff !== 'unchanged' ? e.diff : undefined;
        const color = (diff && DIFF_COLOR[diff]) ?? edgeColor(e.kind, t.role);
        const showLabel = !!e.label && (hot || diff === 'added' || diff === 'removed');
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: sh,
          targetHandle: th,
          type: 'default',
          animated: e.kind === 'calls' && diff !== 'removed',
          label: showLabel ? e.label : undefined,
          labelBgPadding: [6, 3],
          labelBgBorderRadius: 6,
          labelStyle: { fontSize: 11, fill: 'var(--text)', fontFamily: 'var(--font)' },
          labelBgStyle: { fill: 'var(--panel)', stroke: 'var(--line)' },
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
          style: { stroke: color, strokeWidth: hot ? 2.4 : 1.6, opacity: focus && !hot ? 0.18 : 1, strokeDasharray: diff === 'removed' ? '6 5' : undefined },
          zIndex: hot ? 4 : 1,
        } satisfies Edge;
      }),
    [layout.edges, byId, focus],
  );

  return (
    <div className="bp-pane">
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
        onNodeDoubleClick={(_, n) => n.type === 'card' && onOpen(n.id)}
        onNodeMouseEnter={(_, n) => n.type === 'card' && setHover(n.id)}
        onNodeMouseLeave={() => setHover(undefined)}
        onPaneClick={() => onSelect(undefined)}
      >
        <Background gap={24} size={1} />
        <Controls showInteractive={false} position="bottom-right" />
        <MiniMap pannable zoomable position="bottom-left" style={{ width: 160, height: 100 }} nodeStrokeWidth={2} nodeColor={(n) => {
          if (n.type === 'lane') return 'transparent';
          const c = (n.data as unknown as CardData).card;
          if (c.node.diff === 'added') return 'var(--added)';
          if (c.node.diff === 'removed') return 'var(--removed)';
          if (c.node.diff === 'changed') return 'var(--changed)';
          return 'var(--mini)';
        }} />
      </ReactFlow>
    </div>
  );
}

export function ArchPane(props: Props) {
  return (
    <ReactFlowProvider>
      <Pane {...props} />
    </ReactFlowProvider>
  );
}
