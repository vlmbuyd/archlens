import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import type { VisEdge } from './graph';

export type EdgeData = { vis: VisEdge; points?: { x: number; y: number }[]; dim: boolean; hot: boolean };

function roundedPath(pts: { x: number; y: number }[], r = 8) {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1];
    const c = pts[i];
    const n = pts[i + 1];
    const d1 = Math.hypot(c.x - p.x, c.y - p.y);
    const d2 = Math.hypot(n.x - c.x, n.y - c.y);
    const rr = Math.min(r, d1 / 2, d2 / 2);
    const a = { x: c.x - ((c.x - p.x) / d1) * rr, y: c.y - ((c.y - p.y) / d1) * rr };
    const b = { x: c.x + ((n.x - c.x) / d2) * rr, y: c.y + ((n.y - c.y) / d2) * rr };
    d += ` L ${a.x} ${a.y} Q ${c.x} ${c.y} ${b.x} ${b.y}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

export const RoutedEdge = memo((props: EdgeProps) => {
  const { data, sourceX, sourceY, targetX, targetY, markerEnd } = props;
  const { vis, points, dim, hot } = data as unknown as EdgeData;
  const pts = points?.length ? points : [{ x: sourceX, y: sourceY }, { x: targetX, y: targetY }];
  const path = roundedPath(pts);
  const width = Math.min(1.2 + Math.log2(vis.count) * 0.9, 5) + (hot ? 1 : 0);
  // 가장 긴 구간의 가운데에 이름을 두어 겹침을 줄입니다
  let best = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    if (len > Math.hypot(pts[best + 1].x - pts[best].x, pts[best + 1].y - pts[best].y)) best = i;
  }
  const lx = (pts[best].x + (pts[best + 1] ?? pts[best]).x) / 2;
  const ly = (pts[best].y + (pts[best + 1] ?? pts[best]).y) / 2;
  const showLabel = hot && (vis.labels.length > 0 || vis.count > 1);
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        className={`bp-edge kind-${vis.kind} diff-${vis.diff} ${dim ? 'dim' : ''} ${hot ? 'hot' : ''}`}
        style={{ strokeWidth: width }}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div className={`bp-edge-label diff-${vis.diff}`} style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
            {vis.labels.slice(0, 3).join(', ')}
            {vis.labels.length > 3 ? ` 외 ${vis.labels.length - 3}` : ''}
            {vis.count > 1 ? ` (${vis.count})` : ''}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
