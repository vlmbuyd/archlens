// 기술 로고 파일(viewer/src/brandIcons.ts)을 다시 만듭니다.
// 사용법: npm i --no-save simple-icons@16 && node scripts/gen-icons.mjs
import { writeFileSync } from 'node:fs';
import * as si from 'simple-icons';

const MAP = {
  React: 'react', Preact: 'react', Vue: 'vuedotjs', 'Next.js': 'nextdotjs', Nuxt: 'nuxt', Svelte: 'svelte', SvelteKit: 'svelte',
  Angular: 'angular', Astro: 'astro', Vite: 'vite', Tauri: 'tauri', Electron: 'electron', Express: 'express', NestJS: 'nestjs',
  Fastify: 'fastify', Hono: 'hono', Koa: 'koa', 'Spring Boot': 'springboot', Kotlin: 'kotlin', Java: 'openjdk', Python: 'python',
  FastAPI: 'fastapi', Django: 'django', Flask: 'flask', Go: 'go', Rust: 'rust', TypeScript: 'typescript', JavaScript: 'javascript',
  'Node.js': 'nodedotjs', MySQL: 'mysql', MariaDB: 'mariadb', PostgreSQL: 'postgresql', SQLite: 'sqlite', MongoDB: 'mongodb',
  Mongoose: 'mongodb', Redis: 'redis', ElastiCache: 'redis', Kafka: 'apachekafka', RabbitMQ: 'rabbitmq', Elasticsearch: 'elasticsearch',
  MinIO: 'minio', Docker: 'docker', 'Container Registry': 'docker', Kubernetes: 'kubernetes', 'GitHub Actions': 'githubactions',
  'GitHub Pages': 'githubpages', GitHub: 'github', 'Google Cloud': 'googlecloud', 'Cloud SQL': 'googlecloud', 'Cloud Storage': 'googlecloud',
  Cloudflare: 'cloudflare', Vercel: 'vercel', 'Vercel Analytics': 'vercel', Stripe: 'stripe', Sentry: 'sentry', PostHog: 'posthog',
  Firebase: 'firebase', Supabase: 'supabase', 'Claude API': 'claude', Notion: 'notion', Clerk: 'clerk', 'Auth.js': 'auth0',
  Mixpanel: 'mixpanel', H2: 'h2database', Prisma: 'prisma', JPA: 'hibernate', Gradle: 'gradle', pnpm: 'pnpm', Terraform: 'terraform',
  Netlify: 'netlify', Expo: 'expo', 'Socket.IO': 'socketdotio', GraphQL: 'graphql', Apollo: 'apollographql', Jenkins: 'jenkins',
  Render: 'render', Railway: 'railway', 'Fly.io': 'flydotio', Redux: 'redux', Tailwind: 'tailwindcss', 'React Query': 'reactquery',
  tRPC: 'trpc', Remix: 'remix', Solid: 'solid', 'three.js': 'threedotjs', Drizzle: 'drizzle', TypeORM: 'typeorm', Sequelize: 'sequelize',
};
const all = Object.values(si).filter((i) => i && i.slug);
const svg = {};
const tech = {};
for (const [k, s] of Object.entries(MAP)) {
  const i = all.find((x) => x.slug === s);
  if (!i) continue;
  svg[s] = { title: i.title, hex: i.hex, path: i.path };
  tech[k] = s;
}
let src = '/* 기술 로고. simple-icons (CC0 1.0, https://simpleicons.org) 에서 필요한 것만 옮겼습니다.\n * 로고는 각 회사의 상표이며, 어떤 기술인지 알아보기 쉽게 하려고만 씁니다.\n * 다시 만들기: scripts/gen-icons.mjs */\n';
src += 'export interface Brand { title: string; hex: string; path: string }\n';
src += `export const BRAND_SVG: Record<string, Brand> = ${JSON.stringify(svg)};\n`;
src += `/** 기술 이름 → 로고 */\nexport const TECH_BRAND: Record<string, string> = ${JSON.stringify(tech)};\n`;
writeFileSync(new URL('../viewer/src/brandIcons.ts', import.meta.url), src);
console.log(`${Object.keys(svg).length} logos`);
