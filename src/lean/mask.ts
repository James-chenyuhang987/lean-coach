/** Mask comments and strings while preserving UTF-16 offsets, including nested Lean comments. */
export function maskSource(source: string): string {
  return maskTokens(source);
}

/** Keep literal contents when displaying source snippets. */
export function maskComments(source: string): string {
  return maskTokens(source, undefined, true);
}

export function maskTokens(source: string, literals?: string[], keepStrings = false): string {
  const chars = source.split(''); let depth = 0; let lineComment = false; let string = false;
  let stringStart = 0;
  for (let i = 0; i < source.length; i++) {
    const pair = source.slice(i, i + 2); const c = source[i];
    if (lineComment) { if (c === '\n') lineComment = false; else chars[i] = ' '; continue; }
    if (depth) {
      if (pair === '/-') { chars[i] = chars[i + 1] = ' '; depth++; i++; }
      else if (pair === '-/') { chars[i] = chars[i + 1] = ' '; depth--; i++; }
      else if (c !== '\n') chars[i] = ' ';
      continue;
    }
    if (string) {
      if (!keepStrings && c !== '\n') chars[i] = ' ';
      if (c === '\\') {
        if (i + 1 < source.length) {
          i++;
          if (!keepStrings) chars[i] = ' ';
        }
      } else if (c === '"') {
        string = false;
        literals?.push(source.slice(stringStart, i + 1));
      }
      continue;
    }
    if (pair === '--') { chars[i] = chars[i + 1] = ' '; i++; lineComment = true; }
    else if (pair === '/-') { chars[i] = chars[i + 1] = ' '; i++; depth = 1; }
    else if (c === '"') { chars[i] = literals || keepStrings ? '"' : ' '; string = true; stringStart = i; }
  }
  if (string) literals?.push(source.slice(stringStart));
  return chars.join('');
}
