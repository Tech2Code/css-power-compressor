import { ParseError } from '../errors';

export interface EjsTag {
  text: string;
  start: number;
}

function location(source: string, offset: number): [number, number] {
  const before = source.slice(0, offset);
  return [before.split('\n').length, offset - before.lastIndexOf('\n')];
}

/** EJS tags (`<%`, `<%_`, `<%=`, `<%-`, `<%#` … `%>`) in order. `<%%` is a literal `<%`. Throws on an unclosed tag. */
export function ejsTags(source: string): EjsTag[] {
  const tags: EjsTag[] = [];
  let at = 0;
  for (;;) {
    const start = source.indexOf('<%', at);
    if (start === -1) return tags;
    if (source[start + 2] === '%') {
      at = start + 3;
      continue;
    }
    const end = source.indexOf('%>', start + 2);
    if (end === -1) throw new ParseError('EJS tag "<%" is never closed with "%>"', ...location(source, start));
    tags.push({ text: source.slice(start, end + 2), start });
    at = end + 2;
  }
}

const last = (text: string, pattern: RegExp): number => {
  let index = -1;
  for (const m of text.matchAll(pattern)) index = m.index;
  return index;
};

export interface Protected {
  html: string;
  restore(formatted: string): string;
}

/**
 * Replaces each EJS tag with a placeholder Prettier can format as HTML: a comment for control
 * tags (`<% if … %>`) in text, a plain word for output tags and for tags inside a start tag or an
 * HTML comment (a comment placeholder there would end the comment early).
 * Run setAsideEjsElements() first: EJS inside <script>/<style> is not handled here.
 * restore() refuses unless every placeholder survived exactly once, in order.
 */
export function protectEjs(source: string): Protected {
  const tags = ejsTags(source);
  let prefix = 'ejsph';
  while (source.includes(prefix)) prefix += 'x';
  const placeholders: string[] = [];
  let html = '';
  let at = 0;
  let inStartTag = false;
  let inComment = false;
  tags.forEach((tag, i) => {
    // The HTML state at this tag follows from the text since the previous tag.
    const segment = source.slice(at, tag.start);
    const lt = last(segment, /<[a-zA-Z]/g);
    const gt = segment.lastIndexOf('>');
    if (lt > gt) inStartTag = true;
    else if (gt > lt) inStartTag = false;
    const commentOpen = segment.lastIndexOf('<!--');
    const commentClose = segment.lastIndexOf('-->');
    if (commentOpen > commentClose) inComment = true;
    else if (commentClose > commentOpen) inComment = false;
    const word = `${prefix}${i}x`;
    const control = !/^<%[=-]/.test(tag.text);
    const placeholder = control && !inStartTag && !inComment ? `<!--${word}-->` : word;
    placeholders.push(placeholder);
    html += segment + placeholder;
    at = tag.start + tag.text.length;
  });
  html += source.slice(at);
  const pattern = new RegExp(`(?:<!--)?${prefix}\\d+x(?:-->)?`, 'g');
  return {
    html,
    restore(formatted: string): string {
      const found = formatted.match(pattern) ?? [];
      if (found.length !== placeholders.length || found.some((p, i) => p !== placeholders[i])) {
        throw new Error('Formatting would move or drop an EJS tag.');
      }
      let i = 0;
      return formatted.replace(pattern, () => tags[i++].text);
    },
  };
}

const endTags = (html: string): string => (html.match(/<\/[a-zA-Z][\w:-]*/g) ?? []).map((t) => t.toLowerCase()).sort().join(' ');

/**
 * Prettier closes elements it finds open (`<p>a<p>b`, or a `<div>` opened in both branches of
 * an `<% if %>`). In a template that changes the output, so formatting must not add end tags.
 */
export function assertSameEndTags(before: string, after: string): void {
  if (endTags(before) !== endTags(after)) {
    throw new Error('This template opens and closes some elements in different EJS branches (or leaves them open), and formatting would add closing tags.');
  }
}

/**
 * Swaps each <script>/<style> element that contains EJS for a `<%#…%>` tag, so formatters and
 * minifiers keep it exactly as written: they re-indent or join its lines, which can break the
 * script (`var a = <%= x %>⏎let b`) or change a multi-line string in it.
 */
export function setAsideEjsElements(source: string): Protected {
  const kept: string[] = [];
  let prefix = 'ejskeep';
  while (source.includes(prefix)) prefix += 'x';
  const html = source.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (element) => (element.includes('<%') ? `<%#${prefix}${kept.push(element) - 1}%>` : element));
  const pattern = new RegExp(`<%#${prefix}(\\d+)%>`, 'g');
  return {
    html,
    restore(output: string): string {
      const found = [...output.matchAll(pattern)].map((m) => Number(m[1]));
      if (found.length !== kept.length || found.some((n, i) => n !== i)) throw new Error('Processing would move or drop a <script> or <style> element that contains EJS.');
      return output.replace(pattern, (_m, i: string) => kept[Number(i)]);
    },
  };
}
