import type { AtRule, ChildNode, Comment, Container, Declaration, Root, Rule } from 'postcss';
import type { Layout } from '../types';
import { collapseWhitespace, spaceCombinators, splitTopLevel } from './scan';

type Block = Rule | AtRule;

const isBlock = (n: ChildNode): n is Block => n.type === 'rule' || (n.type === 'atrule' && n.nodes !== undefined);
const containsBlocks = (c: Container): boolean => (c.nodes ?? []).some(isBlock);

function lastNonCommentIndex(nodes: readonly ChildNode[]): number {
  for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].type !== 'comment') return i;
  return -1;
}

/**
 * Prints a PostCSS tree with the given layout. Only whitespace and optional semicolons
 * change: selectors, values and preludes keep their tokens (strings, escapes and
 * comments are copied verbatim).
 *
 * @param keepInlineComments print comments that sit inside selectors, values and preludes
 */
export function print(root: Root, layout: Layout, keepInlineComments = true): string {
  const printer = new Printer(layout, keepInlineComments);
  const body = layout.singleLine ? printer.inline(root, 0, false) : printer.list(root, 0);
  return body === '' ? '' : body + (layout.finalNewline ? '\n' : '');
}

class Printer {
  constructor(private readonly L: Layout, private readonly keepInlineComments: boolean) {}

  private ind(depth: number): string {
    return this.L.singleLine ? '' : this.L.indent.repeat(depth);
  }

  /** Expanded children: one node per line, with blank lines per the layout. */
  list(container: Container, depth: number): string {
    const nodes = container.nodes ?? [];
    const last = container.type === 'root' ? -1 : lastNonCommentIndex(nodes);
    let out = '';
    nodes.forEach((node, i) => {
      const text = this.node(node, depth, false, i === last);
      if (i === 0) out = this.ind(depth) + text;
      else if (this.isTrailingComment(node, nodes[i - 1])) out += ' ' + text;
      else out += '\n'.repeat(1 + this.blankLines(nodes[i - 1], nodes, i)) + this.ind(depth) + text;
    });
    return out;
  }

  /** Children on one line. Root-level declarations always keep their `;` (selection formatting). */
  inline(container: Container, depth: number, isBlockBody = true): string {
    const nodes = container.nodes ?? [];
    const last = isBlockBody ? lastNonCommentIndex(nodes) : -1;
    return nodes.map((n, i) => this.node(n, depth, true, i === last)).join(this.L.singleLine ? '' : ' ');
  }

  private node(n: ChildNode, depth: number, inline: boolean, isLast: boolean): string {
    switch (n.type) {
      case 'decl':
        return this.decl(n, depth, inline) + (isLast && !this.L.trailingSemicolon ? '' : ';');
      case 'rule':
        return this.selector(n, depth, inline) + this.block(n, depth, inline);
      case 'atrule':
        return this.atRule(n, depth, inline);
      case 'comment':
        return this.comment(n);
      default: {
        const unknown: never = n;
        throw new Error(`Unsupported node: ${(unknown as { type: string }).type}`);
      }
    }
  }

  private block(node: Block, depth: number, inline: boolean): string {
    const open = this.L.spaceBeforeBrace ? ' {' : '{';
    const kids = node.nodes ?? [];
    if (kids.length === 0) return open + '}';
    const style = containsBlocks(node) ? this.L.nestedBlocks : this.L.leafRules;
    if (inline || this.L.singleLine || style === 'inline') {
      const pad = this.L.singleLine ? '' : ' ';
      return open + pad + this.inline(node, depth + 1) + pad + '}';
    }
    return `${open}\n${this.list(node, depth + 1)}\n${this.ind(depth)}}`;
  }

  /** The source text of a selector/value/prelude including its comments, when they are kept. */
  private raw(node: ChildNode, key: 'selector' | 'value' | 'params', clean: string): string {
    const raw = (node.raws as Record<string, unknown>)[key] as { value?: string; raw?: string } | undefined;
    return this.keepInlineComments && raw?.value === clean && typeof raw.raw === 'string' ? raw.raw : clean;
  }

