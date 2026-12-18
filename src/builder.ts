import { dirOf, baseName } from './shared/fsutil';
import { edgeId, type DEdge, type DNode, type EdgeKind, type Layer } from './shared/model';

export const fileId = (path: string) => `file:${path}`;
export const dirId = (path: string) => `dir:${path}`;

/** 노드와 관계를 모으는 곳. 같은 ID는 한 번만 들어갑니다. */
export class GraphBuilder {
  nodes = new Map<string, DNode>();
  edges = new Map<string, DEdge>();
  warnings: string[] = [];

  addNode(node: DNode): DNode {
    const prev = this.nodes.get(node.id);
    if (prev) return prev;
    this.nodes.set(node.id, node);
    return node;
  }

  addEdge(kind: EdgeKind, source: string, target: string, layer: Layer, extra: Partial<DEdge> = {}): DEdge | undefined {
    if (source === target) return;
    const id = edgeId(kind, source, target);
    const prev = this.edges.get(id);
    if (prev) {
      const count = Number(prev.meta?.count ?? 1) + 1;
      prev.meta = { ...prev.meta, count };
      if (extra.label && prev.label && !prev.label.split(', ').includes(extra.label)) {
        prev.label = `${prev.label}, ${extra.label}`;
      }
      return prev;
    }
    const edge: DEdge = { id, source, target, kind, layer, ...extra };
    this.edges.set(id, edge);
    return edge;
  }

  /** 코드 폴더 노드를 위쪽 폴더까지 만들고 ID를 돌려줍니다. 저장소 맨 위는 노드가 없습니다. */
  ensureDir(path: string): string | undefined {
    if (!path) return undefined;
    const id = dirId(path);
    if (!this.nodes.has(id)) {
      this.addNode({ id, kind: 'dir', layer: 'code', label: `${baseName(path)}/`, path, parent: this.ensureDir(dirOf(path)) });
    }
    return id;
  }

  ensureFile(path: string, hash: string, extra: Partial<DNode> = {}): string {
    const id = fileId(path);
    if (!this.nodes.has(id)) {
      this.addNode({ id, kind: 'file', layer: 'code', label: baseName(path), path, hash, parent: this.ensureDir(dirOf(path)), ...extra });
    }
    return id;
  }

  ensureGroup(id: string, layer: Layer, label: string, extra: Partial<DNode> = {}): string {
    if (!this.nodes.has(id)) this.addNode({ id, kind: 'group', layer, label, ...extra });
    return id;
  }
}
