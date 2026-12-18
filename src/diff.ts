import type { DEdge, DiffStatus, DiffSummary, DNode, Model } from './shared/model';

const LEAF_KINDS = new Set(['file', 'endpoint', 'external', 'image', 'container', 'workflow', 'job', 'resource', 'package', 'system', 'store']);

/** 기준(base)과 지금(head) 모델을 합쳐, 노드와 관계마다 바뀐 상태를 적습니다 */
export function diffModels(base: Model, head: Model): { model: Model; summary: DiffSummary } {
  const baseNodes = new Map(base.nodes.map((n) => [n.id, n]));
  const headNodes = new Map(head.nodes.map((n) => [n.id, n]));
  const nodes: DNode[] = [];
  for (const n of head.nodes) {
    const prev = baseNodes.get(n.id);
    let diff: DiffStatus = 'unchanged';
    if (!prev) diff = 'added';
    else if (LEAF_KINDS.has(n.kind) && (prev.hash ?? '') !== (n.hash ?? '')) diff = 'changed';
    nodes.push({ ...n, diff });
  }
  for (const n of base.nodes) if (!headNodes.has(n.id)) nodes.push({ ...n, diff: 'removed' });

  const baseEdges = new Map(base.edges.map((e) => [e.id, e]));
  const headEdges = new Map(head.edges.map((e) => [e.id, e]));
  const edges: DEdge[] = [];
  for (const e of head.edges) edges.push({ ...e, diff: baseEdges.has(e.id) ? 'unchanged' : 'added' });
  for (const e of base.edges) if (!headEdges.has(e.id)) edges.push({ ...e, diff: 'removed' });

  const byStatus = (pred: (n: DNode) => boolean, s: DiffStatus) => nodes.filter((n) => pred(n) && n.diff === s);
  const isFile = (n: DNode) => n.kind === 'file';
  const isEndpoint = (n: DNode) => n.kind === 'endpoint';
  const isInfra = (n: DNode) => n.layer === 'infra' && n.kind !== 'group';
  const isArch = (n: DNode) => n.layer === 'arch';
  const label = (n: DNode) => n.path ?? n.label;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edgeText = (e: DEdge) => `${nodeById.get(e.source)?.path ?? nodeById.get(e.source)?.label ?? e.source} → ${nodeById.get(e.target)?.label ?? e.target}`;

  const summary: DiffSummary = {
    nodes: {
      added: nodes.filter((n) => n.diff === 'added' && LEAF_KINDS.has(n.kind)).length,
      removed: nodes.filter((n) => n.diff === 'removed' && LEAF_KINDS.has(n.kind)).length,
      changed: nodes.filter((n) => n.diff === 'changed').length,
    },
    edges: { added: edges.filter((e) => e.diff === 'added').length, removed: edges.filter((e) => e.diff === 'removed').length },
    files: { added: byStatus(isFile, 'added').map(label), removed: byStatus(isFile, 'removed').map(label), changed: byStatus(isFile, 'changed').map(label) },
    endpoints: {
      added: byStatus((n) => isEndpoint(n) && !n.tags?.includes('unmatched'), 'added').map((n) => n.label),
      removed: byStatus((n) => isEndpoint(n) && !n.tags?.includes('unmatched'), 'removed').map((n) => n.label),
      changed: byStatus(isEndpoint, 'changed').map((n) => n.label),
    },
    links: {
      added: edges.filter((e) => e.kind === 'calls' && e.layer === 'api' && e.diff === 'added').map(edgeText),
      removed: edges.filter((e) => e.kind === 'calls' && e.layer === 'api' && e.diff === 'removed').map(edgeText),
    },
    unmatchedCalls: { added: byStatus((n) => !!n.tags?.includes('unmatched'), 'added').map((n) => n.label) },
    infra: { added: byStatus(isInfra, 'added').map((n) => n.label), removed: byStatus(isInfra, 'removed').map((n) => n.label), changed: byStatus(isInfra, 'changed').map((n) => n.label) },
    arch: {
      added: byStatus(isArch, 'added').map((n) => n.label),
      removed: byStatus(isArch, 'removed').map((n) => n.label),
      changed: byStatus(isArch, 'changed').map((n) => n.label),
      links: {
        added: edges.filter((e) => e.layer === 'arch' && e.diff === 'added').map((e) => `${nodeById.get(e.source)?.label} → ${nodeById.get(e.target)?.label}`),
        removed: edges.filter((e) => e.layer === 'arch' && e.diff === 'removed').map((e) => `${nodeById.get(e.source)?.label} → ${nodeById.get(e.target)?.label}`),
      },
    },
    imports: {
      added: edges.filter((e) => e.kind === 'import' && e.diff === 'added').map(edgeText),
      removed: edges.filter((e) => e.kind === 'import' && e.diff === 'removed').map(edgeText),
    },
  };
  return { model: { ...head, nodes, edges }, summary };
}
