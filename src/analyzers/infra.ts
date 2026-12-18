import YAML from 'yaml';
import type { GraphBuilder } from '../builder';
import { dirId } from '../builder';
import type { Snapshot } from '../scan';
import { baseName, dirOf, joinPosix, sha1 } from '../shared/fsutil';
import { lineAt } from './lang';

const isDockerfile = (f: string) => /(^|\/)(Dockerfile|Containerfile)(\.[\w.-]+)?$|\.(Dockerfile|dockerfile)$/.test(f);
const isCompose = (f: string) => /(^|\/)(docker-)?compose(\.[\w.-]+)?\.ya?ml$/.test(f);
const isWorkflow = (f: string) => /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(f);
const isTerraform = (f: string) => /\.tf$/.test(f);

/** 저장소 맨 위('')는 노드가 없으니 맨 위 폴더 노드를 쓰지 않고 건너뜁니다 */
const codeDirNode = (b: GraphBuilder, dir: string) => (dir && b.nodes.has(dirId(dir)) ? dirId(dir) : undefined);

function infraGroup(b: GraphBuilder, file: string, kind: 'compose' | 'tf' | 'docker', label: string) {
  return b.ensureGroup(`infra:${kind}:${file}`, 'infra', label, { path: file, detail: kind === 'tf' ? 'Terraform' : kind === 'compose' ? 'docker compose' : 'Docker' });
}

