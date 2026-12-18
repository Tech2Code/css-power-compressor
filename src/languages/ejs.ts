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

/** Every EJS tag of `before`, unchanged and in order, must be in `output`. */
export function assertSameEjsTags(before: readonly EjsTag[], output: string): void {
  const after = ejsTags(output);
  if (after.length !== before.length || after.some((t, i) => t.text !== before[i].text)) throw new Error('Processing would change, move or drop an EJS tag.');
}

const endTags = (html: string): string => (html.match(/<\/[a-zA-Z][\w:-]*/g) ?? []).map((t) => t.toLowerCase()).sort().join(' ');

/**
 * A formatter that closes elements it finds open (`<p>a<p>b`, or a `<div>` opened in both branches
 * of an `<% if %>`) changes what a template outputs, so formatting must not add end tags.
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
export function setAsideEjsElements(source: string): { html: string; restore(output: string): string } {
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
