import { basename, resolve } from 'node:path';
import { analyzeSnapshot } from './analyze';
import { diffModels } from './diff';
import { currentBranch, extractCommit, gitTop, hasWorkingChanges, resolveBase, revParse, shortSha } from './git';
import { readNotes } from './notes';
import { snapshotOf } from './scan';
import type { Layer, Model } from './shared/model';

export type { Model } from './shared/model';
export { summaryMarkdown } from './summary';

export interface BuildOptions {
  root: string;
  /** 비교 기준. 기본은 main 과 갈라진 지점. false 면 비교하지 않습니다 */
  base?: string | false;
  /** 비교 대상. 기본은 지금 작업 트리 */
  head?: string;
  layers?: Layer[];
}

/** 기준 커밋 모델은 바뀌지 않으니 한 번만 만듭니다 (지켜보기 모드에서 다시 씁니다) */
const baseCache = new Map<string, Model>();

export function buildModel(opts: BuildOptions): Model {
  const m = buildModelInner(opts);
  // Claude가 적어 둔 설명은 지금 작업 트리에서만 읽습니다
  if (!opts.head) m.notes = readNotes(resolve(opts.root));
  return m;
}

function buildModelInner(opts: BuildOptions): Model {
  const root = resolve(opts.root);
  const top = gitTop(root);
  const name = basename(top ?? root);
  const analyze = (dir: string) => analyzeSnapshot(snapshotOf(dir, { git: dir === root }), { name, root, layers: opts.layers });

  let head: Model;
  let headLabel = '지금 작업 트리';
  let headSha: string | undefined;
  if (opts.head && top) {
    headSha = revParse(root, opts.head);
    if (!headSha) throw new Error(`비교 대상 '${opts.head}' 을(를) 찾지 못했습니다`);
    const tmp = extractCommit(root, headSha);
    try {
      head = analyze(tmp.path);
    } finally {
      tmp.dispose();
    }
    headLabel = `${opts.head} (${shortSha(headSha)})`;
  } else {
    head = analyze(root);
    if (top) {
      const branch = currentBranch(root);
      headLabel = hasWorkingChanges(root) ? `${branch} + 커밋하지 않은 변경` : branch;
    }
  }
  if (opts.base === false || !top) return head;

  const base = resolveBase(root, opts.base);
  if (!base) throw new Error(`비교 기준 '${opts.base}' 을(를) 찾지 못했습니다`);
  const key = `${root}\0${base.sha}\0${(opts.layers ?? []).join()}`;
  let baseModel = baseCache.get(key);
  if (!baseModel) {
    const tmp = extractCommit(root, base.sha);
    try {
      baseModel = analyze(tmp.path);
    } finally {
      tmp.dispose();
    }
    baseCache.set(key, baseModel);
  }
  const { model, summary } = diffModels(baseModel, head);
  const isMergeBase = !opts.base && base.ref !== 'HEAD';
  return {
    ...model,
    diff: {
      base: { ref: base.ref, sha: base.sha, label: isMergeBase ? `${base.ref} (${shortSha(base.sha)})` : `${base.ref} (${shortSha(base.sha)})` },
      head: { ref: opts.head ?? 'WORKTREE', sha: headSha, label: headLabel },
      summary,
    },
  };
}
