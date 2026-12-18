import { spawn } from 'node:child_process';
import { existsSync, readFileSync, watch } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { buildModel, type BuildOptions } from './index';
import type { Model } from './shared/model';
import { viewerDir } from './paths';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const IGNORE = /(^|[/\\])(\.git|node_modules|dist|build|out|\.next|\.turbo|coverage|target|\.gradle|\.idea|\.archlens|__pycache__)([/\\]|$)/;

export interface ServeOptions extends BuildOptions {
  port?: number;
  host?: string;
  open?: boolean;
  watch?: boolean;
  log?: (msg: string) => void;
}

export function openBrowser(url: string) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* 브라우저를 못 열어도 주소는 출력합니다 */
  }
}

export async function serve(opts: ServeOptions): Promise<{ url: string; close(): void }> {
  const log = opts.log ?? ((m: string) => console.log(m));
  const dir = viewerDir();
  if (!existsSync(join(dir, 'index.html'))) throw new Error(`뷰어 파일이 없습니다: ${dir}. 먼저 npm run build 를 실행하세요.`);
  let model: Model = buildModel(opts);
  let json = JSON.stringify(model);
  const clients = new Set<ServerResponse>();
  const send = (event: string) => {
    for (const c of clients) c.write(`event: ${event}\ndata: ${Date.now()}\n\n`);
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/api/model') {
      res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
      res.end(json);
      return;
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = normalize(join(dir, rel));
    if (!file.startsWith(resolve(dir) + sep) || !existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });

  const host = opts.host ?? '127.0.0.1';
  let port = opts.port ?? 4317;
  for (let tries = 0; ; tries++) {
    try {
      await new Promise<void>((ok, fail) => {
        server.once('error', fail);
        server.listen(port, host, () => {
          server.off('error', fail);
          ok();
        });
      });
      break;
    } catch (e: any) {
      if (e?.code !== 'EADDRINUSE' || tries > 20 || opts.port) throw e;
      port++;
    }
  }
  const url = `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}/`;

  let watcher: ReturnType<typeof watch> | undefined;
  if (opts.watch !== false) {
    let timer: NodeJS.Timeout | undefined;
    let running = false;
    let again = false;
    const rebuild = () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      send('building');
      setImmediate(() => {
        const t0 = Date.now();
        try {
          model = buildModel(opts);
          json = JSON.stringify(model);
          const s = model.diff?.summary;
          log(`  다시 그렸습니다 (${Date.now() - t0}ms)${s ? `  추가 ${s.nodes.added}, 변경 ${s.nodes.changed}, 삭제 ${s.nodes.removed}` : ''}`);
        } catch (e) {
          log(`  다시 읽지 못했습니다: ${(e as Error).message}`);
        }
        send('model');
        running = false;
        if (again) {
          again = false;
          rebuild();
        }
      });
    };
    try {
      watcher = watch(resolve(opts.root), { recursive: true }, (_ev, name) => {
        if (!name || (IGNORE.test(String(name)) && !/\.archlens[/\\]notes\.json$/.test(String(name)))) return;
        clearTimeout(timer);
        timer = setTimeout(rebuild, 400);
      });
    } catch {
      log('  이 환경에서는 파일 변경 지켜보기를 쓸 수 없어 고정 화면으로 엽니다');
    }
  }

  if (opts.open !== false) openBrowser(url);
  return {
    url,
    close() {
      watcher?.close();
      for (const c of clients) c.end();
      server.close();
    },
  };
}
