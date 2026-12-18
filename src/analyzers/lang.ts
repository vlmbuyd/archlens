export const JS_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
export const SFC_EXT = /\.(vue|svelte|astro)$/;
export const JVM_EXT = /\.(java|kt|kts)$/;
export const PY_EXT = /\.py$/;

export const isCodeFile = (p: string) =>
  (JS_EXT.test(p) && !/\.d\.(m|c)?ts$/.test(p)) || SFC_EXT.test(p) || JVM_EXT.test(p) || PY_EXT.test(p);

export const isTestFile = (p: string) =>
  /(^|\/)(__tests__|__mocks__|tests?|spec|e2e|cypress|playwright)\//.test(p) ||
  /\.(test|spec|e2e|stories|story)\.[a-z]+$/.test(p) ||
  /(^|\/)src\/test\//.test(p) ||
  /(^|\/)test_[^/]+\.py$|_test\.py$/.test(p);

export const isConfigFile = (p: string) =>
  /(^|\/)[^/]*\.config\.(ts|js|mjs|cjs|mts)$/.test(p) || /(^|\/)(\.eslintrc|\.prettierrc|babel\.config)/.test(p);

/** SFC에서 <script> 안쪽만 꺼냅니다 */
export function scriptOf(path: string, text: string) {
  if (!SFC_EXT.test(path)) return text;
  if (path.endsWith('.astro')) {
    const m = /^---\n([\s\S]*?)\n---/.exec(text);
    return m ? m[1] : '';
  }
  const parts: string[] = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) parts.push(m[1]);
  return parts.join('\n');
}

/** 주석과 문자열을 비워 단어 검색이 엉뚱한 곳에 걸리지 않게 합니다 (길이는 그대로) */
export function stripCommentsAndStrings(text: string) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/"(?:\\.|[^"\\\n])*"/g, (m) => `"${' '.repeat(m.length - 2)}"`);
}

export const lineAt = (text: string, index: number) => {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
};
