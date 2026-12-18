import type { DNode, Model } from '../../src/shared/model';

/** 받침에 맞는 조사를 붙입니다 (영어 이름은 대략 읽는 소리로 판단) */
function hasBatchim(word: string) {
  const w = word.trim().replace(/[\s)\]'"`]+$/, '');
  const c = w.charCodeAt(w.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 !== 0;
  const low = w.toLowerCase();
  if (/[0-9]$/.test(low)) return '0136780'.includes(low.slice(-1));
  if (/(ck|ng|[lmnpk])$/.test(low)) return true;
  if (/[^u]b$/.test(low)) return true;
  if (/(sql|ql)$/.test(low)) return true;
  return false;
}
export const josa = (word: string, pair: '은는' | '이가' | '을를' | '과와') => `${word}${hasBatchim(word) ? pair[0] : pair[1]}`;

const listAnd = (items: string[], max = 3) => {
  const u = [...new Set(items)];
  const head = u.slice(0, max);
  return u.length > max ? `${head.join(', ')} 외 ${u.length - max}개` : head.join(', ');
};

export interface ChangeLine {
  text: string;
  tone: 'added' | 'removed' | 'changed' | 'warn';
  /** 누르면 갈 곳 */
  drill?: string[];
  select?: string;
}

/** 비교 기준 대비 바뀐 점을 몇 문장으로 줄입니다 */
export function changeLines(model: Model): ChangeLine[] {
  if (!model.diff) return [];
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const label = (id: string) => byId.get(id)?.label ?? id;
  const out: ChangeLine[] = [];
  const arch = model.nodes.filter((n) => n.layer === 'arch');

  const added = arch.filter((n) => n.diff === 'added');
  if (added.length) out.push({ text: `새 구성 요소 ${josa(listAnd(added.map((n) => n.label)), '이가')} 생겼습니다.`, tone: 'added', select: added[0].id });
  const removed = arch.filter((n) => n.diff === 'removed');
  if (removed.length) out.push({ text: `${josa(listAnd(removed.map((n) => n.label)), '이가')} 사라졌습니다.`, tone: 'removed', select: removed[0].id });

  const moved = new Set([...added, ...removed].map((n) => n.id));
  for (const e of model.edges.filter((x) => x.layer === 'arch' && (x.diff === 'added' || x.diff === 'removed') && !(moved.has(x.target) && !moved.has(x.source) && x.diff === (byId.get(x.target)?.diff))).slice(0, 4)) {
    const s = label(e.source);
    const t = label(e.target);
    const what = e.kind === 'calls' ? `${t}의 API를 부릅니다` : e.target.startsWith('arch:store:') ? `${josa(t, '을를')} 씁니다` : `${josa(t, '을를')} 씁니다`;
    out.push(
      e.diff === 'added'
        ? { text: `${josa(s, '이가')} 이제 ${what}.`, tone: 'added', select: e.source }
        : { text: `${josa(s, '이가')} 더 이상 ${e.kind === 'calls' ? `${t}의 API를 부르지 않습니다` : `${josa(t, '을를')} 쓰지 않습니다`}.`, tone: 'removed', select: e.source },
    );
  }

  // 바뀐 파일은 기능 단위로 묶어 말합니다
  const fileToModule = new Map<string, { sys: string; id: string; title: string }>();
  for (const [sys, ex] of Object.entries(model.explain ?? {})) for (const m of ex.modules ?? []) for (const f of m.files) fileToModule.set(f.id, { sys, id: m.id, title: m.title });
  const groups = new Map<string, { sys: string; id?: string; title: string; files: DNode[] }>();
  for (const n of model.nodes) {
    if (n.kind !== 'file' || !n.diff || n.diff === 'unchanged') continue;
    const m = fileToModule.get(n.id);
    const key = m?.id ?? (n.parent ?? 'etc');
    const g = groups.get(key) ?? { sys: m?.sys ?? '', id: m?.id, title: m?.title ?? '', files: [] };
    g.files.push(n);
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.files.length - a.files.length);
  for (const g of sorted.slice(0, 4)) {
    const sysLabel = g.sys ? label(g.sys) : '';
    const where = g.id ? (g.title && g.title !== sysLabel ? `${sysLabel}의 ${g.title} 기능` : sysLabel) : '기타 파일';
    const a = g.files.filter((f) => f.diff === 'added').length;
    const r = g.files.filter((f) => f.diff === 'removed').length;
    const extra = [a ? `${a}개 추가` : '', r ? `${r}개 삭제` : ''].filter(Boolean).join(', ');
    out.push({
      text: g.files.length === 1 ? `${where}에서 ${g.files[0].path?.split('/').pop()} 파일이 ${g.files[0].diff === 'added' ? '새로 생겼습니다' : g.files[0].diff === 'removed' ? '지워졌습니다' : '바뀌었습니다'}.` : `${where}에서 파일 ${g.files.length}개가 바뀌었습니다${extra ? ` (${extra})` : ''}.`,
      tone: a === g.files.length ? 'added' : r === g.files.length ? 'removed' : 'changed',
      drill: g.id ? [g.sys, g.id] : undefined,
      select: g.id ? undefined : g.files[0].id,
    });
  }
  if (sorted.length > 4) out.push({ text: `그 밖에 ${sorted.length - 4}곳에서 파일이 바뀌었습니다.`, tone: 'changed' });

  const apis = model.nodes.filter((n) => n.kind === 'endpoint' && !n.tags?.includes('unmatched'));
  const newApi = apis.filter((n) => n.diff === 'added');
  if (newApi.length) out.push({ text: `새 API ${newApi.length}개가 생겼습니다: ${listAnd(newApi.map((n) => n.label), 2)}.`, tone: 'added', select: newApi[0].id });
  const goneApi = apis.filter((n) => n.diff === 'removed');
  if (goneApi.length) out.push({ text: `API ${goneApi.length}개가 사라졌습니다: ${listAnd(goneApi.map((n) => n.label), 2)}.`, tone: 'removed', select: goneApi[0].id });
  const lost = model.nodes.filter((n) => n.tags?.includes('unmatched') && n.diff === 'added');
  if (lost.length) out.push({ text: `새로 부르는 ${josa(listAnd(lost.map((n) => n.label), 2), '을를')} 서버 코드에서 찾지 못했습니다. 아직 만들지 않았거나 주소가 다를 수 있습니다.`, tone: 'warn', select: lost[0].id });
  if (model.nodes.some((n) => n.layer === 'infra' && n.kind !== 'group' && n.diff && n.diff !== 'unchanged')) out.push({ text: '빌드와 배포 설정이 바뀌었습니다.', tone: 'changed' });
  return out;
}
