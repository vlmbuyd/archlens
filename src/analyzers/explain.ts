import type { GraphBuilder } from '../builder';
import type { Snapshot } from '../scan';
import { baseName, dirOf, sha1 } from '../shared/fsutil';
import type { DNode, Explain, ExplainFile, ExplainModule, ExplainTable, ExplainUse, FileRole } from '../shared/model';
import { isConfigFile, isTestFile } from './lang';

/**
 * 아키텍처 구성 요소마다 "이게 무엇이고 무슨 일을 하는지"를 코드 대신 쉬운 문장으로 만듭니다.
 * 서버 > 기능(폴더) > 파일 순으로 들어갈수록 자세해지고, 저장소와 외부 서비스는
 * 누가 어떤 방식으로 쓰는지, 어떤 표가 있는지를 모읍니다.
 * 모두 정적 분석이라 틀릴 수 있어서, 문장은 단정 대신 코드에서 보이는 사실만 적습니다.
 */

// ---------- 쉬운 말 사전 ----------

const STORE_WHAT: [RegExp, string][] = [
  [/^(mysql|postgresql|mariadb|sqlite|mssql|cockroachdb|rds|cloudsql|azure-db)$/, '데이터를 표 형태로 오래 보관하는 데이터베이스'],
  [/^h2$/, '개발과 테스트 때 쓰는 가벼운 데이터베이스'],
  [/^(redis|memcached|elasticache)$/, '데이터를 메모리에 두어 아주 빠르게 읽고 쓰는 저장소'],
  [/^(mongodb|dynamodb)$/, '데이터를 문서 묶음 형태로 보관하는 데이터베이스'],
  [/^(kafka|rabbitmq|sqs)$/, '서버끼리 할 일을 메시지로 넘겨주는 대기열'],
  [/^elasticsearch$/, '많은 글에서 빠르게 검색하게 해 주는 저장소'],
  [/^(s3|gcs|minio)$/, '파일과 이미지를 보관하는 저장 공간'],
  [/^browser$/, '사용자 브라우저 안에 남겨 두는 작은 저장 공간'],
  [/^local-files$/, '사용자 컴퓨터에 있는 파일'],
];
const EXT_WHAT: Record<string, string> = {
  stripe: '결제를 처리하는 외부 서비스',
  toss: '결제를 처리하는 외부 서비스',
  sentry: '오류를 모아 알려 주는 외부 서비스',
  posthog: '사용자가 어떻게 쓰는지 모으는 분석 서비스',
  amplitude: '사용자가 어떻게 쓰는지 모으는 분석 서비스',
  mixpanel: '사용자가 어떻게 쓰는지 모으는 분석 서비스',
  'vercel-analytics': '방문 통계를 모으는 분석 서비스',
  firebase: '로그인, 데이터, 알림을 제공하는 Google 서비스',
  supabase: '데이터베이스와 로그인을 함께 제공하는 서비스',
  openai: 'AI 모델을 부르는 외부 서비스',
  anthropic: 'AI 모델을 부르는 외부 서비스',
  aws: 'AWS 클라우드 기능',
  gcp: 'Google Cloud 기능',
  twilio: '문자와 전화를 보내는 서비스',
  slack: '슬랙으로 메시지를 보내는 연결',
  notion: '노션 문서를 읽고 쓰는 연결',
  clerk: '로그인과 회원 관리를 맡는 서비스',
  authjs: '로그인을 맡는 라이브러리와 공급자',
};
const ROLE_NOUN: Record<string, string> = {
  web: '웹 화면',
  desktop: '데스크톱 앱',
  mobile: '모바일 앱',
  server: '서버',
  service: '서비스',
  library: '공유 코드',
  tool: '도구',
  app: '코드 묶음',
};

/** 폴더 이름 → 사람이 읽는 기능 이름 */
const WORDS: Record<string, string> = {
  comment: '댓글', comments: '댓글', meeting: '회의', meetings: '회의', user: '사용자', users: '사용자', member: '회원', members: '회원',
  auth: '로그인과 인증', login: '로그인', signup: '회원가입', account: '계정', accounts: '계정', oauth: '소셜 로그인', session: '세션',
  post: '게시글', posts: '게시글', article: '글', articles: '글', blog: '블로그', order: '주문', orders: '주문', payment: '결제', payments: '결제',
  product: '상품', products: '상품', cart: '장바구니', notification: '알림', notifications: '알림', alarm: '알림', search: '검색',
  chat: '채팅', message: '메시지', messages: '메시지', file: '파일', files: '파일', upload: '파일 올리기', image: '이미지', images: '이미지',
  admin: '관리자', config: '설정', configuration: '설정', settings: '설정', setting: '설정', common: '공통', shared: '공통', global: '공통',
  util: '도구 함수', utils: '도구 함수', helpers: '도구 함수', helper: '도구 함수', lib: '라이브러리', libs: '라이브러리',
  api: 'API 호출', apis: 'API 호출', client: 'API 호출', services: '업무 처리', service: '업무 처리', components: '화면 조각', component: '화면 조각',
  ui: '화면 조각', pages: '화면', page: '화면', views: '화면', screens: '화면', routes: '화면 경로', router: '화면 경로', app: '앱 뼈대',
  hooks: '상태와 훅', store: '상태 저장', stores: '상태 저장', state: '상태', styles: '스타일', style: '스타일', types: '타입', type: '타입',
  models: '데이터 모양', model: '데이터 모양', entity: '데이터 모양', entities: '데이터 모양', domain: '도메인', dto: '주고받는 형식',
  repository: 'DB 접근', repositories: 'DB 접근', controller: '요청 입구', controllers: '요청 입구', middleware: '요청 전처리',
  editor: '편집기', renderer: '그리기', render: '그리기', canvas: '캔버스', document: '문서', documents: '문서', docs: '문서',
  workspace: '작업 공간', workspaces: '작업 공간', team: '팀', teams: '팀', project: '프로젝트', projects: '프로젝트',
  schedule: '일정', schedules: '일정', calendar: '캘린더', dashboard: '대시보드', profile: '프로필', home: '홈', layout: '레이아웃',
  layouts: '레이아웃', i18n: '다국어', locales: '다국어', assets: '이미지와 리소스', constants: '상수', core: '핵심', features: '기능',
  storage: '저장', db: '데이터베이스', database: '데이터베이스', cache: '캐시', jobs: '예약 작업', job: '예약 작업', scheduler: '예약 작업',
  batch: '일괄 작업', event: '이벤트', events: '이벤트', exception: '오류 처리', exceptions: '오류 처리', error: '오류 처리', errors: '오류 처리',
  security: '보안', infra: '인프라', infrastructure: '인프라', support: '지원 코드', report: '보고서', reports: '보고서', summary: '요약',
  ai: 'AI', llm: 'AI', graph: '그래프', node: '노드', nodes: '노드', edge: '연결선', edges: '연결선', map: '지도', note: '노트', notes: '노트',
  minutes: '회의록', record: '기록', records: '기록', transcript: '받아쓰기', voice: '음성', audio: '오디오', video: '영상', share: '공유',
  invite: '초대', invitation: '초대', tag: '태그', tags: '태그', category: '분류', categories: '분류', feed: '피드', like: '좋아요',
  review: '리뷰', reviews: '리뷰', health: '상태 확인', web: '웹', server: '서버', main: '시작', root: '맨 위',
};
const ROLE_TEXT: Record<FileRole, string> = {
  entry: '시작점',
  api: '요청 입구',
  screen: '화면',
  component: '화면 조각',
  state: '상태',
  client: 'API 요청',
  logic: '업무 처리',
  data: 'DB 접근',
  model: '데이터 모양',
  shape: '주고받는 형식',
  config: '설정',
  util: '도구',
  other: '기타',
};
export const FILE_ROLE_TEXT = ROLE_TEXT;

const titleOf = (name: string, server = false) => {
  if (!name) return '기본';
  if (server && /^(routes?|router|routers|endpoints|handlers)$/i.test(name)) return 'API 경로';
  if (server && /^(api|apis)$/i.test(name)) return 'API';
  const key = name.toLowerCase().replace(/[-_]/g, '');
  const hit = WORDS[name.toLowerCase()] ?? WORDS[key] ?? WORDS[name.toLowerCase().replace(/s$/, '')];
  return hit ?? name;
};

