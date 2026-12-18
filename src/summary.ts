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
  const head = `# ${model.name} 설계도\n\n파일 ${s.files}개, import ${s.imports}개, API ${s.endpoints}개 (프론트 호출 ${s.apiCalls}개, 백엔드에서 못 찾은 호출 ${s.unmatchedCalls}개), 인프라 요소 ${s.infra}개\n` + archOverview(model);
  const d = model.diff;
  if (!d) return `${head}\n변경 비교는 하지 않았습니다.\n`;
  const sm = d.summary;
  const total = sm.nodes.added + sm.nodes.removed + sm.nodes.changed + sm.edges.added + sm.edges.removed;
  let out = `${head}\n## ${d.base.label} 대비 ${d.head.label}\n\n`;
  if (!total) return `${out}바뀐 설계가 없습니다.\n`;
  const a = sm.arch;
  if (a) out += `- 아키텍처: 구성 요소 추가 ${a.added.length}, 삭제 ${a.removed.length}, 안쪽이 바뀜 ${a.changed.length}, 연결 생김 ${a.links.added.length}, 끊김 ${a.links.removed.length}\n`;
  out += `- 파일: 추가 ${sm.files.added.length}, 삭제 ${sm.files.removed.length}, 변경 ${sm.files.changed.length}\n`;
  out += `- API: 새로 생김 ${sm.endpoints.added.length}, 사라짐 ${sm.endpoints.removed.length}, 처리 코드 바뀜 ${sm.endpoints.changed.length}\n`;
  out += `- 프론트에서 API 호출 연결: 생김 ${sm.links.added.length}, 끊김 ${sm.links.removed.length}\n`;
  out += `- import 관계: 생김 ${sm.imports.added.length}, 끊김 ${sm.imports.removed.length}\n`;
  out += `- 인프라: 추가 ${sm.infra.added.length}, 삭제 ${sm.infra.removed.length}, 변경 ${sm.infra.changed.length}\n`;
  if (a) {
    out += list('새 아키텍처 구성 요소', a.added, '+');
    out += list('사라진 아키텍처 구성 요소', a.removed, '-');
    out += list('안쪽 코드가 바뀐 구성 요소', a.changed, '~');
    out += list('새 아키텍처 연결', a.links.added, '+');
    out += list('끊긴 아키텍처 연결', a.links.removed, '-');
  }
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

const ROLE_ORDER = ['web', 'desktop', 'mobile', 'server', 'service', 'app', 'tool', 'library', 'store', 'external', 'ci', 'deploy', 'cloud'];
const ROLE_NAME: Record<string, string> = { web: '웹 앱', desktop: '데스크톱 앱', mobile: '모바일 앱', server: '서버', service: '서비스', app: '코드', tool: '도구', library: '공유 코드', store: '데이터', external: '외부 서비스', ci: 'CI', deploy: '배포 대상', cloud: '클라우드' };

/** 아키텍처 구성 요소와 연결을 짧게 적습니다 */
function archOverview(model: Model) {
  const arch = model.nodes.filter((n) => n.layer === 'arch' && n.diff !== 'removed');
  if (!arch.length) return '';
  const byId = new Map(arch.map((n) => [n.id, n]));
  const groups = new Map<string, string[]>();
  for (const n of arch) {
    const role = String(n.meta?.role ?? 'app');
    const tech = ((n.meta?.tech as string[]) ?? []).slice(0, 3).join(', ');
    groups.set(role, [...(groups.get(role) ?? []), tech ? `${n.label} (${tech})` : n.label]);
  }
  let out = '\n## 아키텍처\n\n';
  for (const role of ROLE_ORDER) if (groups.has(role)) out += `- ${ROLE_NAME[role]}: ${groups.get(role)!.join(', ')}\n`;
  const links = model.edges.filter((e) => e.layer === 'arch' && e.diff !== 'removed' && byId.has(e.source) && byId.has(e.target));
  if (links.length) {
    out += '\n연결\n';
    for (const e of links.slice(0, 30)) out += `- ${byId.get(e.source)!.label} → ${byId.get(e.target)!.label}${e.label ? ` (${e.label})` : ''}\n`;
  }
  return out;
}
