import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const starterImports = new Set(['import Mathlib', 'import Mathlib.Data.Nat.Basic']);

// Recognize whole, unchanged starter examples. A matching line in a comment,
// another theorem, or an edited proof is not a reliable demonstration.
function examples(text) {
  const lines = text.split(/\r?\n/);
  const result = [];
  if (text.includes('/-') || !lines.some(line => starterImports.has(line.trimEnd()))) return result;
  let current;
  for (const [i, raw] of lines.entries()) {
    const line = raw.trimEnd();
    if (!line || line.trimStart().startsWith('--')) continue;
    if (line.startsWith('example ')) {
      current = { header: line, body: [] };
      result.push(current);
    } else if (current && /^\s/.test(line)) {
      current.body.push({ text: line, line: i + 1 });
    } else if (!starterImports.has(line)) return [];
  }
  return result;
}

/** Find a remaining demo, creating a uniquely named copy only when needed. */
export async function prepareDemo(playground, mode = false) {
  const name = mode === 'debug' ? 'Debug' : mode === 'starter' ? '新手村' : mode === 'board' ? '逻辑与代数' : mode ? '生活化练习' : '演示';
  const template = await readFile(new URL(`./demos/${name}.lean`, import.meta.url), 'utf8');
  const lessons = examples(template).filter(lesson => lesson.body.length > 0);
  if (!lessons.length) throw new Error(`没有找到可用的${name}模板。`);
  for (let index = 0; ; index++) {
    let filename = name;
    if (index > 0) {
      if (mode && mode !== 'starter' && mode !== 'debug') filename += index === 1 ? '-演示' : `-演示-${index}`;
      else filename += `-${index + 1}`;
    }
    const file = path.join(playground, `${filename}.lean`);
    let source;
    try {
      source = await readFile(file, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try {
        await writeFile(file, template, { flag: 'wx' });
        source = template;
      } catch (createError) {
        if (createError.code !== 'EEXIST') throw createError;
        continue;
      }
    }
    const next = examples(source).find(item => lessons.some(lesson =>
      item.header === lesson.header && item.body.length === lesson.body.length &&
      item.body.every((row, i) => row.text === lesson.body[i].text)));
    if (next) {
      const focus = next.body.find(row => row.text.endsWith(' -- 演示起点')) ?? next.body[0];
      return { file, line: focus.line, copy: index > 0 };
    }
  }
}
