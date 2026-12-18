import { Background, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node } from '@xyflow/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { VisEdge, VisNode } from './graph';
import { neighbors } from './graph';
import { layout, type Placed } from './layout';
import { BoxNode, LeafNode, type NodeData } from './Nodes';
import { RoutedEdge, type EdgeData } from './RoutedEdge';

const nodeTypes = { leaf: LeafNode, box: BoxNode };
const edgeTypes = { routed: RoutedEdge };

const DIFF_COLOR: Record<string, string> = { added: 'var(--added)', removed: 'var(--removed)', changed: 'var(--changed)' };
const KIND_COLOR: Record<string, string> = {
  import: 'var(--edge-import)',
  calls: 'var(--edge-calls)',
  handles: 'var(--edge-handles)',
};

export interface PaneProps {
  title: string;
  vis: { nodes: VisNode[]; edges: VisEdge[] };
  selected?: string;
  focusId?: { id: string; nonce: number };
  onSelect(id: string | undefined): void;
  onToggle?(id: string): void;
  empty?: string;
  direction: 'RIGHT' | 'DOWN';
  fresh?: Set<string>;
}

function Pane(props: PaneProps) {
  const { vis, selected, onSelect, onToggle, direction } = props;
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [hover, setHover] = useState<string>();
  const [busy, setBusy] = useState(false);
  const rf = useReactFlow();
  const fitKey = useRef<string | undefined>(undefined);
  const wrap = useRef<HTMLDivElement>(null);
  const lastToggle = useRef<string | undefined>(undefined);
  const sig = useMemo(() => JSON.stringify([vis.nodes.map((n) => [n.id, n.container, n.parent]), vis.edges.map((e) => e.id), direction]), [vis, direction]);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    layout(vis.nodes, vis.edges, direction)
      .then((p) => alive && setPlaced(p))
      .catch((e) => console.error('배치 실패', e))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const absPos = (id: string) => {
    let x = 0;
    let y = 0;
    let cur: string | undefined = id;
    const byId = new Map(vis.nodes.map((n) => [n.id, n]));
    while (cur) {
      const p = placed?.nodes.get(cur);
      if (!p) break;
      x += p.x;
      y += p.y;
      cur = byId.get(cur)?.parent;
    }
    const me = placed?.nodes.get(id);
    return { x: x + (me?.width ?? 0) / 2, y: y + (me?.height ?? 0) / 2 };
  };

  /** 처음 열 때와 방향을 바꿀 때 화면에 맞춥니다. 너무 작아지면 바뀐 곳을 읽을 수 있는 크기로 보여 줍니다 */
  const fitNow = () => {
    if (!placed) return;
    const rect = (id: string) => {
      const me = placed.nodes.get(id)!;
      const c = absPos(id);
      return { x: c.x - me.width / 2, y: c.y - me.height / 2, width: me.width, height: me.height };
    };
    const union = (ids: string[]) => {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const id of ids) {
        if (!placed.nodes.has(id)) continue;
        const r = rect(id);
        x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y); x2 = Math.max(x2, r.x + r.width); y2 = Math.max(y2, r.y + r.height);
      }
      return x1 === Infinity ? undefined : { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
    };
    const tops = vis.nodes.filter((n) => !n.parent).map((n) => n.id);
    const all = union(tops);
    if (!all) return;
    const el = wrap.current;
    const w = el?.clientWidth ?? 800;
    const h = el?.clientHeight ?? 600;
    const fitZoom = Math.min(w / (all.width * 1.08), h / (all.height * 1.08), 1.1);
    const READABLE = 0.55;
    if (fitZoom >= READABLE) {
      rf.fitBounds(all, { padding: 0.06, duration: 0 });
      return;
    }
    const changed = vis.nodes
      .filter((n) => !n.container && !n.context && ((n.node.diff && n.node.diff !== 'unchanged') || (n.counts && n.counts.added + n.counts.changed + n.counts.removed > 0)))
      .map((n) => n.id);
    const focusBox = union(changed.length ? changed : tops.slice(0, 1)) ?? all;
    // 바뀐 곳이 한 화면에 들어오면 주변도 함께 보이도록 읽을 수 있는 가장 작은 배율을 씁니다
    const z = READABLE;
    rf.setCenter(focusBox.x + focusBox.width / 2, focusBox.y + focusBox.height / 2, { zoom: z, duration: 0 });
  };

  useEffect(() => {
    if (!placed) return;
    if (fitKey.current !== direction) {
      fitKey.current = direction;
      requestAnimationFrame(() => requestAnimationFrame(fitNow));
    } else if (lastToggle.current && placed.nodes.has(lastToggle.current)) {
      const p = absPos(lastToggle.current);
      lastToggle.current = undefined;
      requestAnimationFrame(() => rf.setCenter(p.x, p.y, { zoom: rf.getZoom(), duration: 300 }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  useEffect(() => {
    if (!props.focusId || !placed?.nodes.has(props.focusId.id)) return;
    const p = absPos(props.focusId.id);
    requestAnimationFrame(() => rf.setCenter(p.x, p.y, { zoom: Math.max(rf.getZoom(), 0.9), duration: 400 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focusId?.nonce, placed]);

  const focus = hover ?? selected;
  const near = useMemo(() => (focus ? neighbors(vis.edges, focus) : undefined), [focus, vis.edges]);

  const toggle = (id: string) => {
    lastToggle.current = id;
    onToggle?.(id);
  };

  const nodes: Node[] = useMemo(() => {
    if (!placed) return [];
    return vis.nodes
      .filter((n) => placed.nodes.has(n.id))
      .map((n) => {
        const p = placed.nodes.get(n.id)!;
        const isOpen = n.container === 'open';
        const data: NodeData = { vis: n, dim: !!near && !near.has(n.id) && !isOpen, selected: selected === n.id, fresh: !!props.fresh?.has(n.id) && !isOpen, onToggle: n.container && onToggle ? toggle : undefined };
        return {
          id: n.id,
          type: n.container ? 'box' : 'leaf',
          position: { x: p.x, y: p.y },
          parentId: n.parent,
          data: data as unknown as Record<string, unknown>,
          width: p.width,
          height: p.height,
          style: { width: p.width, height: p.height },
          draggable: false,
          selectable: true,
          zIndex: isOpen ? 0 : 2,
        } satisfies Node;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, vis.nodes, near, selected, props.fresh]);

  const edges: Edge[] = useMemo(() => {
    if (!placed) return [];
    return vis.edges.map((e) => {
      const hot = !!focus && (e.source === focus || e.target === focus);
      const color = DIFF_COLOR[e.diff] ?? KIND_COLOR[e.kind] ?? 'var(--edge-infra)';
      const data: EdgeData = { vis: e, points: placed.edges.get(e.id)?.points, dim: !!focus && !hot, hot };
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: 'routed',
        data: data as unknown as Record<string, unknown>,
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
        style: { stroke: color },
        zIndex: hot ? 5 : 1,
      } satisfies Edge;
    });
  }, [placed, vis.edges, focus]);

  return (
    <div className="bp-pane" ref={wrap}>
      <div className="bp-pane-title">
        {props.title}
        {busy && <span className="bp-busy">배치 중</span>}
      </div>
      {props.empty ? (
        <div className="bp-empty">{props.empty}</div>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={0.05}
          maxZoom={2.5}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable
          onlyRenderVisibleElements
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_, n) => onSelect(n.id)}
          onNodeMouseEnter={(_, n) => {
            const v = (n.data as unknown as NodeData).vis;
            if (v.container !== 'open') setHover(n.id);
          }}
          onNodeMouseLeave={() => setHover(undefined)}
          onPaneClick={() => onSelect(undefined)}
        >
          <Background gap={24} size={1} />
          <Controls showInteractive={false} position="bottom-right" />
          <MiniMap pannable zoomable position="bottom-left" nodeStrokeWidth={2} style={{ width: 168, height: 104 }} nodeColor={(n) => {
            const v = (n.data as unknown as NodeData).vis;
            if (v.node.diff && v.node.diff !== 'unchanged') return DIFF_COLOR[v.node.diff];
            if (v.counts && (v.counts.added || v.counts.changed || v.counts.removed) && v.container === 'closed') return 'var(--changed)';
            return v.container === 'open' ? 'transparent' : 'var(--mini)';
          }} />
        </ReactFlow>
      )}
    </div>
  );
}

export function FlowPane(props: PaneProps) {
  return (
    <ReactFlowProvider>
      <Pane {...props} />
    </ReactFlowProvider>
  );
}
