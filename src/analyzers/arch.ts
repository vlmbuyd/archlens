import type { GraphBuilder } from '../builder';
import type { Snapshot } from '../scan';
import { baseName, dirOf, joinPosix, sha1 } from '../shared/fsutil';
import type { DNode, EdgeKind } from '../shared/model';

/**
 * 아키텍처 레이어. 파일 단위 관계를 앱, 서버, 데이터 저장소, 외부 서비스, 배포 단위로 묶어
 * 시스템 전체 그림을 만듭니다.
 */

export type ArchRole =
  | 'web'
  | 'desktop'
  | 'mobile'
  | 'server'
  | 'service'
  | 'library'
  | 'tool'
  | 'app'
  | 'store'
  | 'external'
  | 'ci'
  | 'deploy'
  | 'cloud';

interface Unit {
  id: string;
  root: string; // '' 은 저장소 맨 위
  name: string;
  role: ArchRole;
  tech: Set<string>;
  deps: Set<string>; // 패키지 이름이나 빌드 파일 본문에서 찾은 단서
  text: string; // 빌드 파일, 설정 파일 본문 (저장소 단서 찾기용)
  pkgName?: string;
}

const WEB_FRAMEWORKS: Record<string, string> = {
  next: 'Next.js',
  nuxt: 'Nuxt',
  '@remix-run/react': 'Remix',
  astro: 'Astro',
  '@sveltejs/kit': 'SvelteKit',
  react: 'React',
  vue: 'Vue',
  svelte: 'Svelte',
  'solid-js': 'Solid',
  '@angular/core': 'Angular',
  preact: 'Preact',
};
const SERVER_FRAMEWORKS: Record<string, string> = {
  express: 'Express',
  '@nestjs/core': 'NestJS',
  fastify: 'Fastify',
  hono: 'Hono',
  koa: 'Koa',
  '@hapi/hapi': 'hapi',
  'socket.io': 'Socket.IO',
  ws: 'WebSocket',
  '@trpc/server': 'tRPC',
  'apollo-server': 'Apollo',
  '@apollo/server': 'Apollo',
};
const EXTRA_TECH: Record<string, string> = {
  vite: 'Vite',
  '@tauri-apps/cli': 'Tauri',
  '@tauri-apps/api': 'Tauri',
  electron: 'Electron',
  'react-native': 'React Native',
  expo: 'Expo',
  tailwindcss: 'Tailwind',
  '@tanstack/react-query': 'React Query',
  zustand: 'Zustand',
  '@reduxjs/toolkit': 'Redux',
  recoil: 'Recoil',
  jotai: 'Jotai',
  prisma: 'Prisma',
  '@prisma/client': 'Prisma',
  typeorm: 'TypeORM',
  'drizzle-orm': 'Drizzle',
  sequelize: 'Sequelize',
  mongoose: 'Mongoose',
  graphql: 'GraphQL',
  three: 'three.js',
  '@react-three/fiber': 'R3F',
};

