import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { toPosix } from './shared/fsutil';

const git = (cwd: string, args: string[], input?: Buffer) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 512 * 1024 * 1024 }).trim();

export function gitTop(dir: string): string | undefined {
  try {
    return git(dir, ['rev-parse', '--show-toplevel']);
  } catch {
    return undefined;
  }
}

export function revParse(dir: string, ref: string): string | undefined {
  try {
    return git(dir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  } catch {
    return undefined;
  }
}

export function currentBranch(dir: string) {
  try {
    return git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  } catch {
    return 'HEAD';
  }
}

/**
 * 비교 기준 커밋. 따로 정하지 않으면 main(또는 master)과 HEAD가 갈라진 지점입니다.
 * main 위에서 작업 중이면 HEAD가 되어, 아직 커밋하지 않은 변경만 보입니다.
 */
export function resolveBase(dir: string, ref?: string): { ref: string; sha: string } | undefined {
  if (ref) {
    const sha = revParse(dir, ref);
    return sha ? { ref, sha } : undefined;
  }
  const head = revParse(dir, 'HEAD');
  if (!head) return undefined;
  for (const cand of ['main', 'master', 'origin/main', 'origin/master', 'develop', 'origin/develop']) {
    if (!revParse(dir, cand)) continue;
    try {
      const mb = git(dir, ['merge-base', 'HEAD', cand]);
      return { ref: cand, sha: mb };
    } catch {
      /* 이어서 다른 후보 */
    }
  }
  return { ref: 'HEAD', sha: head };
}

/** 커밋 하나를 임시 폴더에 풀어 둡니다. 저장소 상태는 건드리지 않습니다. */
export function extractCommit(dir: string, sha: string): { path: string; dispose(): void } {
  const top = gitTop(dir)!;
  const sub = toPosix(relative(top, dir));
  const out = mkdtempSync(join(tmpdir(), 'archlens-'));
  const tree = sub ? `${sha}:${sub}` : sha;
  const tar = execFileSync('git', ['archive', '--format=tar', tree], { cwd: top, maxBuffer: 1024 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', out], { input: tar });
  return { path: out, dispose: () => rmSync(out, { recursive: true, force: true }) };
}

export function shortSha(sha: string) {
  return sha.slice(0, 7);
}

export function hasWorkingChanges(dir: string) {
  try {
    return git(dir, ['status', '--porcelain']).length > 0;
  } catch {
    return false;
  }
}
