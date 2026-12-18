import type { DNode, FileRole } from '../../src/shared/model';
import { BRAND_SVG, TECH_BRAND, type Brand } from './brandIcons';

/**
 * 구성 요소 아이콘. 기술 로고가 있으면 로고를, 없으면 종류별 그림을 씁니다.
 * 로고 색은 브랜드 색을 쓰되, 어두운 화면에서 안 보이는 검은 로고는 글자색으로 바꿉니다.
 */

const STORE_BRAND: Record<string, string> = {
  mysql: 'MySQL',
  mariadb: 'MariaDB',
  postgresql: 'PostgreSQL',
  sqlite: 'SQLite',
  mongodb: 'MongoDB',
  redis: 'Redis',
  elasticache: 'Redis',
  kafka: 'Kafka',
  rabbitmq: 'RabbitMQ',
  elasticsearch: 'Elasticsearch',
  minio: 'MinIO',
  h2: 'H2',
  cloudsql: 'Cloud SQL',
  gcs: 'Cloud Storage',
};
const EXT_BRAND: Record<string, string> = {
  stripe: 'Stripe',
  sentry: 'Sentry',
  posthog: 'PostHog',
  firebase: 'Firebase',
  supabase: 'Supabase',
  anthropic: 'Claude API',
  notion: 'Notion',
  clerk: 'Clerk',
  authjs: 'Auth.js',
  mixpanel: 'Mixpanel',
  gcp: 'Google Cloud',
  google: 'Google Cloud',
  cloudflare: 'Cloudflare',
  vercel: 'Vercel',
  'vercel-analytics': 'Vercel',
  github: 'GitHub',
};
/** 구성 요소를 대표하는 기술: 프레임워크를 먼저 고릅니다 */
const PRIORITY = ['Tauri', 'Electron', 'Expo', 'Next.js', 'Nuxt', 'SvelteKit', 'Astro', 'Remix', 'Spring Boot', 'NestJS', 'Express', 'Fastify', 'Hono', 'Koa', 'FastAPI', 'Django', 'Flask', 'React', 'Vue', 'Svelte', 'Angular', 'Solid', 'Preact', 'Go', 'Rust', 'Kotlin', 'Java', 'Python', 'TypeScript', 'JavaScript'];

export function brandOf(n: DNode): Brand | undefined {
  const role = String(n.meta?.role ?? '');
  const pick = (name?: string) => (name && TECH_BRAND[name] ? BRAND_SVG[TECH_BRAND[name]] : undefined);
  if (n.kind === 'system') {
    const tech = (n.meta?.tech as string[]) ?? [];
    // 웹 앱은 데스크톱 껍데기(Tauri, Electron)보다 화면 기술 로고가 더 잘 맞습니다
    const order = role === 'desktop' ? PRIORITY : PRIORITY.filter((p) => p !== 'Tauri' && p !== 'Electron');
    const t = order.find((p) => tech.includes(p)) ?? tech.find((x) => TECH_BRAND[x]);
    return pick(t) ?? pick(n.label);
  }
  if (n.kind === 'store') {
    const key = n.id.replace(/^arch:store:/, '');
    return pick(STORE_BRAND[key]) ?? pick(n.label);
  }
  if (n.kind === 'workflow' || role === 'ci') return BRAND_SVG.githubactions;
  const key = n.id.replace(/^arch:(ext|cloud|deploy):/, '').replace(/^host:/, '');
  if (role === 'deploy' && /github pages/i.test(n.label)) return BRAND_SVG.githubpages;
  if (role === 'deploy' && /registry|docker/i.test(n.label)) return BRAND_SVG.docker;
  if (/github\.com$/.test(key)) return BRAND_SVG.github;
  return pick(EXT_BRAND[key]) ?? pick(n.label);
}

