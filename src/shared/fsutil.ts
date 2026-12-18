import { createHash } from 'node:crypto';

export const sha1 = (s: string | Buffer) => createHash('sha1').update(s).digest('hex').slice(0, 12);

/** 항상 / 로 나눈 상대 경로 */
export const toPosix = (p: string) => p.split('\\').join('/');

export const dirOf = (p: string) => {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
};

export const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);

export function joinPosix(...parts: string[]) {
  const out: string[] = [];
  for (const part of parts.join('/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}
