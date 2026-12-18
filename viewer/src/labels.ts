import type { VisNode } from './graph';
import type { DiffStatus, EdgeKind, Layer, NodeKind } from '../../src/shared/model';

export const KIND_LABEL: Record<NodeKind, string> = {
  dir: '폴더',
  file: '파일',
  package: '외부 패키지',
  group: '묶음',
  endpoint: 'API',
  external: '바깥 서비스',
  image: 'Docker 이미지',
  container: '컨테이너',
  workflow: '워크플로',
  job: '잡',
  resource: '리소스',
  system: '구성 요소',
  store: '데이터 저장소',
};

export const EDGE_LABEL: Record<EdgeKind, [string, string]> = {
  // [이 노드가 ~ 함, 이 노드를 ~ 함]
  import: ['가져다 씀', '가져다 쓰는 곳'],
  calls: ['부르는 API', '부르는 곳'],
  handles: ['처리하는 코드', '처리하는 API'],
  depends_on: ['먼저 떠야 하는 서비스', '기다리는 서비스'],
  builds: ['빌드하는 대상', '빌드하는 곳'],
  uses: ['쓰는 이미지', '쓰는 서비스'],
  needs: ['다음 잡', '앞선 잡'],
  runs: ['실행 위치', '여기서 도는 잡'],
  deploys: ['배포하는 곳', '배포하는 잡'],
  references: ['가리키는 것', '가리키는 곳'],
};

export const LAYER_LABEL: Record<Layer, string> = { arch: '아키텍처', code: '코드', api: 'API', infra: '인프라' };

export const ROLE_LABEL: Record<string, string> = {
  web: '웹 앱',
  desktop: '데스크톱 앱',
  mobile: '모바일 앱',
  server: '서버',
  service: '서비스',
  app: '앱',
  tool: '도구',
  library: '공유 코드',
  store: '데이터',
  external: '외부 서비스',
  ci: 'CI',
  deploy: '배포 대상',
  cloud: '클라우드',
};

export const DIFF_LABEL: Record<DiffStatus, string> = { added: '추가', removed: '삭제', changed: '변경', unchanged: '' };

export function fileBadge(path?: string) {
  const ext = path?.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = { ts: 'TS', tsx: 'TSX', js: 'JS', jsx: 'JSX', mjs: 'JS', cjs: 'JS', mts: 'TS', vue: 'VUE', svelte: 'SV', astro: 'AS', java: 'JV', kt: 'KT', kts: 'KT', py: 'PY' };
  return map[ext] ?? ext.toUpperCase().slice(0, 3);
}

export function badgeOf(v: VisNode) {
  const n = v.node;
  if (n.kind === 'file') return { text: fileBadge(n.path), cls: `lang-${fileBadge(n.path).toLowerCase()}` };
  if (n.kind === 'endpoint') {
    const m = String(n.meta?.method ?? '?');
    return { text: m === 'ANY' ? '*' : m, cls: `method-${m.toLowerCase()}` };
  }
  const short: Record<string, string> = { package: 'PKG', external: 'EXT', image: 'IMG', container: 'SVC', job: 'JOB', resource: 'TF', workflow: 'CI' };
  return { text: short[n.kind] ?? '', cls: `kind-${n.kind}` };
}

export const leafLabel = (v: VisNode) => (v.node.kind === 'endpoint' ? v.label.replace(/^\S+\s/, '') : v.label);