function lum(hex: string) {
  const v = parseInt(hex, 16);
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** 화면에서 잘 보이는 로고 색 */
export function brandColor(b: Brand) {
  const l = lum(b.hex);
  if (l < 0.03) return 'var(--text)';
  // 어두운 화면에서는 진한 로고를 조금 밝게 섞습니다
  if (l < 0.25) return `color-mix(in srgb, #${b.hex} var(--brand-mix), #ffffff)`;
  // 밝은 화면에서는 연한 로고(React 하늘색 등)를 조금 진하게 섞습니다
  if (l > 0.45) return `color-mix(in srgb, #${b.hex} var(--brand-light-mix), #000000)`;
  return `#${b.hex}`;
}

export type Glyph = keyof typeof GLYPHS;
const GLYPHS = {
  web: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9h18" /><circle cx="6.5" cy="6.5" r=".6" fill="currentColor" /><circle cx="9" cy="6.5" r=".6" fill="currentColor" /></>,
  desktop: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
  mobile: <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></>,
  server: <><rect x="4" y="3.5" width="16" height="7" rx="1.8" /><rect x="4" y="13.5" width="16" height="7" rx="1.8" /><path d="M8 7h.01M8 17h.01M12 7h5M12 17h5" /></>,
  service: <><path d="M12 3 20 7.5v9L12 21 4 16.5v-9Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></>,
  library: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  tool: <path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.5-.5-.5-2.5Z" />,
  db: <><ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" /><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" /></>,
  cache: <><ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" /><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13" /><path d="m13 9-3 4.5h4L11 18" /></>,
  queue: <><rect x="3" y="7" width="4" height="10" rx="1" /><rect x="10" y="7" width="4" height="10" rx="1" /><rect x="17" y="7" width="4" height="10" rx="1" /></>,
  folder: <path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />,
  browserdb: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9h18" /><ellipse cx="12" cy="13" rx="4" ry="1.4" /><path d="M8 13v3c0 .8 1.8 1.4 4 1.4s4-.6 4-1.4v-3" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17" /></>,
  rocket: <><path d="M12 15c-1.5-1-2.5-2-3.5-3.5C10 6 13.5 3.5 19.5 4.5 20.5 10.5 18 14 12.5 15.5Z" /><circle cx="15" cy="9" r="1.5" /><path d="M8.5 11.5 5 12l2.5-3h3M12.5 15.5 12 19l3-2.5v-3M7 17c-1 0-2 1-2 2.5C6.5 19.5 7.5 18.5 7.5 17.5" /></>,
  cloud: <path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18.5Z" />,
  loop: <><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" /></>,
  // 파일 역할
  entry: <><circle cx="12" cy="12" r="8.5" /><path d="m10 8.5 5 3.5-5 3.5Z" fill="currentColor" /></>,
  api: <><path d="M4 12h10M10 8l4 4-4 4" /><path d="M14 4.5h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-4" /></>,
  screen: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9h18M9 9v11" /></>,
  component: <path d="M9 4h6v3a2 2 0 1 0 4 0h1v13H4V7h1a2 2 0 1 0 4 0Z" />,
  state: <><path d="m12 3 9 5-9 5-9-5Z" /><path d="m3 13 9 5 9-5" /></>,
  client: <><path d="M20 12H10M14 8l-4 4 4 4" transform="rotate(180 15 12)" /><path d="M10 4.5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4" /></>,
  logic: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M21.5 12h-3M5.5 12h-3M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1M18.7 18.7l-2.1-2.1M7.4 7.4 5.3 5.3" /></>,
  data: <><ellipse cx="12" cy="6" rx="7" ry="2.6" /><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6" /><path d="M12 10v6M9.5 13.5 12 16l2.5-2.5" /></>,
  model: <><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M3.5 9h17M3.5 14.5h17M10 9v11" /></>,
  shape: <path d="M8 4c-2.5 0-3 1-3 3v2.5C5 11 4 12 3 12c1 0 2 1 2 2.5V17c0 2 .5 3 3 3M16 4c2.5 0 3 1 3 3v2.5c0 1.5 1 2.5 2 2.5-1 0-2 1-2 2.5V17c0 2-.5 3-3 3" />,
  config: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  util: <path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.5-.5-.5-2.5Z" />,
  other: <circle cx="12" cy="12" r="3" />,
  users: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5" /><circle cx="17" cy="9.5" r="2.4" /><path d="M16 14.6c2.6-.3 4.6 1.2 5 4" /></>,
} as const;

export function Glyph({ name, size = 18 }: { name: Glyph; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {GLYPHS[name]}
    </svg>
  );
}

export function glyphOf(n: DNode): Glyph {
  const role = String(n.meta?.role ?? '');
  if (n.kind === 'store') {
    const key = n.id.replace(/^arch:store:/, '');
    if (key === 'browser') return 'browserdb';
    if (key === 'local-files') return 'folder';
    if (/redis|memcached|elasticache/.test(key)) return 'cache';
    if (/kafka|rabbitmq|sqs/.test(key)) return 'queue';
    if (/s3|gcs|minio/.test(key)) return 'folder';
    return 'db';
  }
  if (role === 'ci' || n.kind === 'workflow') return 'loop';
  if (role === 'deploy') return 'rocket';
  if (role === 'cloud') return 'cloud';
  if (role === 'external') return 'globe';
  if (role === 'web') return 'web';
  if (role === 'desktop') return 'desktop';
  if (role === 'mobile') return 'mobile';
  if (role === 'server') return 'server';
  if (role === 'library') return 'library';
  if (role === 'tool') return 'tool';
  return 'service';
}

export function BrandMark({ brand, size = 18 }: { brand: Brand; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden style={{ color: brandColor(brand) }}>
      <path d={brand.path} fill="currentColor" />
    </svg>
  );
}

const WORDMARK = new Set(['MySQL', 'MariaDB', 'GitHub Pages']);

/** 카드 머리의 아이콘 자리. 로고가 있으면 로고, 아래 구석에 종류 그림을 작게 붙입니다 */
export function NodeIcon({ node, size = 36 }: { node: DNode; size?: number }) {
  const found = brandOf(node);
  const glyph = glyphOf(node);
  // 글자 로고라 작게 그리면 안 읽히는 것은 종류 그림에 브랜드 색만 입힙니다
  const wordmark = !!found && WORDMARK.has(found.title);
  const brand = wordmark ? undefined : found;
  if (wordmark)
    return (
      <span className="ar-icon" style={{ width: size, height: size, ['--tint' as string]: brandColor(found!) }} title={found!.title}>
        <Glyph name={glyph} size={Math.round(size * 0.55)} />
      </span>
    );
  const tint = brand ? brandColor(brand) : undefined;
  return (
    <span className={`ar-icon ${brand ? 'has-brand' : ''}`} style={{ width: size, height: size, ['--tint' as string]: tint }} title={brand?.title}>
      {brand ? <BrandMark brand={brand} size={Math.round(size * 0.52)} /> : <Glyph name={glyph} size={Math.round(size * 0.55)} />}
      {brand && (
        <span className="ar-icon-kind">
          <Glyph name={glyph} size={11} />
        </span>
      )}
    </span>
  );
}

export function TechChip({ name }: { name: string }) {
  const b = TECH_BRAND[name] ? BRAND_SVG[TECH_BRAND[name]] : undefined;
  return (
    <span className="ar-chip">
      {b && <BrandMark brand={b} size={11} />}
      {name}
    </span>
  );
}

export const FILE_GLYPH: Record<FileRole, Glyph> = {
  entry: 'entry',
  api: 'api',
  screen: 'screen',
  component: 'component',
  state: 'state',
  client: 'client',
  logic: 'logic',
  data: 'data',
  model: 'model',
  shape: 'shape',
  config: 'config',
  util: 'util',
  other: 'other',
};
export const FILE_ROLE_LABEL: Record<FileRole, string> = {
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
