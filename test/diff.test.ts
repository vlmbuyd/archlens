import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { analyzeSnapshot } from '../src/analyze';
import { diffModels } from '../src/diff';
import { snapshotOf } from '../src/scan';

const fixture = resolve(__dirname, 'fixtures/fullstack');
const dir = mkdtempSync(join(tmpdir(), 'archlens-test-'));
cpSync(fixture, dir, { recursive: true });
const base = analyzeSnapshot(snapshotOf(dir, { git: false }), { name: 'base', root: dir });

// 새 API 호출 하나를 더하고, users.ts 를 지웁니다
writeFileSync(
  join(dir, 'frontend/src/api/comments.ts'),
  "import { client } from './client';\nexport const getComments = (id: number) => client.get(`/meetings/${id}/comments`);\n",
);
rmSync(join(dir, 'frontend/src/api/users.ts'));
const head = analyzeSnapshot(snapshotOf(dir, { git: false }), { name: 'head', root: dir });
const { model, summary } = diffModels(base, head);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('변경 비교', () => {
  it('추가와 삭제 파일을 찾습니다', () => {
    expect(summary.files.added).toContain('frontend/src/api/comments.ts');
    expect(summary.files.removed).toContain('frontend/src/api/users.ts');
  });
  it('백엔드에 없는 새 호출을 따로 알립니다', () => {
    expect(summary.unmatchedCalls.added.some((c) => c.includes('/api/meetings/{}/comments'))).toBe(true);
  });
  it('지운 파일에서 나가던 관계는 삭제로 남깁니다', () => {
    const gone = model.edges.filter((e) => e.source === 'file:frontend/src/api/users.ts');
    expect(gone.length).toBeGreaterThan(0);
    expect(gone.every((e) => e.diff === 'removed')).toBe(true);
  });
});
