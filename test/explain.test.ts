import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeSnapshot } from '../src/analyze';
import { snapshotOf } from '../src/scan';

const root = resolve(__dirname, 'fixtures/explain');
const model = analyzeSnapshot(snapshotOf(root, { git: false }), { name: 'fixture', root });
const ex = model.explain ?? {};

describe('쉬운 말 설명', () => {
  it('저장소 전체를 한 문장으로 요약합니다', () => {
    expect(model.overview?.summary).toMatch(/서버 2개/);
    expect(model.overview?.summary).toMatch(/MySQL, Redis/);
  });

  it('서버를 기능 폴더로 나누고 한국어 이름을 붙입니다', () => {
    const mods = ex['arch:app:backend']?.modules ?? [];
    expect(mods.map((m) => m.title)).toEqual(expect.arrayContaining(['댓글', '회의']));
    const comment = mods.find((m) => m.title === '댓글')!;
    expect(comment.uses).toEqual(expect.arrayContaining(['arch:store:redis', 'arch:store:mysql']));
    expect(comment.usedBy).toContain('arch:app:frontend');
    expect(comment.files.some((f) => f.role === 'api')).toBe(true);
    expect(comment.files.some((f) => f.role === 'data')).toBe(true);
  });

  it('Redis 를 어떤 방식으로 쓰는지 찾습니다', () => {
    const redis = ex['arch:store:redis']!;
    expect(redis.summary).toMatch(/캐시와 카운터/);
    expect(redis.ways?.map((w) => w.name)).toEqual(expect.arrayContaining(['캐시', '카운터']));
    expect(redis.uses?.[0].text).toMatch(/댓글 기능이 캐시와 카운터로 씁니다/);
  });

  it('JPA 엔티티를 표와 칸으로 읽습니다', () => {
    const tables = ex['arch:store:mysql']?.tables ?? [];
    const meetings = tables.find((t) => t.name === 'meetings');
    expect(meetings).toBeTruthy();
    expect(meetings!.fields.find((f) => f.name === 'id')?.note).toBe('구별하는 번호');
    expect(tables.find((t) => t.name === 'comment')?.fields.map((f) => f.name)).toEqual(expect.arrayContaining(['body', 'author']));
  });

  it('CI 단계를 쉬운 말로 바꿉니다', () => {
    const ci = Object.entries(ex).find(([id]) => id.startsWith('arch:ci:'))?.[1];
    expect(ci?.steps?.length).toBeGreaterThan(0);
    expect(ci?.summary).toMatch(/코드를 올릴 때/);
  });
});
