import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { VisNode } from './graph';
import { DIFF_LABEL, KIND_LABEL, badgeOf, leafLabel } from './labels';

export type NodeData = { vis: VisNode; dim: boolean; selected: boolean; fresh?: boolean; onToggle?: (id: string) => void };

const handles = (
  <>
    <Handle type="target" position={Position.Left} className="bp-handle" isConnectable={false} />
    <Handle type="source" position={Position.Right} className="bp-handle" isConnectable={false} />
  </>
);

export const LeafNode = memo(({ data }: NodeProps) => {
  const { vis, dim, selected, fresh } = data as unknown as NodeData;
  const n = vis.node;
  const badge = badgeOf(vis);
  const label = leafLabel(vis);
  return (
    <div
      className={`bp-leaf layer-${n.layer} diff-${n.diff ?? 'unchanged'} ${dim ? 'dim' : ''} ${selected ? 'selected' : ''} ${vis.context ? 'context' : ''} ${n.tags?.includes('unmatched') ? 'unmatched' : ''} ${fresh ? 'fresh' : ''}`}
      title={n.path ?? n.label}
    >
      {handles}
      <div className="bp-leaf-row">
        {badge.text && <span className={`bp-badge ${badge.cls}`}>{badge.text}</span>}
        <span className="bp-leaf-label">{label}</span>
        {n.diff && n.diff !== 'unchanged' && <span className={`bp-diff-tag ${n.diff}`}>{DIFF_LABEL[n.diff]}</span>}
      </div>
      {n.detail && <div className="bp-leaf-detail">{n.detail}</div>}
    </div>
  );
});

export const BoxNode = memo(({ data }: NodeProps) => {
  const { vis, dim, selected, onToggle, fresh } = data as unknown as NodeData;
  const n = vis.node;
  const c = vis.counts;
  const open = vis.container === 'open';
  const changes = c && (
    <span className="bp-counts">
      {c.added > 0 && <span className="added">+{c.added}</span>}
      {c.changed > 0 && <span className="changed">~{c.changed}</span>}
      {c.removed > 0 && <span className="removed">-{c.removed}</span>}
    </span>
  );
  return (
    <div className={`bp-box layer-${n.layer} kind-${n.kind} ${open ? 'open' : 'closed'} diff-${n.diff ?? 'unchanged'} ${dim ? 'dim' : ''} ${selected ? 'selected' : ''} ${fresh ? 'fresh' : ''}`}>
      {handles}
      <div
        className="bp-box-head"
        onClick={(e) => {
          if (!onToggle) return;
          e.stopPropagation();
          onToggle(vis.id);
        }}
      >
        {onToggle && <span className="bp-caret">{open ? '▾' : '▸'}</span>}
        <span className="bp-box-label">{vis.label}</span>
        {changes}
      </div>
      {!open && (
        <div className="bp-box-sub">
          {KIND_LABEL[n.kind] === '폴더' ? '파일' : '항목'} {c?.leaves ?? 0}개{n.detail ? `  ${n.detail}` : ''}
        </div>
      )}
    </div>
  );
});
