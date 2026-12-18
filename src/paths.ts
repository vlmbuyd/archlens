import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** 빌드한 뷰어 폴더 (dist/viewer). 소스에서 실행할 때도 찾습니다 */
export function viewerDir() {
  for (const c of [join(here, 'viewer'), resolve(here, '../dist/viewer')]) if (existsSync(join(c, 'index.html'))) return c;
  return join(here, 'viewer');
}

export function packageRoot() {
  for (const c of [resolve(here, '..'), here]) if (existsSync(join(c, 'package.json'))) return c;
  return resolve(here, '..');
}
