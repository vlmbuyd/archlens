import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Model, Note } from './shared/model';

/**
 * Claude가 남기는 설명 파일. 저장소의 .archlens/notes.json 에 둡니다.
 * {
 *   "version": 1,
 *   "notes": {
 *     "arch:store:redis": { "summary": "...", "points": ["..."], "hash": "<facts 에 나온 hash>" }
 *   }
 * }
 * hash 는 설명을 쓸 때의 코드 상태입니다. 지금 hash 와 다르면 뷰어가 "코드가 바뀐 뒤" 라고 알려 줍니다.
 */
export const NOTES_PATH = '.archlens/notes.json';

export function readNotes(root: string): Record<string, Note> | undefined {
  const p = join(root, NOTES_PATH);
  if (!existsSync(p)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    const notes = (raw?.notes ?? raw) as Record<string, unknown>;
    const out: Record<string, Note> = {};
    for (const [id, v] of Object.entries(notes)) {
      if (!v || typeof v !== 'object') continue;
      const n = v as Record<string, unknown>;
      if (typeof n.summary !== 'string' || !n.summary.trim()) continue;
      out[id] = {
        summary: n.summary.slice(0, 2000),
        points: Array.isArray(n.points) ? n.points.filter((x): x is string => typeof x === 'string').slice(0, 12).map((x) => x.slice(0, 500)) : undefined,
        hash: typeof n.hash === 'string' ? n.hash : undefined,
        updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : undefined,
      };
    }
    return Object.keys(out).length ? out : undefined;
  } catch {
    return undefined;
  }
}

/** Claude가 설명을 쓰기 전에 보는 사실 목록. 노드마다 지금 hash 와 정적 분석 설명, 볼 파일을 줍니다 */
export function factsOf(model: Model) {
  const items: unknown[] = [];
  const notes = model.notes ?? {};
  const hashOf = new Map(model.nodes.map((n) => [n.id, n.hash]));
  for (const n of model.nodes.filter((x) => x.layer === 'arch')) {
    const e = model.explain?.[n.id];
    const note = notes[n.id];
    items.push({
      id: n.id,
      name: n.label,
      role: n.meta?.role,
      tech: n.meta?.tech,
      hash: n.hash ?? null,
      note: note ? (note.hash && note.hash !== n.hash ? 'stale' : 'ok') : 'missing',
      autoSummary: e?.summary,
      uses: e?.uses?.map((u) => ({ text: u.text, files: u.files.map((f) => f.replace(/^file:/, '')) })),
      tables: e?.tables?.map((t) => t.name),
      modules: e?.modules?.map((m) => ({
        id: m.id,
        title: m.title,
        dir: m.dir,
        hash: m.hash,
        note: notes[m.id] ? (notes[m.id].hash && notes[m.id].hash !== m.hash ? 'stale' : 'ok') : 'missing',
        autoSummary: m.text,
        files: m.files.map((f) => ({ path: f.path, role: f.role, auto: f.text })),
      })),
    });
  }
  void hashOf;
  return { notesFile: NOTES_PATH, overview: model.overview, items };
}