  private selector(rule: Rule, depth: number, inline: boolean): string {
    const parts = splitTopLevel(collapseWhitespace(this.raw(rule, 'selector', rule.selector)), ',')
      .map((p) => spaceCombinators(p.trim(), this.L.spaceAroundCombinators));
    if (this.L.selectorsOnSeparateLines && !inline && !this.L.singleLine) return parts.join(',\n' + this.ind(depth));
    return parts.join(this.L.spaceAfterColon ? ', ' : ',');
  }

  private decl(d: Declaration, depth: number, inline: boolean): string {
    // Legacy hacks such as `*zoom: 1` keep their prefix, which PostCSS stores in raws.before.
    const hack = (d.raws.before ?? '').replace(/\s+/g, '');
    const source = this.raw(d, 'value', d.value);
    let value: string;
    if (!inline && !this.L.singleLine && source.includes('\n')) {
      // A value written over several lines (grid-template-areas, long shadows) keeps its lines.
      value = splitTopLevel(source, '\n').map(collapseWhitespace).filter(Boolean).join('\n' + this.ind(depth + 1));
    } else {
      value = collapseWhitespace(source);
    }
    // An empty custom property needs its space: `--x: ;`.
    const colon = value === '' ? ': ' : this.L.spaceAfterColon ? ': ' : ':';
    const important = d.important ? (this.L.spaceAfterColon ? ' !important' : '!important') : '';
    return hack + d.prop + colon + value + important;
  }

  private atRule(a: AtRule, depth: number, inline: boolean): string {
    const params = collapseWhitespace(this.raw(a, 'params', a.params));
    let head = '@' + a.name;
    if (params !== '') head += !this.L.spaceAfterColon && params.startsWith('(') ? params : ' ' + params;
    return a.nodes === undefined ? head + ';' : head + this.block(a, depth, inline);
  }

  private comment(c: Comment): string {
    if (this.L.commentSpacing === 'padded') {
      // Keep `/*!` together: it marks a comment minifiers must preserve.
      return c.text.startsWith('!') ? `/*! ${c.text.slice(1).trim()} */` : `/* ${c.text} */`;
    }
    return `/*${c.raws.left ?? ' '}${c.text}${c.raws.right ?? ' '}*/`;
  }

  /** A comment written on the same line as a declaration is a note on it and stays there; after a rule it starts the next section. */
  private isTrailingComment(node: ChildNode, prev: ChildNode): boolean {
    const before = node.raws.before;
    return node.type === 'comment' && prev.type === 'decl' && typeof before === 'string' && before !== '' && !/[\r\n]/.test(before);
  }

  private isSection(n: ChildNode): boolean {
    return isBlock(n) && containsBlocks(n) && this.L.nestedBlocks === 'expanded';
  }

  private blankLines(prev: ChildNode, nodes: readonly ChildNode[], i: number): number {
    if (prev.type === 'comment') return 0; // a comment belongs to what follows it
    const base = this.blankLinesBefore(prev, nodes, i);
    return this.L.blankLineBeforeComments && nodes[i].type === 'comment' && prev.type !== 'decl' ? Math.max(base, 1) : base;
  }

  private blankLinesBefore(prev: ChildNode, nodes: readonly ChildNode[], i: number): number {
    let j = i;
    while (j < nodes.length - 1 && nodes[j].type === 'comment') j++;
    const next = nodes[j];
    if (prev.type === 'decl' || next.type === 'decl') return 0;
    if (!isBlock(prev) && !isBlock(next)) return 0; // consecutive @import/@use statements
    return this.isSection(prev) || this.isSection(next) ? this.L.blankLinesAroundBlocks : this.L.blankLinesBetweenRules;
  }
}
