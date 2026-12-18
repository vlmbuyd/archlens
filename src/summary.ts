import type { Model } from './shared/model';

const list = (title: string, items: string[], sign = '-', limit = 12) => {
  if (!items.length) return '';
  const shown = items.slice(0, limit).map((s) => `${sign} ${s}`);
  if (items.length > limit) shown.push(`  외 ${items.length - limit}개`);
  return `\n### ${title}\n${shown.join('\n')}\n`;
};

/** 사람과 에이전트가 읽는 변경 요약 (마크다운) */
export function summaryMarkdown(model: Model): string {
  const s = model.stats;
  const head = `# ${model.name} 설계도\n\n파일 ${s.files}개, import ${s.imports}개, API ${s.endpoints}개 (프론트 호출 ${s.apiCalls}개, 백엔드에서 못 찾은 호출 ${s.unmatchedCalls}개), 인프라 요소 ${s.infra}개\n`;
  const d = model.diff;
  if (!d) return `${head}\n변경 비교는 하지 않았습니다.\n`;
  const sm = d.summary;
  const total = sm.nodes.added + sm.nodes.removed + sm.nodes.changed + sm.edges.added + sm.edges.removed;
  let out = `${head}\n## ${d.base.label} 대비 ${d.head.label}\n\n`;
  if (!total) return `${out}바뀐 설계가 없습니다.\n`;
  out += `- 파일: 추가 ${sm.files.added.length}, 삭제 ${sm.files.removed.length}, 변경 ${sm.files.changed.length}\n`;
  out += `- API: 새로 생김 ${sm.endpoints.added.length}, 사라짐 ${sm.endpoints.removed.length}, 처리 코드 바뀜 ${sm.endpoints.changed.length}\n`;
  out += `- 프론트에서 API 호출 연결: 생김 ${sm.links.added.length}, 끊김 ${sm.links.removed.length}\n`;
  out += `- import 관계: 생김 ${sm.imports.added.length}, 끊김 ${sm.imports.removed.length}\n`;
  out += `- 인프라: 추가 ${sm.infra.added.length}, 삭제 ${sm.infra.removed.length}, 변경 ${sm.infra.changed.length}\n`;
  out += list('새로 생긴 API', sm.endpoints.added, '+');
  out += list('사라진 API', sm.endpoints.removed, '-');
  out += list('처리 코드가 바뀐 API', sm.endpoints.changed, '~');
  out += list('백엔드에서 찾지 못한 새 호출', sm.unmatchedCalls.added, '!');
  out += list('새로 생긴 API 호출 연결', sm.links.added, '+');
  out += list('끊긴 API 호출 연결', sm.links.removed, '-');
  out += list('추가된 파일', sm.files.added, '+');
  out += list('삭제된 파일', sm.files.removed, '-');
  out += list('바뀐 파일', sm.files.changed, '~');
  out += list('새 import 관계', sm.imports.added, '+');
  out += list('끊긴 import 관계', sm.imports.removed, '-');
  out += list('추가된 인프라', sm.infra.added, '+');
  out += list('삭제된 인프라', sm.infra.removed, '-');
  out += list('바뀐 인프라', sm.infra.changed, '~');
  if (model.warnings.length) out += list('참고', model.warnings, '-');
  return out;
}
