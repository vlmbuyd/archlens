#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { exportCanvas, exportHtml } from './export';
import { buildModel, summaryMarkdown, type BuildOptions } from './index';
import { packageRoot } from './paths';
import { factsOf } from './notes';
import { serve } from './server';
import type { Layer } from './shared/model';

const HELP = `archlens: 저장소의 코드, API, 인프라 설계도를 그리고 main 대비 변경을 함께 보여 줍니다

사용법
  archlens [폴더]                 뷰어를 엽니다. 파일을 저장하면 다시 그립니다
  archlens summary [폴더]         변경 요약을 마크다운으로 출력합니다
  archlens facts [폴더]           Claude가 설명을 쓸 때 볼 사실 목록을 JSON 으로 출력합니다
                                  (설명은 .archlens/notes.json 에 쓰면 뷰어에 바로 보입니다)
  archlens export [폴더] -o 파일  .html  .json  .canvas(atlas, Obsidian)  .md 로 저장합니다
  archlens install-skill          Claude Code 스킬을 ~/.claude/skills/archlens 에 설치합니다
                                  (--project 를 붙이면 지금 폴더의 .claude/skills 에)

옵션
  --base <ref>        비교 기준 (기본: main 과 갈라진 지점, main 위라면 마지막 커밋)
  --head <ref>        비교 대상 (기본: 지금 작업 트리)
  --no-diff           비교하지 않고 전체 설계만
  --layers <목록>     code,api,infra 중 고르기
  --port <번호>       뷰어 포트 (기본 4317, 쓰는 중이면 다음 번호)
  --host <주소>       기본 127.0.0.1
  --no-open           브라우저를 열지 않음
  --no-watch          파일 변경을 지켜보지 않음
  --json              summary 에서 모델 JSON 을 출력
`;

function parse(argv: string[]) {
  const flags: Record<string, string | boolean> = {};
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o') flags.out = argv[++i];
    else if (a === '-h') flags.help = true;
    else if (a.startsWith('--no-')) flags[a.slice(5)] = false;
    else if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      const takesValue = ['base', 'head', 'layers', 'port', 'host', 'out'].includes(k);
      flags[k] = v ?? (takesValue ? argv[++i] : true);
    } else pos.push(a);
  }
  return { flags, pos };
}

function buildOpts(root: string, flags: Record<string, string | boolean>): BuildOptions {
  return {
    root,
    base: flags.diff === false ? false : typeof flags.base === 'string' ? flags.base : undefined,
    head: typeof flags.head === 'string' ? flags.head : undefined,
    layers: typeof flags.layers === 'string' ? (flags.layers.split(',').map((s) => s.trim()) as Layer[]) : undefined,
  };
}

function installSkill(project: boolean) {
  const src = join(packageRoot(), 'skills', 'archlens');
  const dest = project ? resolve('.claude/skills/archlens') : join(homedir(), '.claude', 'skills', 'archlens');
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
  console.log(`스킬을 설치했습니다: ${dest}`);
  console.log('Claude Code 에서 "설계도 보여줘" 라고 하면 이 스킬이 archlens 를 실행합니다.');
}

async function main() {
  const [cmd0, ...rest] = process.argv.slice(2);
  const commands = ['summary', 'facts', 'export', 'install-skill', 'view', 'help'];
  const cmd = commands.includes(cmd0) ? cmd0 : 'view';
  const { flags, pos } = parse(commands.includes(cmd0) ? rest : process.argv.slice(2));
  if (flags.help || cmd === 'help') return void console.log(HELP);
  if (flags.version) return void console.log(JSON.parse(readFileSync(join(packageRoot(), 'package.json'), 'utf8')).version);
  const root = resolve(pos[0] ?? '.');
  if (cmd !== 'install-skill' && !existsSync(root)) throw new Error(`폴더가 없습니다: ${root}`);

  if (cmd === 'install-skill') return installSkill(!!flags.project);

  if (cmd === 'summary') {
    const model = buildModel(buildOpts(root, flags));
    console.log(flags.json ? JSON.stringify(model, null, 2) : summaryMarkdown(model));
    return;
  }

  if (cmd === 'facts') {
    const model = buildModel({ ...buildOpts(root, flags), base: false });
    console.log(JSON.stringify(factsOf(model), null, 2));
    return;
  }

  if (cmd === 'export') {
    const out = typeof flags.out === 'string' ? flags.out : 'archlens.html';
    const model = buildModel(buildOpts(root, flags));
    const ext = extname(out).toLowerCase();
    const body = ext === '.json' ? JSON.stringify(model, null, 2) : ext === '.md' ? summaryMarkdown(model) : ext === '.canvas' ? await exportCanvas(model) : exportHtml(model);
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(out, body);
    console.log(`저장했습니다: ${resolve(out)}`);
    return;
  }

  const t0 = Date.now();
  const opts = buildOpts(root, flags);
  const s = await serve({
    ...opts,
    port: typeof flags.port === 'string' ? Number(flags.port) : undefined,
    host: typeof flags.host === 'string' ? flags.host : undefined,
    open: flags.open !== false,
    watch: flags.watch !== false,
  });
  console.log(`archlens 뷰어: ${s.url}  (${Date.now() - t0}ms)`);
  if (flags.watch !== false) console.log('파일을 저장하면 설계도를 다시 그립니다. 끝내려면 Ctrl+C');
  const stop = () => {
    s.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(`archlens: ${(e as Error).message}`);
  process.exit(1);
});
