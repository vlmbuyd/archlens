/**
 * 설계 모델. CLI가 만들고 뷰어가 그립니다.
 * 노드 ID는 버전 사이에서 바뀌지 않아야 diff가 같은 노드를 알아봅니다.
 */
export type Layer = 'arch' | 'code' | 'api' | 'infra';

export type NodeKind =
  | 'dir' // 코드 폴더
  | 'file' // 코드 파일
  | 'package' // 외부 패키지 (npm, maven 등)
  | 'group' // API 묶음, 인프라 파일 같은 묶음
  | 'endpoint' // 백엔드 라우트 또는 프론트가 부르는 API 주소
  | 'external' // 바깥 서비스 (다른 호스트, 배포 대상)
  | 'image' // Dockerfile
  | 'container' // compose 서비스
  | 'workflow' // GitHub Actions 워크플로
  | 'job' // 워크플로 안의 잡
  | 'resource' // Terraform 리소스, 모듈
  | 'system' // 아키텍처의 앱, 서버, 공유 코드 단위
  | 'store'; // 아키텍처의 데이터 저장소

export type EdgeKind =
  | 'import' // 코드가 코드를 가져다 씀
  | 'calls' // 프론트 코드가 API를 부름
  | 'handles' // API를 백엔드 코드가 처리함
  | 'depends_on' // 서비스 사이 의존
  | 'builds' // 이미지가 코드 폴더를 빌드함
  | 'uses' // 서비스가 이미지를 씀
  | 'needs' // 잡 순서
  | 'runs' // 잡이 코드 폴더에서 돎
  | 'deploys' // 잡이 어딘가로 배포함
  | 'references'; // 설정이 다른 것을 가리킴

export type DiffStatus = 'added' | 'removed' | 'changed' | 'unchanged';

export interface DNode {
  id: string;
  kind: NodeKind;
  layer: Layer;
  label: string;
  parent?: string;
  /** 저장소 기준 경로 */
  path?: string;
  /** 줄 번호 (1부터) */
  line?: number;
  /** 한 줄 설명. 카드 아래에 작게 보입니다 */
  detail?: string;
  /** 내용이 같으면 같은 값. 변경 판단에 씁니다 */
  hash?: string;
  tags?: string[];
  meta?: Record<string, unknown>;
  diff?: DiffStatus;
}

export interface DEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  layer: Layer;
  label?: string;
  meta?: Record<string, unknown>;
  diff?: DiffStatus;
}

export interface DiffInfo {
  base: { ref: string; sha: string; label: string };
  head: { ref: string; sha?: string; label: string };
  summary: DiffSummary;
}

export interface DiffSummary {
  nodes: Record<Exclude<DiffStatus, 'unchanged'>, number>;
  edges: Record<'added' | 'removed', number>;
  files: { added: string[]; removed: string[]; changed: string[] };
  endpoints: { added: string[]; removed: string[]; changed: string[] };
  links: { added: string[]; removed: string[] };
  unmatchedCalls: { added: string[] };
  infra: { added: string[]; removed: string[]; changed: string[] };
  arch: { added: string[]; removed: string[]; changed: string[]; links: { added: string[]; removed: string[] } };
  imports: { added: string[]; removed: string[] };
}

export interface Model {
  version: 1;
  name: string;
  root: string;
  generatedAt: string;
  nodes: DNode[];
  edges: DEdge[];
  warnings: string[];
  stats: Record<string, number>;
  diff?: DiffInfo;
  /** 아키텍처 구성 요소마다 코드에서 뽑은 자연어 설명. 키는 아키텍처 노드 ID */
  explain?: Record<string, Explain>;
  /** 저장소 전체를 한두 문장으로 */
  overview?: { summary: string; points: string[] };
  /** Claude가 .archlens/notes.json 에 적어 둔 설명. 키는 노드 ID */
  notes?: Record<string, Note>;
}

/** 파일이 맡은 일. 상세 화면에서 입구, 처리, 저장 단계로 나눌 때 씁니다 */
export type FileRole =
  | 'entry'
  | 'api'
  | 'screen'
  | 'component'
  | 'state'
  | 'client'
  | 'logic'
  | 'data'
  | 'model'
  | 'shape'
  | 'config'
  | 'util'
  | 'other';

export interface ExplainFile {
  id: string;
  path: string;
  name: string;
  role: FileRole;
  /** 이 파일이 하는 일을 한 문장으로 */
  text: string;
  line?: number;
  /** 이 파일이 가져다 쓰는 같은 구성 요소 안 파일 ID */
  imports: string[];
  /** 이 파일이 직접 쓰는 저장소, 외부 서비스 (아키텍처 노드 ID) */
  uses: string[];
  apis: string[];
  hash?: string;
}

export interface ExplainModule {
  /** explain 안에서 쓰는 ID: <구성 요소 ID>#<폴더> */
  id: string;
  /** 폴더 이름 */
  name: string;
  /** 사람이 읽는 이름 (댓글, 회의 등) */
  title: string;
  dir: string;
  text: string;
  files: ExplainFile[];
  apis: string[];
  /** 이 기능이 쓰는 저장소, 외부 서비스, 다른 구성 요소 (아키텍처 노드 ID) */
  uses: string[];
  /** 이 기능을 부르는 다른 구성 요소 */
  usedBy: string[];
  hash: string;
}

export interface ExplainUse {
  /** 쓰는 구성 요소 */
  system: string;
  module?: string;
  moduleTitle?: string;
  files: string[];
  /** 어떤 방식으로 쓰는지 (캐시, 카운터, 표 읽고 쓰기 등) */
  ways: string[];
  text: string;
}

export interface ExplainTable {
  name: string;
  entity: string;
  file: string;
  system: string;
  fields: { name: string; type: string; note?: string }[];
}

export interface Explain {
  /** 이 구성 요소가 무엇인지 한두 문장 */
  summary: string;
  /** 알아 두면 좋은 점 몇 줄 */
  points: string[];
  /** 이 종류가 무엇인지 쉬운 말 (Redis: 메모리에 두는 빠른 저장소) */
  what?: string;
  modules?: ExplainModule[];
  uses?: ExplainUse[];
  tables?: ExplainTable[];
  /** 저장소를 쓰는 방식과 그 뜻 (캐시: 자주 읽는 결과를 잠깐 보관...) */
  ways?: { name: string; text: string }[];
  steps?: { title: string; text: string }[];
}

export interface Note {
  summary: string;
  points?: string[];
  /** 설명을 쓸 때 노드의 hash. 지금 hash와 다르면 오래된 설명입니다 */
  hash?: string;
  updatedAt?: string;
}

export const edgeId = (kind: EdgeKind, source: string, target: string) => `${kind}:${source}->${target}`;