/** 받침이 있으면 true. 영어 이름은 읽는 소리로 대강 판단합니다 */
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
/** 은/는, 이/가, 을/를, 과/와, 으로/로 */
export function josa(word: string, pair: '은는' | '이가' | '을를' | '과와' | '으로') {
  const b = hasBatchim(word);
  if (pair === '으로') {
    const low = word.toLowerCase();
    const endsL = /l$/.test(low) || (() => {
      const c = word.charCodeAt(word.length - 1);
      return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 === 8;
    })();
    return `${word}${b && !endsL ? '으로' : '로'}`;
  }
  return `${word}${b ? pair[0] : pair[1]}`;
}
const list = (items: string[], max = 3) => {
  const u = [...new Set(items.filter(Boolean))];
  if (!u.length) return '';
  if (u.length <= max) return u.length === 1 ? u[0] : `${u.slice(0, -1).join(', ')}, ${u[u.length - 1]}`;
  return `${u.slice(0, max).join(', ')} 외 ${u.length - max}개`;
};

/** A와 B, A, B와 C */
const listAnd = (items: string[]) => {
  const u = [...new Set(items.filter(Boolean))];
  if (u.length <= 1) return u[0] ?? '';
  const head = u.slice(0, -1).join(', ');
  return `${josa(head, '과와')} ${u[u.length - 1]}`;
};

// ---------- 저장소 쓰는 방식 찾기 ----------