export function analyzeInfra(snap: Snapshot, b: GraphBuilder) {
  const dockerfileByDir = new Map<string, string>();
  const dockerFiles = snap.files.filter(isDockerfile);
  if (dockerFiles.length) {
    const g = b.ensureGroup('infra:docker', 'infra', 'Dockerfile', { detail: '이미지 빌드' });
    for (const f of dockerFiles) {
      const text = snap.read(f);
      const froms = [...text.matchAll(/^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim)].map((m) => m[1]);
      const expose = [...text.matchAll(/^\s*EXPOSE\s+(.+)$/gim)].flatMap((m) => m[1].trim().split(/\s+/));
      const cmd = /^\s*(?:ENTRYPOINT|CMD)\s+(.+)$/gim.exec(text)?.[1];
      const id = `infra:image:${f}`;
      b.addNode({
        id,
        kind: 'image',
        layer: 'infra',
        label: dirOf(f) ? `${dirOf(f)}/${baseName(f)}` : baseName(f),
        parent: g,
        path: f,
        hash: sha1(text),
        detail: [froms[froms.length - 1], expose.length ? `:${expose.join(',')}` : ''].filter(Boolean).join(' '),
        meta: { from: froms, expose, cmd },
      });
      dockerfileByDir.set(dirOf(f), id);
      const target = codeDirNode(b, dirOf(f));
      if (target) b.addEdge('builds', id, target, 'infra');
      // COPY 로 가져오는 폴더도 빌드 대상
      for (const m of text.matchAll(/^\s*(?:COPY|ADD)\s+(?:--\S+\s+)*(\S+)\s+\S+/gim)) {
        const src = m[1];
        if (src.startsWith('--') || src === '.' || /[*$]/.test(src)) continue;
        const dir = codeDirNode(b, joinPosix(dirOf(f), src));
        if (dir && dir !== target) b.addEdge('builds', id, dir, 'infra');
      }
    }
  }

  for (const f of snap.files.filter(isCompose)) {
    let doc: any;
    try {
      doc = YAML.parse(snap.read(f));
    } catch (e) {
      b.warnings.push(`${f}: YAML을 읽지 못했습니다`);
      continue;
    }
    const services = doc?.services;
    if (!services || typeof services !== 'object') continue;
    const g = infraGroup(b, f, 'compose', baseName(f));
    const names = Object.keys(services);
    const idOf = (name: string) => `infra:svc:${f}#${name}`;
    const text = snap.read(f);
    for (const name of names) {
      const s = services[name] ?? {};
      const ports: string[] = (s.ports ?? []).map((p: unknown) => (typeof p === 'object' && p ? `${(p as any).published}:${(p as any).target}` : String(p)));
      b.addNode({
        id: idOf(name),
        kind: 'container',
        layer: 'infra',
        label: name,
        parent: g,
        path: f,
        line: lineAt(text, Math.max(0, text.search(new RegExp(`^\\s{2,}${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`, 'm')))),
        hash: sha1(JSON.stringify(s)),
        detail: [s.image ?? (s.build ? 'build' : ''), ports.join(' ')].filter(Boolean).join('  '),
        meta: { image: s.image, ports, environment: s.environment ? Object.keys(Array.isArray(s.environment) ? Object.fromEntries(s.environment.map((e: string) => e.split('='))) : s.environment) : [] },
      });
    }
    for (const name of names) {
      const s = services[name] ?? {};
      const deps = Array.isArray(s.depends_on) ? s.depends_on : s.depends_on ? Object.keys(s.depends_on) : [];
      for (const d of deps) if (names.includes(d)) b.addEdge('depends_on', idOf(name), idOf(d), 'infra');
      for (const l of s.links ?? []) {
        const t = String(l).split(':')[0];
        if (names.includes(t)) b.addEdge('depends_on', idOf(name), idOf(t), 'infra');
      }
      if (s.build) {
        const ctx = joinPosix(dirOf(f), typeof s.build === 'string' ? s.build : (s.build.context ?? '.'));
        const df = typeof s.build === 'object' && s.build.dockerfile ? joinPosix(ctx, s.build.dockerfile) : undefined;
        const image = (df && b.nodes.has(`infra:image:${df}`) ? `infra:image:${df}` : undefined) ?? dockerfileByDir.get(ctx);
        if (image) b.addEdge('uses', idOf(name), image, 'infra');
        else {
          const dir = codeDirNode(b, ctx);
          if (dir) b.addEdge('builds', idOf(name), dir, 'infra');
        }
      }
      // 환경 변수에 다른 서비스 이름이 호스트로 들어 있으면 연결된 것으로 봅니다 (DB_HOST=db, jdbc:mysql://db:3306)
      const env = s.environment ? JSON.stringify(s.environment) : '';
      for (const other of names) {
        if (other === name) continue;
        const re = new RegExp(`(//|=|"|@)${other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(:\\d+|/|"|$)`);
        if (re.test(env)) b.addEdge('references', idOf(name), idOf(other), 'infra', { label: 'env' });
      }
    }
  }

  for (const f of snap.files.filter(isWorkflow)) {
    let doc: any;
    try {
      doc = YAML.parse(snap.read(f));
    } catch {
      b.warnings.push(`${f}: YAML을 읽지 못했습니다`);
      continue;
    }
    if (!doc?.jobs) continue;
    const on = doc.on ?? doc[true as any];
    const triggers = typeof on === 'string' ? [on] : Array.isArray(on) ? on : on ? Object.keys(on) : [];
    const wid = `infra:wf:${f}`;
    const ci = b.ensureGroup('infra:ci', 'infra', 'GitHub Actions', { detail: 'CI/CD' });
    b.addNode({ id: wid, kind: 'workflow', layer: 'infra', label: doc.name ?? baseName(f), parent: ci, path: f, hash: sha1(snap.read(f)), detail: triggers.join(', '), meta: { triggers } });
    // paths 조건으로 어떤 폴더를 보는지
    const pathFilters = new Set<string>();
    if (on && typeof on === 'object' && !Array.isArray(on)) {
      for (const ev of Object.values(on) as any[]) for (const p of ev?.paths ?? []) pathFilters.add(String(p));
    }
    for (const p of pathFilters) {
      const dir = codeDirNode(b, p.replace(/\/?\*\*.*$/, '').replace(/\/\*.*$/, ''));
      if (dir) b.addEdge('references', wid, dir, 'infra', { label: 'paths' });
    }
    const jobNames = Object.keys(doc.jobs);
    const text = snap.read(f);
    for (const jn of jobNames) {
      const job = doc.jobs[jn] ?? {};
      const jid = `infra:job:${f}#${jn}`;
      const steps: any[] = job.steps ?? [];
      const uses = steps.map((s) => s?.uses).filter(Boolean) as string[];
      b.addNode({
        id: jid,
        kind: 'job',
        layer: 'infra',
        label: job.name ?? jn,
        parent: wid,
        path: f,
        line: lineAt(text, Math.max(0, text.indexOf(`${jn}:`))),
        hash: sha1(JSON.stringify(job)),
        detail: typeof job['runs-on'] === 'string' ? job['runs-on'] : undefined,
        meta: { uses, steps: steps.map((s) => s?.name ?? s?.uses ?? (s?.run ? String(s.run).split('\n')[0] : '')).filter(Boolean) },
      });
      const needs = Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : [];
      for (const n of needs) if (jobNames.includes(n)) b.addEdge('needs', `infra:job:${f}#${n}`, jid, 'infra');
      const wd = job.defaults?.run?.['working-directory'];
      const dirs = new Set<string>();
      if (wd) dirs.add(wd);
      for (const s of steps) {
        if (s?.['working-directory']) dirs.add(s['working-directory']);
        const ctx = s?.with?.context;
        if (ctx && String(s.uses ?? '').includes('docker/build-push-action')) {
          const c = joinPosix(String(ctx).replace(/^\.\/?/, ''));
          const img = dockerfileByDir.get(c);
          if (img) b.addEdge('builds', jid, img, 'infra');
          else dirs.add(c);
        }
        const run = String(s?.run ?? '');
        for (const m of run.matchAll(/(?:^|&&|;|\n)\s*cd\s+([\w./-]+)/g)) dirs.add(m[1]);
        for (const m of run.matchAll(/docker\s+(?:build|buildx\s+build)[^\n]*?\s-f\s+([\w./-]+)/g)) {
          const img = `infra:image:${joinPosix(m[1])}`;
          if (b.nodes.has(img)) b.addEdge('builds', jid, img, 'infra');
        }
        const target = deployTarget(String(s?.uses ?? ''), run);
        if (target) {
          const gid = b.ensureGroup('group:deploy', 'infra', '배포 대상', { tags: ['external'] });
          const tid = `ext:deploy:${target}`;
          b.addNode({ id: tid, kind: 'external', layer: 'infra', label: target, parent: gid, tags: ['external'] });
          b.addEdge('deploys', jid, tid, 'infra');
        }
      }
      for (const d of dirs) {
        const dir = codeDirNode(b, joinPosix(String(d).replace(/^\.\/?/, '')));
        if (dir) b.addEdge('runs', jid, dir, 'infra');
      }
    }
  }

  analyzeTerraform(snap, b);
}

