import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { DICTS } from '../i18n';
import { AUTH_SESSION_STALE_MESSAGE } from '../errors';
import { BACKEND_ERROR_MESSAGES } from './backendErrorMessages';

/**
 * i18n 完整性静态检查：界面调用点的动态/静态键、动态标签表、后端错误文案与
 * 前端 mock 抛出的错误文案，都必须在 en/ja 字典里有译文，缺失会回退中文。
 */
const SOURCE_FILES = import.meta.glob(
  ['../../**/*.{ts,tsx}', '!../../**/__tests__/**', '!../../**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const EN = new Set(Object.keys(DICTS.en));
const JA = new Set(Object.keys(DICTS.ja));

/** import.meta.glob 的键是相对测试文件的路径，统一规整成 src/ 下的完整路径。 */
function canonicalPath(key: string): string {
  const parts = [...'src/lib/__tests__'.split('/'), ...key.split('/')];
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

const SOURCES = new Map<string, { path: string; text: string }>(
  Object.entries(SOURCE_FILES).map(([key, text]) => {
    const path = canonicalPath(key);
    return [path, { path, text }];
  }),
);

function parse(path: string, text: string): ts.SourceFile {
  return ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function findSource(suffix: string): string {
  const entry = [...SOURCES.entries()].find(([path]) => path.endsWith(suffix));
  if (!entry) throw new Error(`source not found: ${suffix}`);
  return entry[1].text;
}

/** 收集表达式里的字符串字面量，覆盖三元、||、??、&& 等常见写法。 */
function collectLiterals(expr: ts.Expression | undefined, out: string[]): void {
  if (!expr) return;
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    out.push(expr.text);
    return;
  }
  if (
    ts.isParenthesizedExpression(expr) ||
    ts.isAsExpression(expr) ||
    ts.isSatisfiesExpression(expr) ||
    ts.isNonNullExpression(expr)
  ) {
    collectLiterals(expr.expression, out);
    return;
  }
  if (ts.isConditionalExpression(expr)) {
    collectLiterals(expr.whenTrue, out);
    collectLiterals(expr.whenFalse, out);
    return;
  }
  if (
    ts.isBinaryExpression(expr) &&
    [
      ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.QuestionQuestionToken,
      ts.SyntaxKind.AmpersandAmpersandToken,
    ].includes(expr.operatorToken.kind)
  ) {
    collectLiterals(expr.left, out);
    collectLiterals(expr.right, out);
  }
}

/** 扫描源码里 t() / localize() / localizeVars() / translate() 的字面量键。 */
function collectCallSiteKeys(): Map<string, Set<string>> {
  const keys = new Map<string, Set<string>>();
  for (const [path, { text }] of SOURCES) {
    if (path.endsWith('/lib/i18n.ts')) continue;
    const sf = parse(path, text);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        let arg: ts.Expression | undefined;
        if (name === 't' || name === 'localize' || name === 'localizeVars') arg = node.arguments[0];
        else if (name === 'translate') arg = node.arguments[1];
        if (arg) {
          const literals: string[] = [];
          collectLiterals(arg, literals);
          for (const key of literals) {
            const files = keys.get(key) ?? new Set<string>();
            files.add(path);
            keys.set(key, files);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return keys;
}

/** 提取指定变量里对象/数组的字符串值（可按属性名过滤，如 label/title/hint）。 */
function collectVariableStrings(
  text: string,
  varNames: string[],
  propNames?: string[],
): string[] {
  const sf = parse('dynamic.ts', text);
  const out: string[] = [];
  const walk = (node: ts.Expression): void => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const propName =
          ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
        const init = prop.initializer;
        if (
          (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) &&
          (!propNames || (propName !== null && propNames.includes(propName)))
        ) {
          out.push(init.text);
        } else {
          walk(init);
        }
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements) walk(element);
    } else if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node)
    ) {
      walk(node.expression);
    }
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      varNames.includes(node.name.text) &&
      node.initializer
    ) {
      walk(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** 提取 JSX 属性（如 ErrorPages 的 title/hint）里的字符串字面量。 */
function collectJsxAttributeStrings(text: string, attrNames: string[]): string[] {
  const sf = parse('jsx.tsx', text);
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isJsxAttribute(node) &&
      ts.isIdentifier(node.name) &&
      attrNames.includes(node.name.text) &&
      node.initializer
    ) {
      if (ts.isStringLiteral(node.initializer)) out.push(node.initializer.text);
      else if (ts.isJsxExpression(node.initializer)) {
        collectLiterals(node.initializer.expression, out);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** 提取 mock.ts 中 new ApiError(status, message, ...) 的字面量 message。 */
function collectMockErrorMessages(): string[] {
  const sf = parse('mock.ts', findSource('/lib/mock.ts'));
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isNewExpression(node) &&
      node.expression.getText(sf) === 'ApiError' &&
      node.arguments
    ) {
      collectLiterals(node.arguments[1], out);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function missingKeys(keys: Iterable<string>): string[] {
  return [...new Set(keys)].filter((key) => !EN.has(key) || !JA.has(key));
}

describe('i18n completeness', () => {
  it('keeps en and ja dictionaries in sync', () => {
    expect([...EN].filter((key) => !JA.has(key))).toEqual([]);
    expect([...JA].filter((key) => !EN.has(key))).toEqual([]);
  });

  it('covers every literal key passed to t()/localize()/translate()', () => {
    const missing: string[] = [];
    for (const [key, files] of collectCallSiteKeys()) {
      if (!EN.has(key) || !JA.has(key)) missing.push(`${key} (${[...files].join(', ')})`);
    }
    expect(missing).toEqual([]);
  });

  it('covers keys supplied from dynamic label tables', () => {
    const keys = [
      ...collectVariableStrings(findSource('/pages/AdminUsersPage.tsx'), ['STATUS_LABEL']),
      ...collectVariableStrings(findSource('/lib/jobLabels.ts'), ['JOB_TYPE_LABELS']),
      ...collectVariableStrings(findSource('/lib/mermaidTemplates.ts'), ['MERMAID_TEMPLATES'], [
        'label',
      ]),
      ...collectVariableStrings(findSource('/features/note/EditorToolbar.tsx'), [
        'HEADING_OPTIONS',
      ], ['label']),
      ...collectVariableStrings(findSource('/features/note/MindMapToolbar.tsx'), ['SHAPES'], [
        'label',
      ]),
      ...collectVariableStrings(findSource('/features/note/PublicShareDialog.tsx'), ['DURATIONS'], [
        'label',
      ]),
      ...collectVariableStrings(findSource('/features/note/EmbedDialog.tsx'), ['KIND_META'], [
        'title',
        'label',
        'hint',
      ]),
      ...collectVariableStrings(findSource('/lib/mindmap.ts'), [
        'MINDMAP_LAYOUTS',
        'MINDMAP_THEMES',
      ], ['label']),
      ...collectJsxAttributeStrings(findSource('/pages/ErrorPages.tsx'), ['title', 'hint']),
    ];
    expect(keys.length).toBeGreaterThan(0);
    expect(missingKeys(keys)).toEqual([]);
  });

  it('covers every backend error message', () => {
    expect(BACKEND_ERROR_MESSAGES.length).toBeGreaterThan(0);
    expect(missingKeys(BACKEND_ERROR_MESSAGES)).toEqual([]);
  });

  it('keeps the 401 session-stale literal in the backend list', () => {
    expect(BACKEND_ERROR_MESSAGES).toContain(AUTH_SESSION_STALE_MESSAGE);
    expect(EN.has(AUTH_SESSION_STALE_MESSAGE)).toBe(true);
    expect(JA.has(AUTH_SESSION_STALE_MESSAGE)).toBe(true);
  });

  it('covers literal ApiError messages thrown by mock', () => {
    const keys = collectMockErrorMessages();
    expect(keys.length).toBeGreaterThan(0);
    expect(missingKeys(keys)).toEqual([]);
  });
});