/** 패키지 이름 → 데이터 저장소 */
const STORE_DEPS: [RegExp, string, string][] = [
  [/^(pg|postgres|@neondatabase\/serverless|@vercel\/postgres)$/, 'postgresql', 'PostgreSQL'],
  [/^(mysql2?|@planetscale\/database)$/, 'mysql', 'MySQL'],
  [/^(mongodb|mongoose)$/, 'mongodb', 'MongoDB'],
  [/^(redis|ioredis|@upstash\/redis)$/, 'redis', 'Redis'],
  [/^(better-sqlite3|sqlite3|@libsql\/client)$/, 'sqlite', 'SQLite'],
  [/^(idb|idb-keyval|dexie|localforage)$/, 'browser', '브라우저 저장소'],
  [/^@tauri-apps\/plugin-(fs|store|sql)$/, 'local-files', '로컬 파일'],
  [/^(kafkajs)$/, 'kafka', 'Kafka'],
  [/^(amqplib)$/, 'rabbitmq', 'RabbitMQ'],
  [/^(@elastic\/elasticsearch)$/, 'elasticsearch', 'Elasticsearch'],
];
/** 패키지 이름 → 외부 서비스 */
const EXTERNAL_DEPS: [RegExp, string, string][] = [
  [/^stripe$|^@stripe\//, 'stripe', 'Stripe'],
  [/^@sentry\//, 'sentry', 'Sentry'],
  [/^posthog(-js|-node)?$/, 'posthog', 'PostHog'],
  [/^firebase(-admin)?$/, 'firebase', 'Firebase'],
  [/^@supabase\//, 'supabase', 'Supabase'],
  [/^openai$/, 'openai', 'OpenAI'],
  [/^@anthropic-ai\//, 'anthropic', 'Claude API'],
  [/^aws-sdk$|^@aws-sdk\//, 'aws', 'AWS SDK'],
  [/^@google-cloud\//, 'gcp', 'Google Cloud'],
  [/^twilio$/, 'twilio', 'Twilio'],
  [/^@slack\//, 'slack', 'Slack'],
  [/^@notionhq\//, 'notion', 'Notion'],
  [/^@clerk\//, 'clerk', 'Clerk'],
  [/^next-auth$|^@auth\//, 'authjs', 'Auth.js'],
  [/^@vercel\/analytics$/, 'vercel-analytics', 'Vercel Analytics'],
  [/^@amplitude\//, 'amplitude', 'Amplitude'],
  [/^mixpanel/, 'mixpanel', 'Mixpanel'],
  [/^@tosspayments\//, 'toss', '토스페이먼츠'],
];
/** 빌드 파일, 설정 본문 → 저장소 */
const STORE_TEXT: [RegExp, string, string][] = [
  [/jdbc:mysql|mysql-connector|mysql:mysql|com\.mysql/i, 'mysql', 'MySQL'],
  [/jdbc:mariadb|mariadb-java-client/i, 'mariadb', 'MariaDB'],
  [/jdbc:postgresql|org\.postgresql|psycopg|asyncpg/i, 'postgresql', 'PostgreSQL'],
  [/jdbc:h2|com\.h2database/i, 'h2', 'H2'],
  [/spring-boot-starter-data-redis|spring\.redis|spring\.data\.redis|\bredis[=>~\s]/i, 'redis', 'Redis'],
  [/spring-boot-starter-data-mongodb|pymongo|motor\b/i, 'mongodb', 'MongoDB'],
  [/spring-kafka|kafka-clients|confluent-kafka/i, 'kafka', 'Kafka'],
  [/spring-boot-starter-amqp|pika\b/i, 'rabbitmq', 'RabbitMQ'],
  [/spring-boot-starter-data-elasticsearch/i, 'elasticsearch', 'Elasticsearch'],
];
const IMAGE_STORES: [RegExp, string, string][] = [
  [/^(postgres|postgis|bitnami\/postgresql)/, 'postgresql', 'PostgreSQL'],
  [/^(mysql|bitnami\/mysql)/, 'mysql', 'MySQL'],
  [/^mariadb/, 'mariadb', 'MariaDB'],
  [/^(mongo|bitnami\/mongodb)/, 'mongodb', 'MongoDB'],
  [/^(redis|valkey|bitnami\/redis)/, 'redis', 'Redis'],
  [/^(rabbitmq)/, 'rabbitmq', 'RabbitMQ'],
  [/kafka/, 'kafka', 'Kafka'],
  [/^(elasticsearch|docker\.elastic\.co|opensearch)/, 'elasticsearch', 'Elasticsearch'],
  [/^(minio)/, 'minio', 'MinIO'],
  [/^(memcached)/, 'memcached', 'Memcached'],
];
const TF_STORES: [RegExp, string, string][] = [
  [/^aws_(db_instance|rds_cluster)$/, 'rds', 'AWS RDS'],
  [/^aws_dynamodb_table$/, 'dynamodb', 'DynamoDB'],
  [/^aws_elasticache/, 'elasticache', 'ElastiCache'],
  [/^aws_s3_bucket$/, 's3', 'S3'],
  [/^aws_sqs_queue$/, 'sqs', 'SQS'],
  [/^google_sql_database_instance$/, 'cloudsql', 'Cloud SQL'],
  [/^google_storage_bucket$/, 'gcs', 'Cloud Storage'],
  [/^azurerm_(mssql|postgresql|mysql)/, 'azure-db', 'Azure DB'],
];

const ROLE_LABEL: Record<ArchRole, string> = {
  web: '웹 앱',
  desktop: '데스크톱 앱',
  mobile: '모바일 앱',
  server: '서버',
  service: '서비스',
  library: '공유 코드',
  tool: '도구',
  app: '코드',
  store: '데이터',
  external: '외부 서비스',
  ci: 'CI',
  deploy: '배포 대상',
  cloud: '클라우드',
};

const LANG_OF: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  mts: 'TypeScript',
  cts: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  vue: 'Vue',
  svelte: 'Svelte',
  java: 'Java',
  kt: 'Kotlin',
  kts: 'Kotlin',
  py: 'Python',
  go: 'Go',
  rs: 'Rust',
};

const readJson = (snap: Snapshot, f: string): any => {
  try {
    return JSON.parse(snap.read(f).replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
};

function findUnits(snap: Snapshot): Unit[] {
  const files = new Set(snap.files);
  const units = new Map<string, Unit>();
  const add = (root: string, init: Partial<Unit>) => {
    const u = units.get(root) ?? { id: `arch:app:${root || '.'}`, root, name: baseName(root) || 'app', role: 'app' as ArchRole, tech: new Set(), deps: new Set(), text: '' };
    Object.assign(u, { ...init, tech: new Set([...u.tech, ...(init.tech ?? [])]), deps: new Set([...u.deps, ...(init.deps ?? [])]), text: u.text + (init.text ?? '') });
    units.set(root, u);
    return u;
  };

  const pkgs = snap.files.filter((f) => /(^|\/)package\.json$/.test(f));
  const workspaceRoot = files.has('pnpm-workspace.yaml') || !!readJson(snap, 'package.json')?.workspaces || files.has('lerna.json') || files.has('turbo.json');
  for (const f of pkgs) {
    const root = dirOf(f);
    const pj = readJson(snap, f);
    if (!pj) continue;
    if (!root && workspaceRoot && pkgs.length > 1) continue;
    const all = { ...pj.peerDependencies, ...pj.devDependencies, ...pj.dependencies } as Record<string, string>;
    const runtime = { ...pj.dependencies } as Record<string, string>;
    const has = (n: string) => n in all;
    const tech = new Set<string>();
    for (const [k, v] of Object.entries({ ...WEB_FRAMEWORKS, ...SERVER_FRAMEWORKS, ...EXTRA_TECH })) if (has(k)) tech.add(v);
    const inLibDir = /(^|\/)(packages|libs|lib|shared|modules)\//.test(f);
    const hasTauri = has('@tauri-apps/cli') || snap.files.some((x) => x.startsWith(joinPosix(root, 'src-tauri') + '/'));
    const webFw = Object.keys(WEB_FRAMEWORKS).find((k) => k in runtime || (!inLibDir && has(k)));
    const serverFw = Object.keys(SERVER_FRAMEWORKS).find((k) => k in runtime);
    const hasHtml = files.has(joinPosix(root, 'index.html')) || files.has(joinPosix(root, 'public/index.html'));
    let role: ArchRole = 'app';
    if (hasTauri || has('electron')) role = 'desktop';
    else if (has('react-native') || has('expo')) role = 'mobile';
    else if (['next', 'nuxt', '@remix-run/react', 'astro', '@sveltejs/kit'].some(has)) role = 'web';
    else if (serverFw) role = 'server';
    else if (!inLibDir && (hasHtml || webFw)) role = 'web';
    else if (inLibDir || pj.exports || pj.main || pj.module || pj.types) role = 'library';
    else if (pj.bin) role = 'tool';
    if (hasTauri) tech.add('Tauri');
    const name = String(pj.name ?? (baseName(root) || 'app')).replace(/^@[^/]+\//, '');
    add(root, { name, role, tech: [...tech] as any, deps: Object.keys(all) as any, pkgName: pj.name });
  }

  // JVM: build.gradle, pom.xml, 또는 src/main/java 가 있는 폴더
  const jvmRoots = new Set<string>();
  for (const f of snap.files) {
    if (/(^|\/)(build\.gradle(\.kts)?|pom\.xml)$/.test(f)) jvmRoots.add(dirOf(f));
    const m = /^(.*?)(?:^|\/)src\/main\/(java|kotlin)\//.exec(f);
    if (m) jvmRoots.add(m[1].replace(/\/$/, ''));
  }
  for (const root of jvmRoots) {
    // 하위 모듈이 있는 최상위 gradle 프로젝트는 건너뜁니다
    const hasOwnSrc = snap.files.some((x) => x.startsWith(root ? `${root}/src/` : 'src/'));
    if (!hasOwnSrc) continue;
    const buildText = ['build.gradle', 'build.gradle.kts', 'pom.xml'].map((n) => joinPosix(root, n)).filter((x) => files.has(x)).map((x) => snap.read(x)).join('\n');
    const cfgText = snap.files
      .filter((x) => x.startsWith(root ? `${root}/src/main/resources/` : 'src/main/resources/') && /application[^/]*\.(ya?ml|properties)$/.test(x))
      .map((x) => snap.read(x))
      .join('\n');
    const code = snap.files.filter((x) => x.startsWith(root ? `${root}/` : '') && /\.(java|kt)$/.test(x));
    const isSpring = /spring-boot|org\.springframework/.test(buildText) || code.some((x) => /@(SpringBootApplication|RestController|Controller)\b/.test(snap.read(x)));
    const tech = new Set<string>();
    if (isSpring) tech.add('Spring Boot');
    if (code.some((x) => x.endsWith('.kt'))) tech.add('Kotlin');
    if (code.some((x) => x.endsWith('.java'))) tech.add('Java');
    if (/data-jpa|hibernate|@Entity/.test(buildText + code.slice(0, 200).map((x) => snap.read(x)).join('\n'))) tech.add('JPA');
    add(root, { name: baseName(root) || 'server', role: isSpring ? 'server' : 'app', tech: [...tech] as any, text: buildText + '\n' + cfgText });
  }

  // Python
  for (const f of snap.files) {
    if (!/(^|\/)(pyproject\.toml|requirements(-\w+)?\.txt|setup\.py|Pipfile)$/.test(f)) continue;
    const root = dirOf(f);
    const text = snap.read(f);
    const tech = new Set<string>();
    if (/fastapi/i.test(text)) tech.add('FastAPI');
    if (/\bflask\b/i.test(text)) tech.add('Flask');
    if (/django/i.test(text)) tech.add('Django');
    if (/sqlalchemy/i.test(text)) tech.add('SQLAlchemy');
    const server = tech.has('FastAPI') || tech.has('Flask') || tech.has('Django');
    const prev = units.get(root);
    add(root, { name: prev?.name ?? (baseName(root) || 'app'), role: prev?.role && prev.role !== 'app' ? prev.role : server ? 'server' : 'app', tech: [...tech] as any, text });
  }

  // Go, Rust
  for (const f of snap.files) {
    if (/(^|\/)go\.mod$/.test(f)) {
      const text = snap.read(f);
      add(dirOf(f), { name: baseName(dirOf(f)) || 'go', role: /gin-gonic|labstack\/echo|gofiber|go-chi|gorilla\/mux/.test(text) ? 'server' : 'service', tech: ['Go'] as any, text });
    }
    if (/(^|\/)Cargo\.toml$/.test(f) && !/src-tauri\//.test(f)) {
      const text = snap.read(f);
      add(dirOf(f), { name: baseName(dirOf(f)) || 'rust', role: /axum|actix-web|rocket|warp/.test(text) ? 'server' : 'service', tech: ['Rust'] as any, text });
    }
  }

  // 아무 단서도 없으면 저장소 전체를 하나로
  if (!units.size && snap.files.length) add('', { name: 'app', role: 'app' });
  return [...units.values()];
}

export function analyzeArch(snap: Snapshot, b: GraphBuilder, repoName: string) {
  const units = findUnits(snap);
  if (!units.length) return;
  const byRoot = [...units].sort((a, c) => c.root.length - a.root.length);
  const unitOfPath = (p?: string) => {
    if (p === undefined) return undefined;
    return byRoot.find((u) => u.root === '' || p === u.root || p.startsWith(`${u.root}/`));
  };
  const nodeById = b.nodes;
  const unitOfNode = (id: string): Unit | undefined => {
    const n = nodeById.get(id);
    if (!n) return;
    if (n.kind === 'file' || n.kind === 'dir') return unitOfPath(n.path);
    return undefined;
  };

  // 파일 해시를 모아 단위별 해시를 만들고 언어를 셉니다
  const members = new Map<Unit, { hashes: string[]; langs: Map<string, number>; files: number }>();
  for (const n of nodeById.values()) {
    if (n.kind !== 'file' || !n.path) continue;
    const u = unitOfPath(n.path);
    if (!u) continue;
    const m = members.get(u) ?? { hashes: [] as string[], langs: new Map<string, number>(), files: 0 };
    m.hashes.push(`${n.path}:${n.hash}`);
    if (!n.tags?.includes('test') && !n.tags?.includes('config')) {
      m.files++;
      const lang = LANG_OF[n.path.split('.').pop() ?? ''];
      if (lang) m.langs.set(lang, (m.langs.get(lang) ?? 0) + 1);
    }
    members.set(u, m);
  }

  const archNodes = new Map<string, DNode>();
  const put = (n: DNode) => {
    if (!archNodes.has(n.id)) archNodes.set(n.id, n);
    return archNodes.get(n.id)!;
  };
  const edges = new Map<string, { kind: EdgeKind; source: string; target: string; labels: Set<string>; count: number }>();
  const PRI: EdgeKind[] = ['calls', 'deploys', 'runs', 'uses', 'depends_on', 'references'];
  const link = (source: string, target: string, kind: EdgeKind, label?: string) => {
    if (source === target) return;
    const key = `${source}->${target}`;
    const e = edges.get(key) ?? { kind, source, target, labels: new Set(), count: 0 };
    if (PRI.indexOf(kind) < PRI.indexOf(e.kind)) e.kind = kind;
    if (label) e.labels.add(label);
    e.count++;
    edges.set(key, e);
  };

  for (const u of units) {
    const m = members.get(u);
    const langs = [...(m?.langs ?? new Map()).entries()].sort((a, c) => c[1] - a[1]).map(([l]) => l);
    const tech = [...u.tech];
    for (const l of langs.slice(0, 1)) if (!tech.includes(l) && !(l === 'Java' && tech.includes('Kotlin'))) tech.push(l);
    put({
      id: u.id,
      kind: 'system',
      layer: 'arch',
      label: u.root === '' && units.length === 1 ? repoName : u.name,
      path: u.root || undefined,
      detail: ROLE_LABEL[u.role],
      hash: sha1((m?.hashes ?? []).sort().join('\n')),
      meta: { role: u.role, root: u.root, tech: tech.slice(0, 5), files: m?.files ?? 0 },
    });
  }

  const store = (key: string, label: string, from: string, via: string, extra: Partial<DNode> = {}) => {
    const id = `arch:store:${key}`;
    put({ id, kind: 'store', layer: 'arch', label, detail: key === 'browser' ? '브라우저 안' : key === 'local-files' ? '사용자 컴퓨터' : ROLE_LABEL.store, meta: { role: 'store' }, ...extra });
    link(from, id, 'uses', via);
  };
  const external = (key: string, label: string, from: string, via: string) => {
    const id = `arch:ext:${key}`;
    put({ id, kind: 'external', layer: 'arch', label, detail: ROLE_LABEL.external, meta: { role: 'external' } });
    link(from, id, 'uses', via);
  };

  // 의존성과 설정 본문에서 저장소, 외부 서비스 찾기
  for (const u of units) {
    for (const d of u.deps) {
      for (const [re, key, label] of STORE_DEPS) if (re.test(d)) store(key, label, u.id, d);
      for (const [re, key, label] of EXTERNAL_DEPS) if (re.test(d)) external(key, label, u.id, d);
    }
    for (const [re, key, label] of STORE_TEXT) if (re.test(u.text)) store(key, label, u.id, '설정');
    // prisma 스키마의 provider
    for (const f of snap.files.filter((x) => (u.root ? x.startsWith(`${u.root}/`) : true) && x.endsWith('schema.prisma'))) {
      const p = /provider\s*=\s*"(postgresql|mysql|sqlite|mongodb|sqlserver|cockroachdb)"/.exec(snap.read(f))?.[1];
      if (p) store(p === 'sqlserver' ? 'mssql' : p, { postgresql: 'PostgreSQL', mysql: 'MySQL', sqlite: 'SQLite', mongodb: 'MongoDB', sqlserver: 'SQL Server', cockroachdb: 'CockroachDB' }[p]!, u.id, 'Prisma');
    }
  }
  // 브라우저 저장소를 코드에서 직접 쓰는 경우
  for (const n of nodeById.values()) {
    if (n.kind !== 'file' || !n.path || n.tags?.includes('test')) continue;
    const u = unitOfPath(n.path);
    if (!u || !['web', 'desktop', 'library', 'app'].includes(u.role)) continue;
    if (!/\.(tsx?|jsx?|vue|svelte)$/.test(n.path)) continue;
    const text = snap.read(n.path);
    if (/\b(localStorage|sessionStorage)\.(get|set)Item\b|\bindexedDB\.open\b/.test(text)) store('browser', '브라우저 저장소', u.id, n.path.includes('indexedDB') ? 'IndexedDB' : 'localStorage');
  }

  // 코드 관계를 단위 사이 관계로 올립니다
  const handler = new Map<string, string[]>();
  for (const e of b.edges.values()) if (e.kind === 'handles') handler.set(e.source, [...(handler.get(e.source) ?? []), e.target]);
  for (const e of b.edges.values()) {
    if (e.kind === 'import') {
      const s = unitOfNode(e.source);
      const t = unitOfNode(e.target);
      if (s && t && s !== t) link(s.id, t.id, 'uses', 'import');
    } else if (e.kind === 'calls') {
      const s = unitOfNode(e.source);
      if (!s) continue;
      const target = nodeById.get(e.target);
      if (target?.kind === 'external') {
        const host = target.label;
        external(`host:${host}`, host, s.id, 'HTTP');
        continue;
      }
      for (const h of handler.get(e.target) ?? []) {
        const t = unitOfNode(h);
        if (t && t !== s) link(s.id, t.id, 'calls', 'API');
      }
    }
  }

  // compose 서비스: 빌드하는 폴더는 그 앱으로, 이미지는 저장소나 서비스로
  const svcTarget = new Map<string, string>();
  for (const n of nodeById.values()) {
    if (n.kind !== 'container') continue;
    let target: string | undefined;
    for (const e of b.edges.values()) {
      if (e.source !== n.id) continue;
      if (e.kind === 'builds') target = unitOfNode(e.target)?.id;
      if (e.kind === 'uses') {
        for (const e2 of b.edges.values()) if (e2.source === e.target && e2.kind === 'builds' && !target) target = unitOfNode(e2.target)?.id;
      }
    }
    const image = String(n.meta?.image ?? '');
    if (!target && image) {
      const hit = IMAGE_STORES.find(([re]) => re.test(image.toLowerCase()));
      if (hit) {
        target = `arch:store:${hit[1]}`;
        put({ id: target, kind: 'store', layer: 'arch', label: hit[2], detail: ROLE_LABEL.store, meta: { role: 'store' } });
      } else {
        target = `arch:svc:${n.label}`;
        put({ id: target, kind: 'system', layer: 'arch', label: n.label, detail: image.split(':')[0], meta: { role: 'service', tech: [image.split(':')[0]] } });
      }
    }
    if (target) {
      svcTarget.set(n.id, target);
      const node = archNodes.get(target);
      if (node && node.kind === 'system') {
        const tech = (node.meta?.tech as string[]) ?? [];
        if (!tech.includes('Docker')) node.meta = { ...node.meta, tech: [...tech, 'Docker'].slice(0, 6) };
      }
    }
  }
  for (const e of b.edges.values()) {
    if ((e.kind === 'depends_on' || e.kind === 'references') && svcTarget.has(e.source) && svcTarget.has(e.target)) {
      link(svcTarget.get(e.source)!, svcTarget.get(e.target)!, 'depends_on', e.kind === 'references' ? '접속 설정' : 'compose');
    }
  }
  // Dockerfile 로 빌드되는 앱 표시
  for (const e of b.edges.values()) {
    if (e.kind !== 'builds' || !e.source.startsWith('infra:image:')) continue;
    const u = unitOfNode(e.target);
    const node = u && archNodes.get(u.id);
    if (node) {
      const tech = (node.meta?.tech as string[]) ?? [];
      if (!tech.includes('Docker')) node.meta = { ...node.meta, tech: [...tech, 'Docker'].slice(0, 6) };
    }
  }

  // Tauri: 데스크톱 앱이 어느 웹 앱을 화면으로 쓰는지
  for (const u of units.filter((x) => x.role === 'desktop')) {
    const conf = snap.files.find((f) => f.startsWith(joinPosix(u.root, 'src-tauri') + '/') && /tauri\.conf\.json5?$/.test(f));
    if (!conf) continue;
    const text = snap.read(conf);
    const confDir = dirOf(conf);
    for (const m of text.matchAll(/"(?:frontendDist|distDir|devPath)"\s*:\s*"([^"]+)"/g)) {
      if (/^https?:/.test(m[1])) continue;
      const t = unitOfPath(joinPosix(confDir, m[1]));
      if (t && t !== u) link(u.id, t.id, 'uses', '화면');
    }
    for (const m of text.matchAll(/--filter\s+(\S+?)["\s]/g)) {
      const t = units.find((x) => x.pkgName === m[1]);
      if (t && t !== u) link(u.id, t.id, 'uses', '화면');
    }
  }

  // CI 와 배포
  for (const w of nodeById.values()) {
    if (w.kind !== 'workflow') continue;
    const wid = `arch:ci:${w.path}`;
    const jobs = [...nodeById.values()].filter((j) => j.kind === 'job' && j.parent === w.id);
    const targets = new Set<string>();
    const deploys = new Set<string>();
    for (const e of b.edges.values()) {
      const fromHere = e.source === w.id || jobs.some((j) => j.id === e.source);
      if (!fromHere) continue;
      if (e.kind === 'runs' || e.kind === 'references') {
        const u = unitOfNode(e.target);
        if (u) targets.add(u.id);
      }
      if (e.kind === 'builds') {
        for (const e2 of b.edges.values()) if (e2.source === e.target && e2.kind === 'builds') {
          const u = unitOfNode(e2.target);
          if (u) targets.add(u.id);
        }
      }
      if (e.kind === 'deploys') deploys.add(nodeById.get(e.target)?.label ?? e.target);
    }
    // 워크플로 본문에 앱 이름이 나오면 그 앱을 빌드하는 것으로 봅니다 (pnpm --filter @scope/web build)
    const text = w.path ? snap.read(w.path) : '';
    for (const u of units) {
      if (u.pkgName && text.includes(u.pkgName)) targets.add(u.id);
      else if (u.root && new RegExp(`(^|[\\s"'./])${u.root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(/|\\b)`).test(text)) targets.add(u.id);
    }
    put({ id: wid, kind: 'workflow', layer: 'arch', label: w.label, path: w.path, hash: w.hash, detail: 'GitHub Actions', meta: { role: 'ci', triggers: w.meta?.triggers } });
    for (const t of targets) link(wid, t, 'runs', '빌드');
    for (const d of deploys) {
      const did = `arch:deploy:${d}`;
      put({ id: did, kind: 'external', layer: 'arch', label: d, detail: ROLE_LABEL.deploy, meta: { role: 'deploy' } });
      link(wid, did, 'deploys', '배포');
    }
  }
  // Terraform: 클라우드 묶음과 데이터 리소스
  const tf = [...nodeById.values()].filter((n) => n.kind === 'resource');
  if (tf.length) {
    const providers = new Map<string, number>();
    for (const r of tf) {
      const type = String(r.meta?.type ?? '');
      const p = /^(aws|google|azurerm|cloudflare|kubernetes|vercel|github)_/.exec(type)?.[1];
      if (p) providers.set(p, (providers.get(p) ?? 0) + 1);
    }
    const names: Record<string, string> = { aws: 'AWS', google: 'Google Cloud', azurerm: 'Azure', cloudflare: 'Cloudflare', kubernetes: 'Kubernetes', vercel: 'Vercel', github: 'GitHub' };
    for (const [p, count] of providers) {
      const cid = `arch:cloud:${p}`;
      put({ id: cid, kind: 'external', layer: 'arch', label: names[p] ?? p, detail: `Terraform 리소스 ${count}개`, hash: sha1(tf.filter((r) => String(r.meta?.type ?? '').startsWith(p)).map((r) => r.hash).join()), meta: { role: 'cloud' } });
      for (const r of tf) {
        const type = String(r.meta?.type ?? '');
        if (!type.startsWith(`${p}_`)) continue;
        const hit = TF_STORES.find(([re]) => re.test(type));
        if (hit) {
          const sid = `arch:store:${hit[1]}`;
          put({ id: sid, kind: 'store', layer: 'arch', label: hit[2], detail: names[p] ?? ROLE_LABEL.store, meta: { role: 'store' } });
          link(cid, sid, 'references', 'Terraform');
        }
      }
    }
  }

  for (const n of archNodes.values()) b.addNode(n);
  for (const e of edges.values()) {
    if (!archNodes.has(e.source) || !archNodes.has(e.target)) continue;
    b.addEdge(e.kind, e.source, e.target, 'arch', { label: [...e.labels].slice(0, 3).join(', ') || undefined, meta: { count: e.count } });
  }
}

export const ARCH_ROLE_LABEL = ROLE_LABEL;