function deployTarget(uses: string, run: string): string | undefined {
  const u = uses.toLowerCase();
  if (u.includes('deploy-pages') || u.includes('gh-pages') || u.includes('actions-gh-pages')) return 'GitHub Pages';
  if (u.includes('aws-actions/amazon-ecs')) return 'AWS ECS';
  if (u.includes('aws-actions/amazon-ecr')) return 'AWS ECR';
  if (u.includes('aws-actions/configure-aws-credentials')) return undefined;
  if (u.includes('ssh-action') || u.includes('scp-action')) return 'SSH 서버';
  if (u.includes('vercel')) return 'Vercel';
  if (u.includes('netlify')) return 'Netlify';
  if (u.includes('wrangler')) return 'Cloudflare';
  if (u.includes('google-github-actions/deploy')) return 'Google Cloud';
  if (u.includes('azure/webapps-deploy')) return 'Azure';
  if (u.includes('docker/build-push-action')) return 'Container Registry';
  if (/aws\s+s3\s+(sync|cp)/.test(run)) return 'AWS S3';
  if (/aws\s+cloudfront\s+create-invalidation/.test(run)) return 'AWS CloudFront';
  if (/aws\s+deploy\s+create-deployment/.test(run)) return 'AWS CodeDeploy';
  if (/docker\s+push\b/.test(run)) return 'Container Registry';
  if (/\bkubectl\s+(apply|set|rollout)/.test(run)) return 'Kubernetes';
  if (/\bssh\s+\S+@/.test(run)) return 'SSH 서버';
  return undefined;
}

/** 중괄호 짝을 맞춰 블록 본문을 꺼냅니다 */
function blockBody(text: string, open: number) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(open + 1, i);
    else if (c === '"') {
      i++;
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    }
  }
  return text.slice(open + 1);
}

function analyzeTerraform(snap: Snapshot, b: GraphBuilder) {
  const tfFiles = snap.files.filter(isTerraform);
  if (!tfFiles.length) return;
  const byDir = new Map<string, string[]>();
  for (const f of tfFiles) byDir.set(dirOf(f), [...(byDir.get(dirOf(f)) ?? []), f]);
  for (const [dir, files] of byDir) {
    const g = infraGroup(b, dir || '.', 'tf', dir ? `${dir}/ (Terraform)` : 'Terraform');
    const blocks: { id: string; ref: string; body: string }[] = [];
    for (const f of files) {
      const text = snap.read(f).replace(/#[^\n]*|\/\/[^\n]*/g, '');
      const re = /^\s*(resource|data|module)\s+"([^"]+)"(?:\s+"([^"]+)")?\s*\{/gm;
      for (const m of text.matchAll(re)) {
        const [, kind, a, c] = m;
        const body = blockBody(text, m.index! + m[0].length - 1);
        const ref = kind === 'module' ? `module.${a}` : kind === 'data' ? `data.${a}.${c}` : `${a}.${c}`;
        const id = `infra:tf:${dir}:${ref}`;
        const source = kind === 'module' ? /source\s*=\s*"([^"]+)"/.exec(body)?.[1] : undefined;
        b.addNode({
          id,
          kind: 'resource',
          layer: 'infra',
          label: kind === 'module' ? `module ${a}` : `${c}`,
          parent: g,
          path: f,
          line: lineAt(snap.read(f), m.index!),
          hash: sha1(body),
          detail: kind === 'module' ? source : kind === 'data' ? `data ${a}` : a,
          tags: [kind],
          meta: { type: a, source },
        });
        blocks.push({ id, ref, body });
        if (source?.startsWith('.')) {
          const target = `infra:tf:${joinPosix(dir, source) || '.'}`;
          blocks.push({ id, ref: '', body: '' });
          (b as any)._tfModuleLinks ??= [];
          (b as any)._tfModuleLinks.push([id, target]);
        }
      }
    }
    const refs = new Map(blocks.filter((x) => x.ref).map((x) => [x.ref, x.id]));
    for (const blk of blocks) {
      if (!blk.body) continue;
      for (const m of blk.body.matchAll(/\b(module\.[\w-]+|data\.[\w-]+\.[\w-]+|[a-z][\w]*_[\w]+\.[\w-]+)\b/g)) {
        const t = refs.get(m[1]);
        if (t && t !== blk.id) b.addEdge('references', blk.id, t, 'infra');
      }
    }
  }
  for (const [from, groupId] of ((b as any)._tfModuleLinks ?? []) as [string, string][]) {
    if (b.nodes.has(groupId)) b.addEdge('references', from, groupId, 'infra', { label: 'module' });
  }
  delete (b as any)._tfModuleLinks;
}
