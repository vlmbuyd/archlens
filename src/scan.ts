import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { toPosix } from './shared/fsutil';

/** 저장소 한 벌. 지금 작업 트리일 수도, 꺼내 둔 과거 커밋일 수도 있습니다. */
export interface Snapshot {
  /** 디스크 위의 실제 폴더 */
  dir: string;
  /** 저장소 기준 상대 경로 (/ 구분) */
  files: string[];
  read(path: string): string;
}

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.turbo', '.vercel',
  'coverage', '.gradle', 'target', '.idea', '.vscode', '__pycache__', '.venv', 'venv', '.terraform',
  '.cache', '.parcel-cache', '.output', 'storybook-static', '.archlens',
]);

const MAX_FILE_BYTES = 1_000_000;

function walk(dir: string, rel = '', out: string[] = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(join(dir, entry.name), rel ? `${rel}/${entry.name}` : entry.name, out);
    } else if (entry.isFile()) {
      out.push(rel ? `${rel}/${entry.name}` : entry.name);
    }
  }
  return out;
}

function gitFiles(dir: string): string[] | null {
  try {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
      cwd: dir,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\0').filter(Boolean).map(toPosix);
  } catch {
    return null;
  }
}

export function snapshotOf(dir: string, opts: { git?: boolean } = {}): Snapshot {
  const listed = (opts.git !== false && gitFiles(dir)) || walk(dir);
  const files = [...new Set(listed)]
    .filter((f) => !f.split('/').some((seg) => SKIP_DIRS.has(seg)))
    .filter((f) => {
      try {
        const st = statSync(join(dir, f));
        return st.isFile() && st.size <= MAX_FILE_BYTES;
      } catch {
        return false; // 지워졌지만 아직 git에 남은 파일
      }
    })
    .sort();
  const cache = new Map<string, string>();
  return {
    dir,
    files,
    read(path) {
      let text = cache.get(path);
      if (text === undefined) {
        const abs = join(dir, path);
        text = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
        cache.set(path, text);
      }
      return text;
    },
  };
}