interface Way {
  key: string;
  text: string;
}
const REDIS_FILE = /RedisTemplate|@Cacheable|@CacheEvict|@CachePut|@EnableCaching|\bioredis\b|from\s+['"](?:redis|@upstash\/redis)['"]|require\(['"]redis['"]\)|\bJedis\b|\bLettuce\b|\bRedisson\b|\bredis\.(?:get|set|incr|hget|hset|publish|subscribe|zadd)\b|import\s+redis\b|aioredis/;
const WAY_DESC: Record<string, string> = {
  캐시: '자주 읽는 결과를 잠깐 보관해 두고, 같은 요청이 오면 데이터베이스까지 가지 않고 바로 돌려줍니다.',
  카운터: '조회수나 개수 같은 숫자를 빠르게 세어 둡니다.',
  순위표: '점수 순서대로 정렬된 목록을 유지합니다.',
  '알림 통로': '서버끼리 바뀐 내용을 바로 알려 줍니다.',
  잠금: '같은 일이 동시에 두 번 일어나지 않게 막습니다.',
  '세션 보관': '로그인한 사용자 정보를 잠깐 보관합니다.',
  '임시 보관': '값을 키 하나에 묶어 잠깐 보관합니다.',
};
export const REDIS_WAY_DESC = WAY_DESC;
function redisWays(text: string): Way[] {
  const w: Way[] = [];
  if (/@Cacheable|@CachePut|@CacheEvict|\bsetex\b|\.expire\(|Duration\.of|\bttl\b|cache/i.test(text)) w.push({ key: 'cache', text: '캐시' });
  if (/\.increment\(|\bincr(by)?\(|\.decrement\(|\bdecr\(/i.test(text)) w.push({ key: 'counter', text: '카운터' });
  if (/opsForZSet|\bzadd\b|\bzrange|\bzincrby\b/i.test(text)) w.push({ key: 'rank', text: '순위표' });
  if (/convertAndSend|\bpublish\(|\bsubscribe\(|opsForStream|\bxadd\b|MessageListener/i.test(text)) w.push({ key: 'pubsub', text: '알림 통로' });
  if (/setIfAbsent|\bsetnx\b|Redisson|\.lock\(|tryLock/i.test(text)) w.push({ key: 'lock', text: '잠금' });
  if (/session/i.test(text)) w.push({ key: 'session', text: '세션 보관' });
  if (!w.length) w.push({ key: 'kv', text: '임시 보관' });
  return w;
}
const REDIS_KEYS = /["'`]([a-z][\w-]*(?::[\w{}$-]*)*:)["'`]?/gi;

function sqlWays(text: string, entities: string[]): Way[] {
  if (/(Jpa|Crud|PagingAndSorting)Repository\s*</.test(text)) return [{ key: 'table', text: `${entities.length ? `${list(entities)} 표` : '표'}를 읽고 씁니다` }];
  const reads = /\.(find\w*|get\w*|exists\w*|count\w*|select|query)\(|findMany|findUnique|findFirst|\bSELECT\b/i.test(text);
  const writes = /\.(save\w*|delete\w*|insert\w*|update\w*|create\w*|upsert)\(|\bINSERT\b|\bUPDATE\b|\bDELETE\b/i.test(text);
  const what = entities.length ? `${list(entities)} 표` : '표';
  const verb = reads && writes ? '읽고 씁니다' : writes ? '씁니다' : reads ? '읽습니다' : '다룹니다';
  return [{ key: 'table', text: `${what}를 ${verb}` }];
}

/** "Redis를 카운터로 씁니다", "MySQL에서 comment 표를 읽고 씁니다" */
export function wayPhrase(target: string, ways: string[]) {
  const sentence = ways.find((w) => /니다$/.test(w));
  if (sentence) return sentence;
  const table = ways.find((w) => /표를|^표를/.test(w));
  if (table) return `${target}에서 ${table}`;
  const http = ways.find((w) => /HTTP 요청$/.test(w));
  if (http) return `${http}을 보냅니다`;
  const feat = ways.find((w) => / 기능 사용$/.test(w));
  if (feat) return `${josa(target, '을를')} 불러 씁니다`;
  const plain = ways.map((w) => w.replace(/\s*\(.*\)$/, ''));
  const keys = ways.map((w) => /\((.*)\)$/.exec(w)?.[1]).filter(Boolean);
  return `${josa(target, '을를')} ${josa(listAnd(plain.slice(0, 3)), '으로')} 씁니다${keys.length ? ` (키 ${keys[0]})` : ''}`;
}

/** 저장소 입장: "backend의 댓글 기능이 카운터로 씁니다 (키 comment-count:)" */
function useText(who: string, ways: string[]) {
  const subj = josa(who, '이가');
  const sentence = ways.find((w) => /니다$/.test(w));
  if (sentence) return `${subj} ${sentence}.`;
  const table = ways.find((w) => /표를/.test(w));
  if (table) return `${subj} ${table}.`;
  const http = ways.find((w) => /HTTP 요청$/.test(w));
  if (http) return `${subj} ${http}을 보냅니다.`;
  if (ways.some((w) => / 기능 사용$/.test(w))) return `${subj} 불러 씁니다.`;
  const plain = ways.map((w) => w.replace(/\s*\(.*\)$/, ''));
  const keys = ways.map((w) => /\((.*)\)$/.exec(w)?.[1]).filter(Boolean);
  return `${subj} ${josa(listAnd(plain.slice(0, 3)), '으로')} 씁니다${keys.length ? ` (키 ${keys[0]})` : ''}.`;
}

// ---------- 표(엔티티) 읽기 ----------

const PLAIN_TYPE: [RegExp, string][] = [
  [/^(Long|long|Integer|int|Int|Short|BigInteger|number|Number|INTEGER|Integer\b|BigInt|bigint|Float|float|Double|double|BigDecimal|Decimal)$/i, '숫자'],
  [/^(String|string|Text|text|VARCHAR|Char|CharField|TextField|UUID|uuid)$/i, '글자'],
  [/^(LocalDateTime|Instant|ZonedDateTime|OffsetDateTime|Date|DateTime|Timestamp|datetime)$/i, '날짜와 시간'],
  [/^(LocalDate|date)$/i, '날짜'],
  [/^(Boolean|boolean|Bool|bool)$/i, '참 또는 거짓'],
  [/^(Json|JSON|Map<.*>|Record<.*>|object|dict)$/i, '묶음 데이터'],
];
const plainType = (t: string) => {
  const s = t.replace(/\?$/, '').trim();
  const list1 = /^(?:List|Set|Collection|Array)<\s*(\w+)\s*>$/.exec(s) ?? /^(\w+)\[\]$/.exec(s);
  if (list1) return `${list1[1]} 목록`;
  for (const [re, w] of PLAIN_TYPE) if (re.test(s)) return w;
  return s;
};
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

function readTables(path: string, text: string): ExplainTable[] {
  const out: ExplainTable[] = [];
  // JPA (Java, Kotlin)
  if (/\.(java|kt)$/.test(path) && /@Entity\b/.test(text)) {
    const cls = /(?:class|record)\s+(\w+)/.exec(text)?.[1] ?? baseName(path).replace(/\.\w+$/, '');
    const table = /@Table\s*\(\s*(?:name\s*=\s*)?"(\w+)"/.exec(text)?.[1] ?? snake(cls);
    const fields: ExplainTable['fields'] = [];
    const lines = text.split('\n');
    let anns: string[] = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith('@')) {
        anns.push(line);
        if (!/;\s*$/.test(line) && !/\)\s*(val|var|private|protected|public)\b/.test(line)) continue;
      }
      const java = /^(?:@\w+(?:\([^)]*\))?\s+)*(?:private|protected|public)?\s*(?:final\s+)?([\w<>, ?.]+?)\s+(\w+)\s*(?:=[^;]*)?;\s*$/.exec(line);
      const kt = /(?:val|var)\s+(\w+)\s*:\s*([\w<>, ?.]+?)\s*(?:=|,|\)|$)/.exec(line);
      let name: string | undefined;
      let type: string | undefined;
      if (java && !/\bstatic\b|\breturn\b|\bclass\b|\bimport\b|\bpackage\b/.test(line)) [type, name] = [java[1], java[2]];
      else if (kt && path.endsWith('.kt')) [name, type] = [kt[1], kt[2]];
      if (name && type) {
        const a = anns.join(' ') + ' ' + line;
        if (!/@Transient\b/.test(a)) {
          const notes: string[] = [];
          if (/@Id\b/.test(a)) notes.push('구별하는 번호');
          const rel = /@(ManyToOne|OneToMany|OneToOne|ManyToMany)\b/.exec(a)?.[1];
          if (rel) notes.push(rel === 'ManyToOne' ? `${plainType(type)} 하나와 연결` : rel === 'OneToMany' ? `여러 ${type.replace(/^\w+<\s*(\w+)\s*>$/, '$1')}와 연결` : '다른 표와 연결');
          if (/nullable\s*=\s*false|@NotNull|@NotBlank/.test(a)) notes.push('꼭 있어야 함');
          if (/unique\s*=\s*true/.test(a)) notes.push('겹치면 안 됨');
          fields.push({ name, type: plainType(type), note: notes.join(', ') || undefined });
        }
      }
      if (!line.startsWith('@')) anns = [];
    }
    out.push({ name: table, entity: cls, file: path, system: '', fields: fields.slice(0, 14) });
  }
  // Prisma
  if (path.endsWith('.prisma')) {
    for (const m of text.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
      const body = m[2];
      const table = /@@map\("(\w+)"\)/.exec(body)?.[1] ?? m[1];
      const fields: ExplainTable['fields'] = [];
      for (const l of body.split('\n')) {
        const f = /^\s*(\w+)\s+([\w[\]?]+)(.*)$/.exec(l);
        if (!f || f[1].startsWith('@@')) continue;
        const notes: string[] = [];
        if (/@id\b/.test(f[3])) notes.push('구별하는 번호');
        if (/@unique\b/.test(f[3])) notes.push('겹치면 안 됨');
        if (/@relation/.test(f[3])) notes.push('다른 표와 연결');
        fields.push({ name: f[1], type: plainType(f[2].replace(/\?$/, '')), note: notes.join(', ') || undefined });
      }
      out.push({ name: table, entity: m[1], file: path, system: '', fields: fields.slice(0, 14) });
    }
  }
  // TypeORM
  if (/\.(ts|js)$/.test(path) && /@Entity\(/.test(text) && /@(Column|PrimaryGeneratedColumn|PrimaryColumn)\(/.test(text)) {
    const cls = /class\s+(\w+)/.exec(text)?.[1] ?? baseName(path);
    const table = /@Entity\(\s*['"](\w+)['"]/.exec(text)?.[1] ?? snake(cls);
    const fields: ExplainTable['fields'] = [];
    for (const m of text.matchAll(/@(Column|PrimaryGeneratedColumn|PrimaryColumn|ManyToOne|OneToMany|CreateDateColumn|UpdateDateColumn)\([^)]*\)\s*(?:@\w+\([^)]*\)\s*)*(\w+)[!?]?\s*:\s*([\w[\]<>]+)/g)) {
      fields.push({ name: m[2], type: plainType(m[3]), note: m[1].startsWith('Primary') ? '구별하는 번호' : /ToOne|ToMany/.test(m[1]) ? '다른 표와 연결' : undefined });
    }
    out.push({ name: table, entity: cls, file: path, system: '', fields: fields.slice(0, 14) });
  }
  // SQLAlchemy, Django
  if (path.endsWith('.py')) {
    for (const m of text.matchAll(/class\s+(\w+)\(([^)]*(?:Base|models\.Model|DeclarativeBase|SQLModel)[^)]*)\):([\s\S]*?)(?=\nclass\s|\n\S|$)/g)) {
      const body = m[3];
      const table = /__tablename__\s*=\s*['"](\w+)['"]/.exec(body)?.[1] ?? snake(m[1]);
      const fields: ExplainTable['fields'] = [];
      for (const f of body.matchAll(/^\s+(\w+)\s*(?::\s*Mapped\[([\w|\s.]+)\])?\s*=\s*(?:Column|mapped_column|models\.(\w+)|Field)\(([^\n]*)/gm)) {
        const t = f[3] ?? f[2] ?? /^(\w+)/.exec(f[4])?.[1] ?? '';
        fields.push({ name: f[1], type: plainType(t.replace(/Field$/, '').trim()), note: /primary_key\s*=\s*True/.test(f[4]) ? '구별하는 번호' : /ForeignKey/.test(f[4] + t) ? '다른 표와 연결' : undefined });
      }
      if (fields.length) out.push({ name: table, entity: m[1], file: path, system: '', fields: fields.slice(0, 14) });
    }
  }
  return out;
}

// ---------- 파일 역할 ----------

function fileRole(path: string, text: string, ctx: { routes: number; calls: number; jsx: boolean }): FileRole {
  const name = baseName(path);
  const stem = name.replace(/\.[^.]+$/, '');
  if (/\.(java|kt)$/.test(path)) {
    if (/@SpringBootApplication\b|fun\s+main\s*\(|static\s+void\s+main\s*\(/.test(text)) return 'entry';
    if (/@(RestController|Controller|ControllerAdvice)\b/.test(text) || ctx.routes) return /ControllerAdvice/.test(text) ? 'config' : 'api';
    if (/@Repository\b|interface\s+\w+\s*(?:<[^>]*>)?\s*(?:extends|:)\s*[\w<>, ]*(Jpa|Crud|PagingAndSorting|Mongo|Reactive\w*|R2dbc)Repository/.test(text)) return 'data';
    if (/@(Entity|Document|Embeddable|MappedSuperclass)\b/.test(text)) return 'model';
    if (/@(Configuration|ConfigurationProperties|EnableWebSecurity)\b/.test(text)) return 'config';
    if (/@(Service|Component|Scheduled|EventListener|KafkaListener)\b/.test(text)) return 'logic';
    if (/(Dto|Request|Response|Command|Query|Event)$/.test(stem) || /\brecord\s+\w+\s*\(|data\s+class/.test(text)) return 'shape';
    if (/Exception$|Error$/.test(stem)) return 'other';
    if (/\benum\s+/.test(text)) return 'shape';
    return 'logic';
  }
  if (path.endsWith('.py')) {
    if (stem === 'main' || stem === 'app' || stem === 'manage' || stem === 'wsgi' || stem === 'asgi') return 'entry';
    if (ctx.routes || /(views|routers?|routes|endpoints)$/.test(stem)) return 'api';
    if (/models?$/.test(stem)) return 'model';
    if (/schemas?$/.test(stem)) return 'shape';
    if (/(settings|config)$/.test(stem)) return 'config';
    if (/(repository|crud|dao)$/.test(stem)) return 'data';
    if (/(utils?|helpers?)$/.test(stem)) return 'util';
    return 'logic';
  }
  // JS, TS, Vue, Svelte
  const p = `/${path}`;
  if (/\.d\.ts$/.test(path) || /\/(types?|interfaces|@types)\//.test(p) || /^types?$/.test(stem)) return 'shape';
  if (ctx.routes) return 'api';
  if (/^(main|index|app|server|App)\.(tsx?|jsx?|mjs)$/.test(name) && !/\/(components|hooks|utils|lib|api)\//.test(p) && path.split('/').length <= 4) return 'entry';
  if (/\/(pages|views|screens|routes)\//.test(p) || /\/app\/(.*\/)?(page|layout)\.(tsx|jsx)$/.test(p) || /(Page|Screen|View)\.(tsx|jsx|vue|svelte)$/.test(name)) return 'screen';
  if (/^use[A-Z]/.test(stem) || /\/(hooks|composables)\//.test(p)) return 'state';
  if (/\/(stores?|state|atoms|slices|context|contexts|providers?)\//.test(p) || /(Store|Slice|Context|Provider|Atom)s?$/.test(stem) || (/\bdefineStore\(|createSlice\(|\batom\(|createContext\(/.test(text) || (/from\s+['"]zustand['"]/.test(text) && /\bcreate\(/.test(text)))) return 'state';
  if (ctx.calls) return 'client';
  if (/\/(api|apis|services?|clients?|remote|queries)\//.test(p)) return 'client';
  if (/\/(models?|entities|schema|schemas|db)\//.test(p)) return 'model';
  if (/\.(vue|svelte)$/.test(path) || ctx.jsx || /\/(components?|ui|widgets)\//.test(p)) return 'component';
  if (/\/(utils?|helpers?|lib|libs|shared|common)\//.test(p) || /(utils?|helpers?)$/i.test(stem)) return 'util';
  if (/(config|constants?|env|settings)$/i.test(stem) || /\/(config|constants)\//.test(p)) return 'config';
  return 'logic';
}

// ---------- 본문 ----------

interface SysInfo {
  node: DNode;
  root: string;
  role: string;
  tech: string[];
}

export function analyzeExplain(snap: Snapshot, b: GraphBuilder): { explain: Record<string, Explain>; overview?: { summary: string; points: string[] } } {
  const nodes = b.nodes;
  const edges = [...b.edges.values()];
  const arch = [...nodes.values()].filter((n) => n.layer === 'arch');
  if (!arch.length) return { explain: {} };
  const systems: SysInfo[] = arch
    .filter((n) => n.kind === 'system' && typeof n.meta?.root === 'string')
    .map((n) => ({ node: n, root: String(n.meta!.root), role: String(n.meta?.role ?? 'app'), tech: (n.meta?.tech as string[]) ?? [] }));
  const byRoot = [...systems].sort((a, c) => c.root.length - a.root.length);
  const sysOfPath = (p?: string) => (p === undefined ? undefined : byRoot.find((s) => s.root === '' || p === s.root || p.startsWith(`${s.root}/`)));
  const archById = new Map(arch.map((n) => [n.id, n]));
  const name = (id: string) => archById.get(id)?.label ?? id;
  const archOut = (id: string) => edges.filter((e) => e.layer === 'arch' && e.source === id);
  const archIn = (id: string) => edges.filter((e) => e.layer === 'arch' && e.target === id);
  const storeIds = arch.filter((n) => n.kind === 'store').map((n) => n.id);
  const keyOf = (id: string) => id.replace(/^arch:(store|ext|cloud|deploy):/, '').replace(/^host:/, '');

  // 파일 단위 사실 모으기
  const imports = new Map<string, string[]>();
  const importedBy = new Map<string, string[]>();
  const pkgImports = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind !== 'import') continue;
    if (e.target.startsWith('file:')) {
      imports.set(e.source, [...(imports.get(e.source) ?? []), e.target]);
      importedBy.set(e.target, [...(importedBy.get(e.target) ?? []), e.source]);
    } else if (e.target.startsWith('pkg:')) {
      pkgImports.set(e.source, [...(pkgImports.get(e.source) ?? []), e.target.slice(4)]);
    }
  }
  const handled = new Map<string, string[]>(); // 파일 → 받는 API
  const called = new Map<string, string[]>(); // 파일 → 부르는 API
  const externalCalls = new Map<string, string[]>(); // 파일 → 호스트
  const callersOfEndpoint = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind === 'handles') {
      const ep = nodes.get(e.source);
      if (ep) handled.set(e.target, [...(handled.get(e.target) ?? []), ep.label]);
    }
    if (e.kind === 'calls') {
      const t = nodes.get(e.target);
      if (!t) continue;
      if (t.kind === 'external') externalCalls.set(e.source, [...(externalCalls.get(e.source) ?? []), t.label]);
      else {
        called.set(e.source, [...(called.get(e.source) ?? []), t.label]);
        callersOfEndpoint.set(e.target, [...(callersOfEndpoint.get(e.target) ?? []), e.source]);
      }
    }
  }
  const endpointHandlers = new Map<string, string[]>();
  for (const e of edges) if (e.kind === 'handles') endpointHandlers.set(e.source, [...(endpointHandlers.get(e.source) ?? []), e.target]);

  // 구성 요소별 SQL 저장소
  const SQL = /^arch:store:(mysql|postgresql|mariadb|sqlite|mssql|cockroachdb|rds|cloudsql|azure-db|h2)$/;
  const sqlStoreOf = (sysId: string) => {
    const t = archOut(sysId).map((e) => e.target).filter((x) => SQL.test(x));
    return t.find((x) => !x.endsWith(':h2')) ?? t[0];
  };
  const linked = (sysId: string, re: RegExp) => archOut(sysId).map((e) => e.target).find((x) => re.test(x));

  // 파일 설명
  const filesOf = new Map<string, DNode[]>();
  for (const n of nodes.values()) {
    if (n.kind !== 'file' || !n.path || n.tags?.includes('test')) continue;
    const s = sysOfPath(n.path);
    if (!s) continue;
    filesOf.set(s.node.id, [...(filesOf.get(s.node.id) ?? []), n]);
  }

  const explain: Record<string, Explain> = {};
  const allTables: ExplainTable[] = [];
  const storeUses = new Map<string, ExplainUse[]>();
  const extUses = new Map<string, ExplainUse[]>();
  const addUse = (map: Map<string, ExplainUse[]>, target: string, u: ExplainUse) => {
    const arr = map.get(target) ?? [];
    const prev = arr.find((x) => x.system === u.system && x.module === u.module);
    if (prev) {
      prev.files = [...new Set([...prev.files, ...u.files])];
      prev.ways = [...new Set([...prev.ways, ...u.ways])];
    } else arr.push(u);
    map.set(target, arr);
  };

  for (const sys of systems) {
    const files = (filesOf.get(sys.node.id) ?? []).filter((f) => !isConfigFile(f.path!) || /\.(java|kt|py)$/.test(f.path!));
    const prefixLen = sys.root ? sys.root.length + 1 : 0;
    const rel = (p: string) => p.slice(prefixLen);
    const strip = (p: string) => rel(p).replace(/^(src\/main\/(java|kotlin)\/|src\/|app\/src\/|lib\/)/, '');
    // 공통 앞 폴더 (com/example/app 같은 패키지 경로)
    const dirs = files.map((f) => dirOf(strip(f.path!)).split('/').filter(Boolean));
    let common: string[] = dirs[0] ?? [];
    for (const d of dirs) {
      let i = 0;
      while (i < common.length && i < d.length && common[i] === d[i]) i++;
      common = common.slice(0, i);
    }
    let depth = common.length;
    const groupKey = (f: DNode, dpt: number) => {
      const segs = dirOf(strip(f.path!)).split('/').filter(Boolean);
      let k = segs[dpt] ?? '';
      // features/comments 처럼 묶음 폴더면 한 단계 더
      if (/^(features|modules|domains|domain|apps|packages)$/.test(k) && segs[dpt + 1]) k = `${k}/${segs[dpt + 1]}`;
      return k;
    };
    let keys = new Set(files.map((f) => groupKey(f, depth)));
    if (keys.size === 1 && files.some((f) => dirOf(strip(f.path!)).split('/').filter(Boolean).length > depth + 1)) {
      depth++;
      keys = new Set(files.map((f) => groupKey(f, depth)));
    }

    const sysFiles = new Set(files.map((f) => f.id));
    const sysTables: ExplainTable[] = [];
    const efiles = new Map<string, ExplainFile>();
    const sqlStore = sqlStoreOf(sys.node.id);
    const redis = linked(sys.node.id, /^arch:store:(redis|elasticache|memcached)$/);

    for (const f of files) {
      const text = snap.read(f.path!);
      const tables = readTables(f.path!, text);
      for (const t of tables) {
        t.system = sys.node.id;
        sysTables.push(t);
      }
      const role = fileRole(f.path!, text, { routes: handled.get(f.id)?.length ?? 0, calls: called.get(f.id)?.length ?? 0, jsx: /\.(tsx|jsx)$/.test(f.path!) && /<[A-Z][\w.]*[\s/>]|return\s*\(\s*</.test(text) });
      efiles.set(f.id, { id: f.id, path: f.path!, name: f.label, role, text: '', imports: (imports.get(f.id) ?? []).filter((x) => sysFiles.has(x)), uses: [], apis: [...new Set([...(handled.get(f.id) ?? []), ...(called.get(f.id) ?? [])])], hash: f.hash, line: undefined });
    }

    // 저장소, 외부 서비스를 직접 쓰는 파일
    const entityNames = new Map<string, string>(); // 엔티티 클래스 → 표 이름
    for (const t of sysTables) entityNames.set(t.entity, t.name);
    const fileWays = new Map<string, Map<string, string[]>>(); // 파일 → 대상 → 방식
    const putWay = (fid: string, target: string, ways: string[]) => {
      const m = fileWays.get(fid) ?? new Map<string, string[]>();
      m.set(target, [...new Set([...(m.get(target) ?? []), ...ways])]);
      fileWays.set(fid, m);
    };
    for (const ef of efiles.values()) {
      const text = snap.read(ef.path);
      if (redis && REDIS_FILE.test(text) && ef.role !== 'config') {
        const keys = [...text.matchAll(REDIS_KEYS)].map((m) => m[1]).filter((k) => k.length < 40).slice(0, 3);
        putWay(ef.id, redis, redisWays(text).map((w) => w.text + (keys.length && w.key !== 'cache' ? ` (${keys.join(', ')})` : '')));
      }
      if (sqlStore) {
        // JPA 리포지토리, Prisma, 직접 쓴 SQL
        const repoOf = /(?:Jpa|Crud|PagingAndSorting)Repository\s*<\s*(\w+)/.exec(text)?.[1];
        const prisma = [...text.matchAll(/\bprisma\.(\w+)\.(\w+)\(/g)].map((m) => m[1]);
        const raw = [...text.matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+[`"]?(\w+)/g)].map((m) => m[1]).filter((x) => !/^(the|a|this|select|set|where)$/i.test(x));
        const typeorm = [...text.matchAll(/getRepository\(\s*(\w+)\s*\)|@InjectRepository\(\s*(\w+)\s*\)/g)].map((m) => m[1] ?? m[2]);
        const ents = [...(repoOf ? [entityNames.get(repoOf) ?? snake(repoOf)] : []), ...prisma.map((p) => entityNames.get(p[0].toUpperCase() + p.slice(1)) ?? p), ...typeorm.map((t) => entityNames.get(t) ?? snake(t))];
        if (ef.role === 'data' || ents.length || (raw.length && /\.(query|execute|raw)\(|jdbcTemplate|createQuery|@Query/.test(text))) {
          putWay(ef.id, sqlStore, sqlWays(text, [...new Set([...ents, ...(ents.length ? [] : raw)])].slice(0, 4)).map((w) => w.text));
        }
      }
      // 외부 패키지로 쓰는 서비스
      for (const e of archOut(sys.node.id)) {
        const target = archById.get(e.target);
        if (!target || target.kind === 'store' || target.kind === 'system') continue;
        const key = keyOf(target.id);
        const pk = pkgImports.get(ef.id) ?? [];
        const host = externalCalls.get(ef.id) ?? [];
        if (target.id.startsWith('arch:ext:host:') ? host.includes(key) : pk.some((p) => p === key || p.startsWith(`@${key}`) || p.includes(key)) || (/\.(java|kt|py)$/.test(ef.path) && new RegExp(`\\b(com\\.${key}|${key})\\b`, 'i').test(text) && /import/.test(text))) {
          putWay(ef.id, target.id, [target.id.startsWith('arch:ext:host:') ? `${key}에 HTTP 요청` : `${target.label} 기능 사용`]);
        }
      }
      // 브라우저 저장소
      const browser = linked(sys.node.id, /^arch:store:browser$/);
      if (browser && /\b(localStorage|sessionStorage)\.(get|set)Item\b|\bindexedDB\.open\b/.test(text)) putWay(ef.id, browser, ['작업 내용과 설정을 브라우저에 남겨 둡니다']);
      const local = linked(sys.node.id, /^arch:store:local-files$/);
      if (local && /@tauri-apps\/plugin-(fs|store|sql)|readTextFile|writeTextFile|\bfs\.(read|write)/.test(text)) putWay(ef.id, local, ['사용자 컴퓨터의 파일을 열고 저장합니다']);
    }

    // 다른 구성 요소의 API 부르기
    const sysCalls = new Map<string, string[]>(); // 파일 → 부르는 구성 요소
    for (const ef of efiles.values()) {
      for (const e of edges) {
        if (e.kind !== 'calls' || e.source !== ef.id) continue;
        for (const h of endpointHandlers.get(e.target) ?? []) {
          const t = sysOfPath(nodes.get(h)?.path);
          if (t && t !== sys) sysCalls.set(ef.id, [...new Set([...(sysCalls.get(ef.id) ?? []), t.node.id])]);
        }
      }
    }

    // 파일 문장
    const short = (fid: string) => nodes.get(fid)?.label.replace(/\.[^.]+$/, '') ?? fid;
    for (const ef of efiles.values()) {
      const ways = fileWays.get(ef.id) ?? new Map();
      ef.uses = [...ways.keys(), ...(sysCalls.get(ef.id) ?? [])];
      const recv = handled.get(ef.id) ?? [];
      const calls = called.get(ef.id) ?? [];
      const to = ef.imports.filter((x) => ['logic', 'data', 'client', 'state'].includes(efiles.get(x)?.role ?? '')).map(short);
      const usedCount = (importedBy.get(ef.id) ?? []).filter((x) => sysFiles.has(x)).length;
      const storeSentence = [...ways.entries()].map(([t, w]) => wayPhrase(name(t), w));
      const s: string[] = [];
      switch (ef.role) {
        case 'entry':
          s.push(sys.role === 'server' ? '서버를 켜는 시작점입니다.' : '앱을 켜는 시작점입니다.');
          break;
        case 'api':
          s.push(recv.length ? `바깥에서 오는 요청 ${recv.length}개(${list(recv, 2)})를 받는 입구입니다.` : '바깥에서 오는 요청을 받는 입구입니다.');
          if (to.length) s.push(`실제 처리는 ${list(to, 2)}에 넘깁니다.`);
          break;
        case 'logic':
          s.push(`${titleOf(baseName(dirOf(ef.path))) !== baseName(dirOf(ef.path)) ? `${titleOf(baseName(dirOf(ef.path)))} ` : ''}업무 규칙을 처리합니다.`);
          if (to.length) s.push(`${josa(list(to, 2), '을를')} 불러 씁니다.`);
          break;
        case 'data':
          s.push('데이터베이스에 데이터를 넣고 꺼내는 창구입니다.');
          break;
        case 'model': {
          const t = sysTables.find((x) => x.file === ef.path);
          s.push(t ? `${t.name} 표 한 줄이 어떤 값으로 이루어지는지 정합니다${t.fields.length ? ` (${list(t.fields.map((f) => f.name), 4)})` : ''}.` : '다루는 데이터의 모양을 정합니다.');
          break;
        }
        case 'shape':
          s.push('주고받는 데이터의 형식을 정합니다.');
          break;
        case 'screen':
          s.push('사용자가 보는 화면 하나입니다.');
          if (calls.length) s.push(`서버에 ${list(calls, 2)} 요청을 보내 내용을 가져옵니다.`);
          break;
        case 'component':
          s.push(usedCount > 1 ? `여러 화면에서 쓰는 화면 조각입니다 (${usedCount}곳).` : '화면 조각입니다.');
          if (calls.length) s.push(`서버에 ${list(calls, 2)} 요청을 보냅니다.`);
          break;
        case 'state':
          s.push('화면들이 함께 쓰는 상태와 동작을 모아 둡니다.');
          if (calls.length) s.push(`서버에 ${list(calls, 2)} 요청을 보냅니다.`);
          break;
        case 'client':
          s.push(calls.length ? `서버에 API 요청 ${calls.length}개를 보냅니다 (${list(calls, 2)}).` : '서버나 외부와 통신하는 코드를 모아 둡니다.');
          break;
        case 'config':
          s.push(/redis/i.test(snap.read(ef.path)) ? 'Redis 연결과 캐시를 설정합니다.' : /security|auth/i.test(ef.path) ? '보안과 로그인 규칙을 설정합니다.' : '동작 방식을 설정합니다.');
          break;
        case 'util':
          s.push(usedCount > 1 ? `여러 곳(${usedCount}곳)에서 쓰는 도구 함수를 모아 둡니다.` : '도구 함수를 모아 둡니다.');
          break;
        default:
          s.push(/Exception|Error/.test(ef.name) ? '오류가 났을 때의 처리를 정합니다.' : '보조 코드입니다.');
      }
      if (storeSentence.length) s.push(`${storeSentence.join(', ')}.`);
      const callSys = sysCalls.get(ef.id);
      if (callSys?.length && ef.role !== 'client') s.push(`${list(callSys.map(name))} 서버의 API를 부릅니다.`);
      ef.text = s.join(' ').replace(/\s+/g, ' ').replace(' .', '.');
    }

    // 기능(폴더) 묶기
    const modules = new Map<string, ExplainModule>();
    for (const f of files) {
      const k = groupKey(f, depth);
      const segs = dirOf(strip(f.path!)).split('/').filter(Boolean);
      const dirPrefix = rel(f.path!).slice(0, rel(f.path!).length - strip(f.path!).length);
      const dir = [sys.root, dirPrefix.replace(/\/$/, ''), ...segs.slice(0, depth), ...(k ? k.split('/') : [])].filter(Boolean).join('/');
      const id = `${sys.node.id}#${k || '.'}`;
      const leaf = k.split('/').pop() ?? '';
      const m = modules.get(id) ?? { id, name: leaf || '(맨 위)', title: leaf ? titleOf(leaf, sys.role === 'server' || sys.role === 'service') : sys.role === 'server' ? '시작과 설정' : '맨 위 파일', dir, text: '', files: [], apis: [], uses: [], usedBy: [], hash: '' };
      m.files.push(efiles.get(f.id)!);
      modules.set(id, m);
    }
    const ROLE_COUNT_ORDER: FileRole[] = ['screen', 'component', 'state', 'client', 'api', 'logic', 'data', 'model', 'util', 'shape', 'config', 'entry', 'other'];
    if (modules.size === 1) {
      const only = [...modules.values()][0];
      only.title = sys.node.label;
      only.name = sys.node.label;
    }
    const moduleOfFile = new Map<string, ExplainModule>();
    for (const m of modules.values()) for (const f of m.files) moduleOfFile.set(f.id, m);
    for (const m of modules.values()) {
      const order: FileRole[] = ['entry', 'api', 'screen', 'state', 'component', 'client', 'logic', 'data', 'model', 'shape', 'config', 'util', 'other'];
      m.files.sort((a, c) => order.indexOf(a.role) - order.indexOf(c.role) || a.name.localeCompare(c.name));
      m.apis = [...new Set(m.files.flatMap((f) => handled.get(f.id) ?? []))];
      const calls = [...new Set(m.files.flatMap((f) => called.get(f.id) ?? []))];
      m.uses = [...new Set(m.files.flatMap((f) => f.uses))];
      // 다른 구성 요소에서 이 기능의 API를 부르는 곳
      const users = new Set<string>();
      for (const f of m.files)
        for (const e of edges)
          if (e.kind === 'handles' && e.target === f.id)
            for (const c of callersOfEndpoint.get(e.source) ?? []) {
              const s2 = sysOfPath(nodes.get(c)?.path);
              if (s2 && s2 !== sys) users.add(s2.node.id);
            }
      m.usedBy = [...users];
      m.hash = sha1(m.files.map((f) => `${f.path}:${f.hash}`).sort().join('\n'));
      const roles = new Set(m.files.map((f) => f.role));
      const tables = sysTables.filter((t) => m.files.some((f) => f.path === t.file));
      const s: string[] = [];
      const what = m.title !== m.name ? m.title : m.name;
      if (modules.size === 1) {
        const counts = ROLE_COUNT_ORDER.map((r) => [r, m.files.filter((f) => f.role === r).length] as const).filter(([, c]) => c > 0);
        s.push(`파일 ${m.files.length}개가 한 폴더에 모여 있습니다: ${counts.map(([r, c]) => `${ROLE_TEXT[r]} ${c}개`).join(', ')}.`);
        m.text = s.join(' ');
        continue;
      }
      if (m.apis.length && m.name === '(맨 위)') s.push(`${sys.role === 'server' ? '서버' : '앱'}를 켜는 곳이고, API ${m.apis.length}개도 직접 받습니다.`.replace('앱를', '앱을'));
      else if (m.apis.length) s.push(`${what} 기능의 API ${m.apis.length}개를 받습니다${m.usedBy.length ? ` (${list(m.usedBy.map(name))}에서 부름)` : ''}.`);
      else if (roles.has('screen')) s.push(`${/화면/.test(what) ? '' : `${what} `}화면 ${m.files.filter((f) => f.role === 'screen').length}개를 담고 있습니다.`);
      else if (roles.has('client') && m.files.filter((f) => f.role === 'client').length * 2 >= m.files.length) {
        const targets = m.uses.filter((u) => u.startsWith('arch:app:')).map(name);
        s.push(`${targets.length ? `${list(targets)} 서버에 ` : '서버에 '}보내는 API 요청 ${calls.length}개를 모아 둔 곳입니다.`);
      }
      else if (roles.has('component') && m.files.every((f) => ['component', 'shape', 'util', 'state'].includes(f.role))) s.push(`화면 조각 ${m.files.filter((f) => f.role === 'component').length}개를 모아 둔 곳입니다.`);
      else if (roles.has('entry') && sys.role === 'library') s.push(`이 공유 코드의 본체입니다. 파일 ${m.files.length}개가 다른 곳에 기능을 내보냅니다.`);
      else if (roles.has('entry')) s.push(`${sys.role === 'server' ? '서버' : '앱'}를 켜고 전체 설정을 잡는 곳입니다.`.replace('서버를', '서버를').replace('앱를', '앱을'));
      else s.push(`${what}${/[가-힣]$/.test(what) ? '' : ''} 관련 코드 ${m.files.length}개를 모아 둔 곳입니다.`);
      const flow: string[] = [];
      if (roles.has('api')) flow.push('요청을 받아');
      if (roles.has('logic')) flow.push('규칙에 맞게 처리하고');
      const stores = m.uses.filter((u) => u.startsWith('arch:store:'));
      if (stores.length) flow.push(`${list(stores.map(name))}에 저장합니다`);
      if (flow.length > 1) s.push(`${flow.join(' ')}${stores.length ? '' : ''}.`.replace(/하고\.$/, '합니다.').replace(/받아\.$/, '받습니다.'));
      if (tables.length) s.push(`${list(tables.map((t) => t.name))} 표를 정의합니다.`);
      if (calls.length && !m.apis.length && !roles.has('client')) s.push(`서버 API ${calls.length}개를 부릅니다.`);
      const exts = m.uses.filter((u) => !u.startsWith('arch:store:') && !u.startsWith('arch:app:'));
      if (exts.length) s.push(`${list(exts.map(name))}${exts.length > 1 ? '를' : josa(name(exts[0]), '을를').slice(name(exts[0]).length)} 씁니다.`);
      m.text = s.join(' ');
    }

    // 저장소와 외부 서비스 입장에서 본 쓰임새
    for (const ef of efiles.values()) {
      const ways = fileWays.get(ef.id);
      if (!ways) continue;
      const m = moduleOfFile.get(ef.id);
      for (const [t, w] of ways) {
        // 리포지토리를 부르는 서비스 파일도 같은 쓰임새로 붙입니다
        const via = (importedBy.get(ef.id) ?? []).filter((x) => sysFiles.has(x) && efiles.get(x)?.role !== 'data');
        const files2 = [ef.id, ...via];
        const u: ExplainUse = { system: sys.node.id, module: m?.id, moduleTitle: m?.title, files: files2, ways: w, text: '' };
        addUse(t.startsWith('arch:store:') ? storeUses : extUses, t, u);
      }
    }
    for (const t of sysTables) if (sqlStore) allTables.push({ ...t, system: sys.node.id, file: t.file });
    else allTables.push(t);

    // 구성 요소 설명
    const mods = [...modules.values()].sort((a, c) => c.apis.length - a.apis.length || c.files.length - a.files.length);
    const techText = sys.tech.filter((t) => t !== 'Docker' && t !== 'Java' && t !== 'TypeScript' && t !== 'JavaScript' && t !== 'Kotlin').slice(0, 2);
    const noun = ROLE_NOUN[sys.role] ?? '코드 묶음';
    const out = archOut(sys.node.id);
    const inn = archIn(sys.node.id);
    const apiCount = new Set(mods.flatMap((m) => m.apis)).size;
    const callTargets = out.filter((e) => e.kind === 'calls').map((e) => name(e.target));
    const storesUsed = out.filter((e) => e.target.startsWith('arch:store:')).map((e) => e.target);
    const extsUsed = out.filter((e) => /^arch:(ext|cloud):/.test(e.target)).map((e) => name(e.target));
    const users = inn.filter((e) => archById.get(e.source)?.kind === 'system').map((e) => name(e.source));
    const featureMods = mods.filter((m) => m.name !== '(맨 위)' && !/^(config|common|shared|util|utils|global|support|exception|types?|styles?|assets)$/i.test(m.name));
    const s: string[] = [];
    s.push(`${techText.length ? `${list(techText)}로 만든 ` : ''}${noun}입니다.`.replace(/(\S+)로 만든/, (_m, w) => `${josa(w, '으로')} 만든`));
    if (sys.role === 'server' || sys.role === 'service') {
      if (apiCount) s.push(`API ${apiCount}개를 받아 ${list(featureMods.map((m) => m.title), 3)} 기능을 처리합니다.`);
      const storeText = storesUsed.map((st) => {
        const ways = (storeUses.get(st) ?? []).filter((u) => u.system === sys.node.id).flatMap((u) => u.ways);
        const kinds = [...new Set(ways.map((w) => w.replace(/\s*\(.*\)$/, '')).filter((w) => w in WAY_DESC))];
        return kinds.length ? `${josa(name(st), '을를')} ${josa(listAnd(kinds), '으로')} 씁니다` : `데이터는 ${name(st)}에 저장합니다`;
      });
      if (storeText.length) s.push(`${storeText.map((t, i) => (i < storeText.length - 1 ? t.replace(/저장합니다$/, '저장하고').replace(/씁니다$/, '쓰고') : t)).join(', ')}.`);
    } else if (['web', 'desktop', 'mobile'].includes(sys.role)) {
      const screens = [...efiles.values()].filter((f) => f.role === 'screen').length;
      if (screens) s.push(`화면 ${screens}개로 이루어져 있습니다.`);
      if (callTargets.length) s.push(`${list(callTargets)}의 API를 불러 데이터를 가져옵니다.`);
      const browser = storesUsed.filter((x) => /browser|local-files/.test(x)).map(name);
      if (browser.length) s.push(`데이터는 ${list(browser)}에 남겨 둡니다.`);
      const screenOf = out.filter((e) => e.label?.includes('화면')).map((e) => name(e.target));
      if (screenOf.length) s.push(`화면은 ${josa(list(screenOf), '을를')} 그대로 띄워서 씁니다.`);
    } else if (sys.role === 'library') {
      if (users.length) s.push(`${josa(list(users), '이가')} 가져다 씁니다.`);
    }
    if (extsUsed.length) s.push(`바깥 서비스로는 ${josa(list(extsUsed), '을를')} 씁니다.`);
    const points: string[] = [];
    if (users.length && sys.role !== 'library') points.push(`${josa(list(users), '이가')} 이 ${noun}${sys.role === 'server' ? '의 API를 부릅니다' : '를 씁니다'}.`.replace('웹 화면를', '웹 화면을').replace('앱를', '앱을'));
    const hubs = [...efiles.values()]
      .map((f) => ({ f, n: (importedBy.get(f.id) ?? []).filter((x) => sysFiles.has(x)).length }))
      .filter((x) => x.n >= 3)
      .sort((a, c) => c.n - a.n)
      .slice(0, 2);
    if (hubs.length) points.push(`가장 많이 쓰이는 파일은 ${list(hubs.map((h) => `${h.f.name}(${h.n}곳)`))}입니다. 여기를 바꾸면 영향이 넓습니다.`);
    const deployers = inn.filter((e) => e.kind === 'runs').map((e) => name(e.source));
    if (deployers.length) points.push(`GitHub Actions의 '${list(deployers)}' 작업이 이 ${noun}${hasBatchim(noun) ? '을' : '를'} 빌드합니다.`);
    if (sysTables.length) points.push(`표 ${sysTables.length}개(${list(sysTables.map((t) => t.name), 4)})를 정의합니다.`);
    explain[sys.node.id] = { summary: s.join(' '), points, modules: mods };
  }

  // 저장소
  for (const id of storeIds) {
    const n = archById.get(id)!;
    const key = keyOf(id);
    const what = STORE_WHAT.find(([re]) => re.test(key))?.[1];
    const uses = storeUses.get(id) ?? [];
    for (const u of uses) {
      const who = `${name(u.system)}${u.moduleTitle && u.moduleTitle !== name(u.system) && !/^(맨 위 파일|시작과 설정)$/.test(u.moduleTitle) ? `의 ${u.moduleTitle} 기능` : ''}`;
      u.text = useText(who, u.ways);
    }
    const users = archIn(id).filter((e) => archById.get(e.source)?.kind === 'system').map((e) => e.source);
    const tables = allTables.filter((t) => SQL.test(id) && users.includes(t.system) && sqlStoreOf(t.system) === id);
    const ways = [...new Set(uses.flatMap((u) => u.ways.map((w) => w.replace(/\s*\(.*\)$/, ''))))];
    const s: string[] = [];
    s.push(`${josa(n.label, '은는')} ${what ?? '데이터를 보관하는 곳'}입니다.`);
    if (tables.length) s.push(`이 시스템은 여기에 ${list(tables.map((t) => t.name), 4)} 표를 두고 있습니다.`);
    else if (ways.length && ways.every((w) => /니다$/.test(w))) {
      /* 쓰는 곳 문장에서 설명합니다 */
    }
    else if (ways.length) s.push(`이 시스템에서는 ${josa(listAnd(ways.filter((w) => !/표/.test(w))) || '데이터 보관', '으로')}쓰입니다.`.replace(/(으로|로)쓰입니다/, '$1 쓰입니다'));
    if (users.length) s.push(`${josa(list(users.map(name)), '이가')} 씁니다.`);
    const points = uses.map((u) => u.text);
    if (!uses.length && users.length) points.push('설정과 의존성에서 연결은 찾았지만, 코드에서 직접 쓰는 곳은 찾지 못했습니다.');
    explain[id] = { summary: s.join(' '), points: points.slice(0, 6), what, uses, tables, ways: ways.filter((w) => WAY_DESC[w]).map((w) => ({ name: w, text: WAY_DESC[w] })) };
    if (!n.hash) n.hash = sha1([...uses.flatMap((u) => u.files.map((f) => `${f}:${nodes.get(f)?.hash}`)), ...tables.map((t) => `${t.name}:${t.fields.map((f) => f.name).join()}`)].sort().join('\n'));
  }

  // 외부 서비스, 배포, 클라우드
  for (const n of arch.filter((x) => x.kind === 'external')) {
    const id = n.id;
    const role = String(n.meta?.role ?? 'external');
    const key = keyOf(id);
    const users = archIn(id).map((e) => e.source);
    const uses = extUses.get(id) ?? [];
    for (const u of uses) {
      const who = `${name(u.system)}${u.moduleTitle && u.moduleTitle !== name(u.system) && !/^(맨 위 파일|시작과 설정)$/.test(u.moduleTitle) ? `의 ${u.moduleTitle} 기능` : ''}`;
      u.text = useText(who, u.ways);
    }
    let what = EXT_WHAT[key];
    const s: string[] = [];
    if (role === 'deploy') {
      what = '코드가 올라가 실제로 돌아가는 곳';
      s.push(`${josa(n.label, '은는')} 빌드한 결과물이 올라가는 배포 대상입니다.`);
      if (users.length) s.push(`${list(users.map(name))} 워크플로가 이곳으로 배포합니다.`);
    } else if (role === 'cloud') {
      what = '서버와 데이터베이스를 빌려 쓰는 클라우드';
      s.push(`${josa(n.label, '은는')} 서버와 데이터베이스 같은 자원을 빌려 쓰는 클라우드입니다. 이 저장소는 Terraform 코드로 자원을 만듭니다${n.detail ? ` (${n.detail})` : ''}.`);
    } else if (id.startsWith('arch:ext:host:')) {
      what = '이 저장소 밖에 있는 서버';
      s.push(`${josa(n.label, '은는')} 이 저장소 밖에 있는 서버 주소입니다.`);
      if (users.length) s.push(`${josa(list(users.map(name)), '이가')} HTTP로 요청을 보냅니다.`);
    } else {
      s.push(`${josa(n.label, '은는')} ${what ?? '바깥에서 빌려 쓰는 서비스'}입니다.`);
      if (users.length) s.push(`${josa(list(users.map(name)), '이가')} 씁니다.`);
    }
    explain[id] = { summary: s.join(' '), points: uses.map((u) => u.text).slice(0, 6), what, uses };
    if (!n.hash && uses.length) n.hash = sha1(uses.flatMap((u) => u.files.map((f) => `${f}:${nodes.get(f)?.hash}`)).sort().join('\n'));
  }

  // CI
  for (const n of arch.filter((x) => x.kind === 'workflow')) {
    const wf = [...nodes.values()].find((x) => x.kind === 'workflow' && x.layer === 'infra' && x.path === n.path);
    const jobs = wf ? [...nodes.values()].filter((j) => j.kind === 'job' && j.parent === wf.id) : [];
    const triggers = ((n.meta?.triggers as string[]) ?? []).map((t) => ({ push: '코드를 올릴 때(push)', pull_request: 'PR을 열거나 고칠 때', workflow_dispatch: '손으로 실행할 때', schedule: '정해진 시간마다', release: '릴리스를 만들 때' })[t] ?? t);
    const builds = archOut(n.id).filter((e) => e.kind === 'runs').map((e) => name(e.target));
    const deploys = archOut(n.id).filter((e) => e.kind === 'deploys').map((e) => name(e.target));
    const steps = jobs.map((j) => {
      const st = ((j.meta?.steps as string[]) ?? []).filter((x) => !/^actions\/(checkout|cache)/.test(x));
      const plain0 = st.map((x) => x.replace(/^pnpm\/action-setup.*/, 'pnpm 준비').replace(/rust-toolchain.*/, 'Rust 준비').replace(/^actions\/deploy-pages.*/, 'Pages에 배포').replace(/^actions\/upload-(pages-)?artifact.*/, '결과물 올리기').replace(/^tauri-apps\/tauri-action.*/, '데스크톱 앱 빌드').replace(/^.*\b(install|ci)\b.*$/, (m) => (/(npm|pnpm|yarn|pip|bundle)\b/.test(m) ? '패키지 설치' : m)));
      const plain = plain0.map((x) => (/^[./\w-]*(gradlew|npm|pnpm|yarn|mvn|pytest|go|cargo)\b/.test(x) ? (/test/.test(x) ? '테스트 실행' : /lint|check/.test(x) ? '코드 검사' : /build|bootJar|package/.test(x) ? '빌드' : /deploy/.test(x) ? '배포' : x) : x).replace(/^actions\/setup-(\w+).*/, '$1 준비').replace(/^docker\/build-push-action.*/, '이미지 빌드와 올리기').replace(/^docker\/login-action.*/, '이미지 저장소 로그인').replace(/^appleboy\/ssh-action.*/, '서버에 접속해 명령 실행').replace(/@.*$/, ''));
      return { title: j.label, text: plain.length ? list(plain, 4) : '단계 정보 없음' };
    });
    const s: string[] = [];
    const auto = triggers.filter((t) => !/손으로/.test(t));
    const manual = triggers.length > auto.length;
    s.push(auto.length ? `${list(auto)} 자동으로 도는 GitHub Actions 작업입니다${manual ? '. 손으로 실행할 수도 있습니다' : ''}.` : manual ? '필요할 때 손으로 실행하는 GitHub Actions 작업입니다.' : 'GitHub Actions 작업입니다.');
    if (builds.length) s.push(`${josa(list(builds), '을를')} 빌드${deploys.length ? `하고 ${list(deploys)}에 배포합니다.` : '합니다.'}`);
    else if (deploys.length) s.push(`${list(deploys)}에 배포합니다.`);
    if (jobs.length > 1) s.push(`${jobs.map((j) => j.label).join(', ')} 순서로 ${jobs.length}개 단계가 있습니다.`);
    explain[n.id] = { summary: s.join(' '), points: [], what: '코드를 올릴 때 자동으로 검사하고 배포하는 작업', steps };
  }

  // 저장소 전체
  const count = (roles: string[]) => systems.filter((s) => roles.includes(s.role));
  const parts: string[] = [];
  const web = count(['web', 'desktop', 'mobile']);
  const server = count(['server', 'service']);
  const lib = count(['library']);
  if (web.length) parts.push(`화면 ${web.length}개(${list(web.map((x) => x.node.label))})`);
  if (server.length) parts.push(`서버 ${server.length}개(${list(server.map((x) => x.node.label))})`);
  if (lib.length) parts.push(`공유 코드 ${lib.length}개`);
  const stores = arch.filter((n) => n.kind === 'store');
  if (stores.length) parts.push(`데이터 저장소 ${stores.length}개(${list(stores.map((x) => x.label))})`);
  const exts = arch.filter((n) => n.kind === 'external' && n.meta?.role === 'external');
  if (exts.length) parts.push(`외부 서비스 ${exts.length}개`);
  const flows: string[] = [];
  for (const e of edges.filter((x) => x.layer === 'arch' && x.kind === 'calls')) flows.push(`${josa(name(e.source), '이가')} ${name(e.target)}의 API를 부릅니다`);
  for (const sys of systems) {
    const libs = archOut(sys.node.id).filter((e) => e.kind === 'uses' && archById.get(e.target)?.kind === 'system').map((e) => name(e.target));
    if (libs.length) flows.push(`${josa(sys.node.label, '이가')} ${josa(list(libs), '을를')} 가져다 씁니다`);
  }
  for (const sys of server) {
    const st = archOut(sys.node.id).filter((e) => e.target.startsWith('arch:store:')).map((e) => name(e.target));
    if (st.length) flows.push(`${josa(sys.node.label, '은는')} ${list(st)}에 데이터를 둡니다`);
  }
  const summary = parts.length ? `이 저장소는 ${list(parts, 5)}로 이루어져 있습니다.` : '';
  return { explain, overview: summary ? { summary, points: flows.slice(0, 4).map((f) => `${f}.`) } : undefined };
}

export const EXPLAIN_FILE_ROLE = ROLE_TEXT;
export { isTestFile };
