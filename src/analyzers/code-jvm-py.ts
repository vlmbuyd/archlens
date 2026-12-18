import type { GraphBuilder } from '../builder';
import { fileId } from '../builder';
import type { Snapshot } from '../scan';
import { baseName, dirOf, joinPosix } from '../shared/fsutil';
import { packageNode } from './code-js';
import { JVM_EXT, PY_EXT, stripCommentsAndStrings } from './lang';

const JVM_STDLIB = /^(java|javax\.(annotation|crypto|net|security|sql|xml)|kotlin|kotlinx\.coroutines)\./;

function externalGroupOf(fqn: string) {
  const parts = fqn.split('.');
  const n = /^(org|com|io|net|dev|me|co|jakarta|javax)$/.test(parts[0]) ? 3 : 2;
  return parts.slice(0, Math.min(n, parts.length - 1)).join('.');
}

/** Java와 Kotlin: import 문과 같은 패키지 안에서 이름으로 부르는 관계 */
export function analyzeJvm(snap: Snapshot, b: GraphBuilder, codeFiles: Set<string>) {
  const files = [...codeFiles].filter((f) => JVM_EXT.test(f));
  if (!files.length) return;
  const typeIndex = new Map<string, string>(); // fqn -> file
  const pkgFiles = new Map<string, { file: string; types: string[] }[]>();
  const info = new Map<string, { pkg: string; text: string }>();
  for (const f of files) {
    const raw = snap.read(f);
    const text = stripCommentsAndStrings(raw);
    const pkg = /^\s*package\s+([\w.]+)/m.exec(text)?.[1] ?? '';
    const types = new Set<string>([baseName(f).replace(JVM_EXT, '')]);
    for (const m of text.matchAll(/\b(?:class|interface|enum|record|object|annotation\s+class)\s+([A-Z]\w*)/g)) types.add(m[1]);
    for (const t of types) typeIndex.set(pkg ? `${pkg}.${t}` : t, f);
    const list = pkgFiles.get(pkg) ?? [];
    list.push({ file: f, types: [...types] });
    pkgFiles.set(pkg, list);
    info.set(f, { pkg, text });
  }
  for (const f of files) {
    const { pkg, text } = info.get(f)!;
    const body = text.replace(/^\s*(package|import)\s[^\n]*$/gm, '');
    for (const m of text.matchAll(/^\s*import\s+(?:static\s+)?([\w.]+?)(\.\*)?\s*;?\s*$/gm)) {
      const fqn = m[1];
      if (m[2]) {
        for (const other of pkgFiles.get(fqn) ?? []) {
          if (other.types.some((t) => new RegExp(`\\b${t}\\b`).test(body))) b.addEdge('import', fileId(f), fileId(other.file), 'code');
        }
        if (!pkgFiles.has(fqn) && !JVM_STDLIB.test(`${fqn}.`)) b.addEdge('import', fileId(f), packageNode(b, externalGroupOf(`${fqn}.x`), 'jvm'), 'code');
        continue;
      }
      let target = typeIndex.get(fqn);
      if (!target) {
        // static import 이나 중첩 클래스: 뒤에서부터 잘라 봅니다
        const parts = fqn.split('.');
        for (let i = parts.length - 1; i > 1 && !target; i--) target = typeIndex.get(parts.slice(0, i).join('.'));
      }
      if (target) b.addEdge('import', fileId(f), fileId(target), 'code');
      else if (!JVM_STDLIB.test(fqn)) b.addEdge('import', fileId(f), packageNode(b, externalGroupOf(fqn), 'jvm'), 'code');
    }
    // 같은 패키지는 import 없이 이름만으로 씁니다
    for (const other of pkgFiles.get(pkg) ?? []) {
      if (other.file === f) continue;
      if (other.types.some((t) => new RegExp(`\\b${t}\\b`).test(body))) b.addEdge('import', fileId(f), fileId(other.file), 'code');
    }
  }
}

/** Python: import 와 from ... import */
export function analyzePython(snap: Snapshot, b: GraphBuilder, codeFiles: Set<string>) {
  const files = [...codeFiles].filter((f) => PY_EXT.test(f));
  if (!files.length) return;
  // 점으로 이은 모듈 이름의 모든 꼬리 -> 파일
  const bySuffix = new Map<string, string[]>();
  for (const f of files) {
    const mod = f.replace(/\.py$/, '').replace(/\/__init__$/, '').split('/');
    for (let i = 0; i < mod.length; i++) {
      const key = mod.slice(i).join('.');
      const list = bySuffix.get(key) ?? [];
      list.push(f);
      bySuffix.set(key, list);
    }
  }
  const pick = (mod: string) => {
    const list = bySuffix.get(mod);
    if (!list?.length) return undefined;
    return [...list].sort((a, c) => a.length - c.length)[0];
  };
  const fileSet = new Set(files);
  const relModule = (from: string, dots: number, mod: string) => {
    let dir = dirOf(from);
    for (let i = 1; i < dots; i++) dir = dirOf(dir);
    const base = joinPosix(dir, ...mod.split('.').filter(Boolean));
    return [`${base}.py`, `${base}/__init__.py`].find((c) => fileSet.has(c));
  };
  const STD = new Set(['os', 'sys', 're', 'json', 'typing', 'datetime', 'time', 'logging', 'pathlib', 'collections', 'itertools', 'functools', 'dataclasses', 'enum', 'abc', 'asyncio', 'uuid', 'math', 'random', 'subprocess', 'contextlib', 'copy', 'hashlib', 'base64', 'io', 'tempfile', 'shutil', 'argparse', 'unittest', 'inspect', 'traceback', 'decimal', 'string', 'textwrap', 'threading', 'queue', 'urllib', 'http', 'email', 'csv', 'pickle', 'secrets', 'socket', 'glob', 'warnings', 'operator', 'statistics', 'zoneinfo', '__future__']);
  for (const f of files) {
    const text = snap.read(f).replace(/#[^\n]*/g, '');
    const link = (target: string | undefined, mod: string) => {
      if (target) b.addEdge('import', fileId(f), fileId(target), 'code');
      else {
        const top = mod.split('.')[0];
        if (top && !STD.has(top)) b.addEdge('import', fileId(f), packageNode(b, top, 'pip'), 'code');
      }
    };
    for (const m of text.matchAll(/^\s*from\s+(\.*)([\w.]*)\s+import\s+\(?([\w\s,*]+)\)?/gm)) {
      const dots = m[1].length;
      const mod = m[2];
      const names = m[3].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      if (dots) {
        let any = false;
        for (const n of names) {
          const sub = relModule(f, dots, mod ? `${mod}.${n}` : n);
          if (sub) {
            any = true;
            b.addEdge('import', fileId(f), fileId(sub), 'code');
          }
        }
        if (!any) {
          const t = relModule(f, dots, mod);
          if (t) b.addEdge('import', fileId(f), fileId(t), 'code');
        }
        continue;
      }
      let any = false;
      for (const n of names) {
        const sub = pick(`${mod}.${n}`);
        if (sub) {
          any = true;
          b.addEdge('import', fileId(f), fileId(sub), 'code');
        }
      }
      if (!any) link(pick(mod), mod);
    }
    for (const m of text.matchAll(/^\s*import\s+([\w.]+(?:\s*,\s*[\w.]+)*)/gm)) {
      for (const mod of m[1].split(',').map((s) => s.trim())) link(pick(mod), mod);
    }
  }
}
