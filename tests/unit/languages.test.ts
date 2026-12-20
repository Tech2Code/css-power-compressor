import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { render as renderEjs } from 'ejs';
import { isParseError } from '../../src/errors';
import { ejsTags } from '../../src/languages/ejs';
import { embeddedAt, indentOutside, tagSignature } from '../../src/languages/text';
import { restoreCssTokens, SafetyError } from '../../src/languages/verify';
import { assertJsonSelection, assertWholeStatements, widenToStatements, formatCode, formatLines, languageFor, minifyCode, prettierFixedPoint, type CodeFormatOptions } from '../../src/languages';
import { redactForLog } from '../../src/errors';

const opts: CodeFormatOptions = { tabWidth: 2, useTabs: false };
const located = (line: number) => (e: unknown) => isParseError(e) && e.line === line;

describe('languages', () => {
  describe('languageFor', () => {
    it('maps VS Code ids and treats any *.ejs file as EJS', () => {
      assert.equal(languageFor('typescriptreact', 'a.tsx'), 'typescriptreact');
      assert.equal(languageFor('html', '/views/index.ejs'), 'ejs');
      assert.equal(languageFor('plaintext', 'C:\\v\\page.EJS'), 'ejs');
      assert.equal(languageFor('css', 'a.css'), undefined);
      assert.equal(languageFor('toString', 'x'), undefined);
    });
  });

  describe('format', () => {
    it('formats a page whose <script> does not parse, keeping that script exactly as written', async () => {
      const script = '\n    var a = {{ user.name }};\n  if(a){go()}\n';
      const page = `<div><p>x</p></div>\n<script>${script}</script>\n<script>let b=1</script>\n`;
      const out = await formatCode(page, 'html', opts);
      assert.ok(out.includes(`<script>${script}</script>`), out);
      assert.ok(out.includes('let b = 1'), 'a script that parses is still formatted');
      assert.ok(/<div>\n\s+<p>x<\/p>\n<\/div>/.test(out), 'the rest of the page is formatted');
    });

    const cases: [Parameters<typeof formatCode>[1], string, string][] = [
      ['javascript', 'const a={b:1}\nfunction f(x){return x+1}', 'const a = { b: 1 };\nfunction f(x) {\n  return x + 1;\n}\n'],
      ['javascriptreact', 'const A=()=><div className="x">{a}</div>', 'const A = () => <div className="x">{a}</div>;\n'],
      ['typescript', 'let a:number=1;interface I{a:string}', 'let a: number = 1;\ninterface I {\n  a: string;\n}\n'],
      ['typescriptreact', 'const A=(p:{a:string})=><b>{p.a}</b>', 'const A = (p: { a: string }) => <b>{p.a}</b>;\n'],
      ['scss', '$c:red;.a{.b{color:$c}}', '$c: red;\n.a {\n  .b {\n    color: $c;\n  }\n}\n'],
      ['less', '@c:red;.a{.b{color:@c}}', '@c: red;\n.a {\n  .b {\n    color: @c;\n  }\n}\n'],
      ['json', '{"a":1,"b":[1,2]}', '{ "a": 1, "b": [1, 2] }\n'],
      ['jsonc', '{\n// c\n"a":1}', '{\n  // c\n  "a": 1\n}\n'],
      ['yaml', 'a:   1\nb:\n    - x', 'a: 1\nb:\n  - x\n'],
      ['markdown', '# T\n*  a\n*  b', '# T\n\n- a\n- b\n'],
      ['html', '<div><p>hi</p></div>', '<div>\n  <p>hi</p>\n</div>\n'],
    ];
    for (const [language, input, expected] of cases) {
      it(language, async () => assert.equal(await formatCode(input, language, opts), expected));
    }

    it('HTML never wraps text or splits a tag across lines (regression: words broke onto new lines)', async () => {
      const text = 'This is a fairly long paragraph of text with <b>bold words</b> and <a href="/x">a link inside</a> that goes well past eighty characters.';
      const out = await formatCode(`<div class="card"><p>${text}</p><span>short</span><span>next</span></div>`, 'html', { ...opts, printWidth: 40 });
      assert.ok(out.includes(`<p>${text}</p>`), out);
      assert.ok(out.includes('<span>short</span><span>next</span>'), 'glued inline elements stay glued');
      assert.doesNotMatch(out, /<\/\w+\n\s*>/, 'no `</b` + newline + `>`');
    });

    it('HTML keeps <pre> and <textarea> text and formats <style> and <script> without a trailing blank line', async () => {
      const out = await formatCode('<div><pre>  a\n   b</pre><textarea> x\n  y</textarea><style>.a{color:red}</style><script>var a=1</script></div>', 'html', opts);
      assert.ok(out.includes('<pre>  a\n   b</pre>') && out.includes('<textarea> x\n  y</textarea>'), out);
      assert.ok(out.includes('  <style>\n    .a {\n      color: red\n    }\n  </style>\n  <script>\n    var a = 1\n  </script>\n'), out);
    });

    it('HTML joins text written over several lines and drops blank lines between elements; scripts keep one', async () => {
      const src = '<main>\n<p>This paragraph\n   was written\n      across lines.</p>\n\n\n<p>c</p>\n<script>\nvar a = 1;\n\n\nfunction f(){}\n</script>\n</main>\n';
      assert.equal(await formatCode(src, 'html', opts), '<main>\n  <p>This paragraph was written across lines.</p>\n  <p>c</p>\n  <script>\n    var a = 1;\n\n    function f() {}\n  </script>\n</main>\n');
    });

    it('joins text in every text element (div, span, li, h1, a, button, td)', async () => {
      const src = '<div>Some text\n   continues <span>inline\n  span</span>\n and more.</div>\n<li>item\n text</li>\n<h1>Title\n here</h1>\n<a href="#">link\n text</a>\n<button>Click\n me</button>\n<table><tr><td>cell\n text</td></tr></table>\n';
      const out = await formatCode(src, 'html', opts);
      for (const line of ['<div>Some text continues <span>inline span</span> and more.</div>', '<li>item text</li>', '<h1>Title here</h1>', '<a href="#">link text</a>', '<button>Click me</button>', '<td>cell text</td>']) assert.ok(out.includes(line), `${line}\n---\n${out}`);
    });

    it('keeps elements that CSS makes whitespace-sensitive, from an inline style or a <style> class, nested too', async () => {
      const poem = '<div class="poem">Line one\n   Line two<div class="poem">inner\n x</div>\n</div>';
      const wrap = '<p style="white-space: pre-wrap">  a\n    b</p>';
      const span = '<span style=\'white-space:pre\'>x\n  y</span>';
      const out = await formatCode(`<style>.other, .poem { color: red; white-space: pre-line }</style>\n${poem}\n${wrap}\n<p>in ${span} out\n text</p>\n`, 'html', opts);
      assert.ok(out.includes(poem) && out.includes(wrap) && out.includes(`<p>in ${span} out text</p>`), out);
    });

    it('keeps each element and comment on its own line (whitespace alone between tags becomes one line break)', async () => {
      const out = await formatCode('<table><tr><td>a</td></tr></table>\n<button>b</button>\n\n\n<!-- note -->\n<p>c</p>\n', 'html', opts);
      assert.equal(out, '<table>\n  <tr>\n    <td>a</td>\n  </tr>\n</table>\n<button>b</button>\n<!-- note -->\n<p>c</p>\n');
    });

    it('never joins inside a tag, a comment or an attribute value', async () => {
      const src = '<p title="multi\nline" data-x=\'a\n b\'>t\n x</p>\n<!-- a\n   comment -->\n';
      const out = await formatCode(src, 'html', opts);
      assert.ok(out.includes('<p title="multi\nline" data-x=\'a\n b\'>t x</p>') && out.includes('<!-- a\n   comment -->'), out);
    });

    it('leaves <pre> and <textarea> lines alone by default, and joins them with joinPreformattedLines', async () => {
      const src = '<div>\n<pre>  this   spacing\n     must stay</pre>\n<textarea>\n  keep\n  this too</textarea>\n</div>\n';
      const kept = await formatCode(src, 'html', opts);
      assert.ok(kept.includes('<pre>  this   spacing\n     must stay</pre>') && kept.includes('<textarea>\n  keep\n  this too</textarea>'), kept);
      const joined = await formatCode(src, 'html', { ...opts, joinPreformattedLines: true });
      assert.ok(joined.includes('<pre>  this   spacing must stay</pre>') && joined.includes('<textarea>  keep this too</textarea>'), joined);
    });

    it('joinPreformattedLines also joins elements whose CSS is white-space: pre…, keeping their spaces (regression: they stayed on several lines)', async () => {
      const src = '<style>.poem{white-space:pre-line}</style>\n<div class="poem">Roses,\n   violets</div>\n<p>a <span style="white-space:pre">x  y\n  z</span></p>\n';
      const kept = await formatCode(src, 'html', opts);
      assert.ok(kept.includes('<div class="poem">Roses,\n   violets</div>') && kept.includes('x  y\n  z'), kept);
      const joined = await formatCode(src, 'html', { ...opts, joinPreformattedLines: true });
      assert.ok(joined.includes('<div class="poem">Roses, violets</div>') && joined.includes('<span style="white-space:pre">x  y z</span>'), joined);
      assert.ok((await formatCode('<div class="poem">a <%= b %>\n  c</div>\n<style>.poem{white-space:pre}</style>\n', 'ejs', { ...opts, joinPreformattedLines: true })).includes('<div class="poem">a <%= b %> c</div>'));
    });

    it('joinPreformattedLines keeps EJS tags inside <pre> exactly, even multi-line ones', async () => {
      const tag = '<% if (a) {\n  b() } %>';
      const out = await formatCode(`<pre>one\n  ${tag}\n two <%= x %></pre>\n`, 'ejs', { ...opts, joinPreformattedLines: true });
      assert.ok(out.includes(`<pre>one ${tag} two <%= x %></pre>`), out);
    });

    it('is not passed to Prettier for other languages', async () => {
      assert.equal(await formatCode('const a=1', 'javascript', { ...opts, joinPreformattedLines: true }), 'const a = 1;\n');
    });

    it('follows tabs, print width and quote options', async () => {
      assert.equal(await formatCode('function f(){return "a"}', 'javascript', { ...opts, useTabs: true, singleQuote: true, semi: false }), "function f() {\n\treturn 'a'\n}\n");
    });

    it('keeps JSON numbers beyond double precision as written', async () => {
      assert.match(await formatCode('{"n":12345678901234567890}', 'json', opts), /12345678901234567890/);
    });

    it('reports syntax errors with their line', async () => {
      await assert.rejects(formatCode('const a = 1;\nconst = ;', 'javascript', opts), located(2));
      await assert.rejects(formatCode('a: 1\n b: 2\n', 'yaml', opts), isParseError);
    });
  });

  describe('EJS format', () => {
    const ejs = [
      '<ul class="<%= cls %>">',
      '<% items.forEach(function(item){ %>',
      '<li <%= item.on ? "class=on" : "" %>><%- item.html %></li>',
      '<% }) %>',
      '</ul>',
      '<%# a comment %>',
      '<script>var data = <%- JSON.stringify(data) %>;</script>',
      '<p>100<%% literal</p>',
    ].join('\n');

    it('keeps every tag, in order, and formats the HTML around them', async () => {
      const out = await formatCode(ejs, 'ejs', opts);
      assert.deepEqual(ejsTags(out).map((t) => t.text), ejsTags(ejs).map((t) => t.text));
      assert.match(out, /^<ul class="<%= cls %>">\n {2}<% items\.forEach/);
      assert.ok(out.includes('<script>var data = <%- JSON.stringify(data) %>;</script>'), out);
      assert.match(out, /100<%% literal/);
    });

    it('is stable: formatting twice changes nothing', async () => {
      const once = await formatCode(ejs, 'ejs', opts);
      assert.equal(await formatCode(once, 'ejs', opts), once);
    });

    it('keeps a script or style element that contains EJS exactly as written', async () => {
      const script = '<script>\nconst t = `a\nb`;\n<% if (a) { %>track()\n<% } %>\n</script>';
      const style = '<style>\n<% if (dark) { %>body{color:#fff}<% } %>\n</style>';
      const out = await formatCode(`<div>${script}${style}</div>\n`, 'ejs', opts);
      assert.ok(out.includes(script) && out.includes(style), out);
    });

    it('formats scripts without EJS as JavaScript and keeps template literals', async () => {
      assert.equal(await formatCode('<div><script>\nconst t = `a\nb`;var x={a:1}\n</script></div>\n', 'ejs', opts), '<div>\n  <script>\n    const t = `a\nb`;\n    var x = {\n      a: 1\n    }\n  </script>\n</div>\n');
    });

    it('formats a template that opens an element in two branches without adding a closing tag', async () => {
      const src = '<% if (a) { %><div class="a"><% } else { %><div class="b"><% } %>\n<p>x</p>\n</div>\n';
      const out = await formatCode(src, 'ejs', opts);
      assert.equal(out.match(/<\/div>/g)?.length, 1, out);
      assert.deepEqual(ejsTags(out).map((t) => t.text), ejsTags(src).map((t) => t.text));
    });

    it('reports an unclosed tag with its location', async () => {
      await assert.rejects(formatCode('<p>\n<%= name </p>', 'ejs', opts), located(2));
    });

    it('joins text written over several lines, keeps each control tag on its own line', async () => {
      const src = '<div>\n<p>This paragraph\n   was written <%= name %>\n  end.</p>\n<% if (a) { %>\n<span>x\n y</span>\n<% } %>\n</div>\n';
      assert.equal(await formatCode(src, 'ejs', opts), '<div>\n  <p>This paragraph was written <%= name %> end.</p>\n  <% if (a) { %>\n  <span>x y</span>\n  <% } %>\n</div>\n');
    });

    it('-%>, _%> and <%_ render exactly as before after format and minify (EJS drops that whitespace itself)', async () => {
      const src = '<div>\n<p>trim <%= x -%>\nafter, slurp   <%_ if (true) { _%>   \n  kept<%_ } _%>\nend</p>\n<% [1, 2].forEach(function (i) { -%>\n<span><%= i %></span>\n<% }) -%>\n</div>\n';
      const render = (t: string): string => renderEjs(t, { x: 'X' });
      for (const out of [await formatCode(src, 'ejs', opts), await minifyCode(src, 'ejs', 'removeAll')]) assert.equal(render(out).replace(/\s+/g, ' '), render(src).replace(/\s+/g, ' '), out);
      assert.match(render(await formatCode(src, 'ejs', opts)), /trim Xafter, slurp\s+keptend/);
    });

    it('keeps HTML comments that contain EJS as written', async () => {
      const comment = '<!-- old: <% if (a) { %> x <% } %>\n   -->';
      assert.ok((await formatCode(`<div>\n${comment}\n<p>x</p>\n</div>\n`, 'ejs', opts)).includes(comment));
    });

    it('does not mistake document text for a placeholder', async () => {
      const src = '<p>ejsph0x <%= a %></p>\n';
      assert.equal(await formatCode(src, 'ejs', opts), src);
    });
  });

  describe('Format Selection (formatLines)', () => {
    it('JavaScript: Prettier formats only the selected statement', async () => {
      assert.deepEqual(await formatLines('const a={x:1}\nconst b={y:2}\nconst c={z:3}\n', 'javascript', opts, 1, 1), { from: 1, to: 1, text: 'const b = { y: 2 };' });
    });

    it('TypeScript: a range Prettier itself cannot format (a call signature parameter) falls back to the statement; real errors still show', async () => {
      const src = 'interface I {\n    (\n        a: A\n    ): Promise<R>;\n  x: number\n}\nlet y   = 1;\n';
      assert.deepEqual(await formatLines(src, 'typescript', opts, 2, 2), { from: 1, to: 4, text: '  (a: A): Promise<R>;\n  x: number;' });
      await assert.rejects(formatLines('let a = (;\nlet b=1\n', 'typescript', opts, 1, 1), (e: unknown) => isParseError(e) && e.line === 1);
    });

    it('SCSS: the selected lines are formatted and keep their indentation', async () => {
      assert.deepEqual(await formatLines('.a{color:red}\n  .b{color:blue}\n.c{color:green}\n', 'scss', opts, 1, 1), { from: 1, to: 1, text: '  .b {\n    color: blue;\n  }' });
    });

    it('YAML and Markdown refuse: lines formatted alone can change what the file means (an audit sweep broke both)', async () => {
      await assert.rejects(formatLines('notes: |\n  keep these\n    lines\n', 'yaml', opts, 1, 2), /not available for YAML/);
      await assert.rejects(formatLines('*  a\n*  b\n', 'markdown', opts, 0, 0), /not available for Markdown/);
    });

    it('JSON: any selection works, as in VS Code: only the whitespace inside it changes (regression: members of an object were refused)', async () => {
      assert.deepEqual(await formatLines('{\n  "b":\n    {"y":2,"z":[1,2]}\n}', 'json', opts, 2, 2), { from: 2, to: 2, text: '    { "y": 2, "z": [1, 2] }' });
      assert.deepEqual(await formatLines('{"a":1,\n"b":{"y":2},\n"c":3}', 'json', opts, 1, 1), { from: 1, to: 1, text: '"b": { "y": 2 },' });
      const doc = '{\n  "a": 1,\n      "b":   [1,2],\n   "c": {"d":   true}\n}\n';
      assert.deepEqual(await formatLines(doc, 'json', opts, 2, 3), { from: 2, to: 3, text: '  "b": [1, 2],\n  "c": { "d": true }' });
      assert.deepEqual(await formatLines('// c\n{\n    "a": 1, // x\n  "b": 2,\n}\n', 'jsonc', opts, 2, 3), { from: 2, to: 3, text: '  "a": 1, // x\n  "b": 2,' });
      await assert.rejects(formatLines('{"a":1,\n"b":\n}', 'json', opts, 1, 1), isParseError);
    });

    it('JSON with Comments gets trailing commas only when the file already has one (regression: tsconfig.json, .eslintrc.json got them)', async () => {
      assert.equal(await formatCode('{\n// c\n"a": [1,\n2],\n"b": {"c": 1}\n}', 'jsonc', { ...opts, trailingComma: 'all' }), '{\n  // c\n  "a": [1, 2],\n  "b": { "c": 1 }\n}\n');
      assert.equal(await formatCode('{\n"a": [1, 2],\n"b": 1, // kept\n}', 'jsonc', { ...opts, trailingComma: 'all' }), '{\n  "a": [1, 2],\n  "b": 1, // kept\n}\n');
    });

    it('SCSS and Less: a selection that opens or closes a block is widened to the whole block (regression: "Unclosed block")', async () => {
      const scss = '.a {\n  color: red;\n  .b {\n      color:blue;\n  }\n}\n';
      assert.deepEqual(await formatLines(scss, 'scss', opts, 2, 3), { from: 2, to: 4, text: '  .b {\n    color: blue;\n  }' });
      assert.deepEqual(await formatLines(scss, 'scss', opts, 4, 4), { from: 2, to: 4, text: '  .b {\n    color: blue;\n  }' });
      assert.deepEqual(await formatLines('.m(@a) { w: @a; }\n.x {\n  .m(1px);\n      // note\n}\n', 'less', opts, 2, 4), { from: 1, to: 4, text: '.x {\n  .m(1px);\n  // note\n}' });
    });

    it('HTML: joins text, never re-indents a <pre> line, widens a selection that cuts through <pre> to the whole element', async () => {
      assert.deepEqual(await formatLines('<div>\n    <p>Some\n  text</p>\n    <pre>  x\n y</pre>\n</div>', 'html', opts, 1, 4), { from: 1, to: 4, text: '    <p>Some text</p>\n    <pre>  x\n y</pre>' });
      assert.equal(await formatLines('<div>\n<pre>a\nb\nc</pre>\n</div>', 'html', opts, 2, 2), undefined);
      assert.deepEqual(await formatLines('<div>\n<p\n  class="x">a\n b</p>\n</div>', 'html', opts, 2, 3), { from: 1, to: 3, text: '<p class="x">a b</p>' });
    });

    it('a parse error in a selection reports its document line', async () => {
      await assert.rejects(formatLines('.a {}\n.b {\n  color: red;\n  .c { content: "x; }\n}\n', 'scss', opts, 3, 3), (e: unknown) => isParseError(e) && e.line === 4 && e.column === 17);
    });

    it('HTML: a class from the document\'s <style> keeps its element even though the selection has no <style>', async () => {
      const doc = '<style>.poem{white-space:pre-line}</style>\n<div>\n  <p class="poem">a\n     b</p>\n</div>';
      assert.equal(await formatLines(doc, 'html', opts, 2, 3), undefined);
    });

    it('EJS: control tags keep their lines, output tags join the text', async () => {
      assert.deepEqual(await formatLines('<ul>\n  <% items.forEach(function(i){ %>\n    <li>a\n  <%= i %></li>\n  <% }) %>\n</ul>', 'ejs', opts, 1, 4), { from: 1, to: 4, text: '  <% items.forEach(function(i){ %>\n  <li>a <%= i %></li>\n  <% }) %>' });
    });

    it('returns undefined when the selection is already formatted', async () => {
      assert.equal(await formatLines('const a = 1;\nconst b = 2;\n', 'javascript', opts, 0, 0), undefined);
      assert.equal(await formatLines('<div>\n  <p>x</p>\n</div>\n', 'html', opts, 1, 1), undefined);
    });
  });

  describe('embedded CSS and JavaScript (embeddedAt)', () => {
    const doc = '<style>\n.a{x:1}\n</style>\n<p>t</p>\n<script>\nvar a=1\n</script>\n<script type="application/json">{"a":1}</script>\n<script type="module">\nlet m=1\n</script>';
    const at = (needle: string): [number, number] => [doc.indexOf(needle), doc.indexOf(needle) + needle.length];
    it('finds CSS inside <style> and JavaScript inside a script', () => {
      assert.equal(embeddedAt(doc, ...at('.a{x:1}'), false), 'css');
      assert.equal(embeddedAt(doc, ...at('var a=1'), false), 'js');
      assert.equal(embeddedAt(doc, ...at('let m=1'), false), 'js');
    });
    it('ignores JSON and template scripts, text outside, and selections that leave the element', () => {
      assert.equal(embeddedAt(doc, ...at('{"a":1}'), false), undefined);
      assert.equal(embeddedAt(doc, ...at('<p>t</p>'), false), undefined);
      assert.equal(embeddedAt(doc, doc.indexOf('.a{'), doc.indexOf('<p>'), false), undefined);
      assert.equal(embeddedAt(doc, ...at('<style>\n.a'), false), undefined);
    });
  });

  describe('a JavaScript selection must be whole statements (assertWholeStatements)', () => {
    const code = 'const t = a *\n  1 + 2;\nfunction f() {\n  if (x) { y(); z(); }\n  return 1;\n}\n// c\nfoo();\nbar();';
    const range = (from: string, to: string): [number, number] => [code.indexOf(from), code.indexOf(to) + to.length];
    it('accepts whole statements of one list, with comments around them', async () => {
      for (const [from, to] of [['const t', '2;'], ['y();', 'z();'], ['if (x)', 'return 1;'], ['// c', 'bar();']]) await assertWholeStatements(code, ...range(from, to));
    });
    it('Format widens a selection to the smallest run of whole statements around it', async () => {
      const span = async (from: string, to: string): Promise<string> => code.slice(...(await widenToStatements(code, ...range(from, to))));
      assert.equal(await span('1 + 2', '1 + 2'), 'const t = a *\n  1 + 2;');
      assert.equal(await span('y()', 'y()'), 'y();');
      assert.equal(await span('y()', 'z'), 'y(); z();');
      assert.equal(await span('y()', 'return'), 'if (x) { y(); z(); }\n  return 1;');
      assert.equal(await span('return 1;', 'foo'), 'function f() {\n  if (x) { y(); z(); }\n  return 1;\n}\n// c\nfoo();');
    });
    it('refuses part of an expression (regression: `1 + 2` minified to nothing), half a function, or two lists', async () => {
      assert.equal(await minifyCode('1 + 2', 'javascript', 'removeAll'), '', 'why the check exists');
      for (const [from, to] of [['1 + 2', '1 + 2;'], ['function f', 'return 1;'], ['z();', 'return 1;']]) await assert.rejects(assertWholeStatements(code, ...range(from, to)), /whole statements/);
    });
    it('refuses when the surrounding code does not parse', async () => {
      await assert.rejects(assertWholeStatements('var a = <%= x %>;', 0, 5), /does not parse/);
    });
  });

  describe('tags added by the HTML minifier (tagSignature)', () => {
    it('partial markup is minified as written: never completed, and an end tag without its start tag stays (regression: a partial lost its </div>)', async () => {
      for (const part of ['<p>a', '<ul><li>x', '<li>a</li>\n<li>b', '</p>\n<p>b</p>', '</div>\n<p>b</p>', '<li>a</li></ul>\n</section>']) assert.equal(await minifyCode(part, 'html', 'preserveAll'), part.replace('\n', ' '), part);
      const footer = '    </main>\n  <footer><p>&copy; <%= year %></p></footer>\n  </div>\n</body>\n</html>\n';
      assert.equal(await minifyCode(footer, 'ejs', 'removeAll'), ' </main> <footer><p>&copy; <%= year %></p></footer> </div> </body> </html> ');
      assert.equal(tagSignature(await minifyCode(footer, 'ejs', 'removeAll'), true), tagSignature(footer, true));
    });
    it('EJS: a template whose element opens in two branches is minified without an added end tag', async () => {
      const template = '<% if (a) { %><div class="a"><% } else { %><div class="b"><% } %>\n<p>x</p>\n</div>\n';
      assert.equal(await minifyCode(template, 'ejs', 'removeAll'), '<% if (a) { %><div class="a"><% } else { %><div class="b"><% } %> <p>x</p> </div> ');
    });
  });

  describe('indentOutside (Minify Selection re-indents its result)', () => {
    it('never indents a line inside <textarea>, <pre> or a comment (regression: their text gained spaces)', () => {
      assert.equal(indentOutside('<p>a</p>\n<textarea>x\n  y</textarea>\n<!-- c\nd -->\n<p>b</p>', '  ', false), '  <p>a</p>\n  <textarea>x\n  y</textarea>\n  <!-- c\nd -->\n  <p>b</p>');
    });
  });

  describe('a "<" written in text (regression: js-beautify turned `a<-b</p>` into `a<-b< /p>`)', () => {
    it('format and minify keep it, for HTML and EJS', async () => {
      const src = '<p>a < b and c > d, x <= y, a<-b</p>\n<p>1 <2 and <%% literal</p>\n';
      assert.equal(await formatCode(src, 'html', opts), src);
      assert.equal(await minifyCode(src, 'html', 'removeAll'), src.replace(/\n/g, ' '));
      const ejsSrc = '<p>if <%= a %> < b</p>\n<p>a<-b <%% x %></p>\n';
      assert.equal(await formatCode(ejsSrc, 'ejs', opts), ejsSrc);
      assert.equal(await minifyCode(ejsSrc, 'ejs', 'removeAll'), ejsSrc.replace(/\n/g, ' '));
    });
  });

  describe('minify', () => {
    it('JSON selection: members or items minify too; the whole file must be one value; a cut string is refused', async () => {
      assert.equal(await minifyCode('"a": 1,\n  "b": [1, 2],', 'json', 'removeAll', [], true), '"a":1,"b":[1,2],');
      assert.equal(await minifyCode('{ "x": " keep  spaces " },\n{ "y": 2 }', 'json', 'removeAll', [], true), '{"x":" keep  spaces "},{"y":2}');
      await assert.rejects(minifyCode('"a": 1,\n"b": 2', 'json', 'removeAll'), isParseError);
      await assert.rejects(minifyCode('"a": 1, "b":', 'json', 'removeAll', [], true), isParseError);
      const doc = '{"a": "x  y", "b": 1}';
      assert.throws(() => assertJsonSelection(doc, doc.indexOf('x'), doc.indexOf('1')), /inside a string/);
      assertJsonSelection(doc, doc.indexOf('"a"'), doc.indexOf('1') + 1);
    });

    it('JavaScript: keeps function and class names, which code can read (regression: `fn.name` became "")', async () => {
      const out = await minifyCode('(function () {\n  var f = function named() {};\n  class Shape {}\n  log(f.name, Shape.name);\n})();\n', 'javascript', 'removeAll');
      assert.match(out, /function named\(/);
      assert.match(out, /class Shape/);
    });

    it('JavaScript: keeps top-level names, applies the comment mode', async () => {
      const src = '/*! keep */\n// drop\nfunction helper(value) { return value * 2 }\nvar total = helper(21)\n';
      const out = await minifyCode(src, 'javascript', 'preserveImportant');
      assert.match(out, /^\/\*! keep \*\//);
      assert.doesNotMatch(out, /drop/);
      assert.match(out, /function helper\(/);
      assert.match(out, /total=/);
      assert.doesNotMatch(await minifyCode(src, 'javascript', 'removeAll'), /keep/);
    });

    it('JavaScript: reports syntax errors with their line', async () => {
      await assert.rejects(minifyCode('var a = 1;\nvar = 2;', 'javascript', 'removeAll'), located(2));
    });

    it('JSON: drops whitespace outside strings only', async () => {
      assert.equal(await minifyCode('{\n  "a b": "x  y",\n  "n": 12345678901234567890,\n  "e": "q\\"  z"\n}\n', 'json', 'removeAll'), '{"a b":"x  y","n":12345678901234567890,"e":"q\\"  z"}');
    });

    it('JSON: refuses invalid input with a location', async () => {
      await assert.rejects(minifyCode('{\n"a": 1,\n}', 'json', 'removeAll'), isParseError);
    });

    it('HTML: collapses whitespace, keeps <pre>, minifies inline CSS and JS', async () => {
      const out = await minifyCode('<div>\n  <p>  a   b </p>\n  <pre>  x\n  y</pre>\n</div>\n<style> .a { color : #ffffff ; } </style>\n<script> var x = 1 + 2; </script>\n<!-- c -->', 'html', 'removeAll');
      assert.match(out, /<p> a b <\/p>/);
      assert.match(out, /<pre> {2}x\n {2}y<\/pre>/);
      assert.match(out, /\.a\{color:#fff\}/);
      assert.match(out, /var x=3/);
      assert.doesNotMatch(out, /<!-- c -->/);
      assert.match(await minifyCode('<!-- c --><p>a</p>', 'html', 'preserveAll'), /<!-- c -->/);
    });

    it('EJS: keeps tags and scripts with EJS exactly, minifies the rest', async () => {
      const script = '<script>\nvar a = 1\nvar b = <%= x %>\nlet c = a\n</script>';
      const src = `<div class="<%= cls %>">\n  <% if (a) { %>\n    <p>  hi  </p>\n  <% } %>\n</div>\n${script}\n<script> var y = 1 + 2; </script>`;
      const out = await minifyCode(src, 'ejs', 'removeAll');
      assert.ok(out.includes(script), out);
      assert.deepEqual(ejsTags(out).map((t) => t.text), ejsTags(src).map((t) => t.text));
      assert.match(out, /<p> hi <\/p>/);
      assert.match(out, /var y=3/);
    });

    it('EJS: a literal <%% does not stop the minifier (regression)', async () => {
      assert.equal(await minifyCode('<p>100 <%% literal <%= a %></p>\n<p>x</p>', 'ejs', 'removeAll'), '<p>100 <%% literal <%= a %></p> <p>x</p>');
    });

    it('HTML: boolean attributes get shorter, not longer', async () => {
      assert.equal(await minifyCode('<option selected>x</option><input checked="checked">', 'html', 'removeAll'), '<option selected>x</option><input checked>');
    });

    it('HTML: a minifier parse error is short, has its location, and never the rest of the document', async () => {
      await assert.rejects(minifyCode('<p>a</p>\n<p title="x>b</p>\n' + 'filler '.repeat(50), 'html', 'removeAll'), (e: unknown) => isParseError(e) && e.line === 2 && e.column === 1 && e.message.length < 160);
      // At the end of the file: located there, not at an earlier "</" (regression).
      await assert.rejects(minifyCode('<p>a</p>\n<p>x</', 'html', 'removeAll'), (e: unknown) => isParseError(e) && e.line === 2 && e.column === 5);
    });

    it('refuses languages without a safe minifier', async () => {
      await assert.rejects(minifyCode('let a: number = 1', 'typescript', 'removeAll'), /not available for TypeScript/);
    });
  });

  describe('SCSS and Less keep the spelling of every value (regression: Prettier rewrote 0.50px, #FF0000, 1E3, +.5)', () => {
    it('SCSS: numbers, units, hex colours and signs stay as written', async () => {
      const out = await formatCode('.a{margin:0.50px 0PX;color:#FF0000;width:10.0em;b:1E3;c:+.5}\n', 'scss', opts);
      for (const kept of ['margin: 0.50px 0PX;', 'color: #FF0000;', 'width: 10.0em;', 'b: 1E3;', 'c: +.5;']) assert.ok(out.includes(kept), `${kept} in ${out}`);
    });

    it('Less: values, mixin calls and escaped strings stay as written', async () => {
      const out = await formatCode('.a{margin:0.50px;color:#FF0000; .m(); @x: ~"a  b";}\n', 'less', opts);
      for (const kept of ['0.50px', '#FF0000', '~"a  b"']) assert.ok(out.includes(kept), `${kept} in ${out}`);
    });

    it('SCSS: string quotes stay as written', async () => {
      assert.ok((await formatCode(".a{content:'x'}", 'scss', opts)).includes("content: 'x'"));
    });

    it('!IMPORTANT keeps its case', async () => {
      assert.ok((await formatCode('.a{color:red !IMPORTANT}', 'scss', opts)).includes('!IMPORTANT'));
    });

    it('restoreCssTokens refuses a difference that is not only spelling', () => {
      assert.throws(() => restoreCssTokens('.a{color:red}', '.a {\n  color: blue;\n}'), (e: unknown) => e instanceof SafetyError && /^Safety check failed: the SCSS formatter would change code/.test(e.message));
      assert.throws(() => restoreCssTokens('.a{width:1px}', '.a{width:1em}', 'less'), /the Less formatter/);
      assert.throws(() => restoreCssTokens('.a{width:1px}', '.a{width:2px}'), SafetyError);
    });

    it('restoreCssTokens allows a `;` added before `}` and keeps `//` comments, `url(//…)` and `http://` as tokens', () => {
      assert.equal(restoreCssTokens('.a{b:1.0}', '.a { b: 1; }'), '.a { b: 1.0; }');
      const src = '.a{\n  // Note  \n  b: url(//cdn.x/A.png);\n  c: http://x;\n}';
      assert.equal(restoreCssTokens(src, '.a {\n  // Note\n  b: url(//cdn.x/A.png);\n  c: http://x;\n}'), '.a {\n  // Note\n  b: url(//cdn.x/A.png);\n  c: http://x;\n}');
      assert.throws(() => restoreCssTokens('// a\n.a{}', '// b\n.a{}'), SafetyError);
    });

    it('a trailing comma before `)` stays as written: Prettier neither adds nor drops it (playground/large/large.scss was refused)', async () => {
      const map = '$m:(sm:576px,md:768px,lg:992px,xl:1200px,xxl:1400px,xxxl:1600px,huge:2000px)';
      assert.ok((await formatCode(`${map};\n`, 'scss', opts)).includes('  huge: 2000px\n);'));
      assert.ok((await formatCode(`${map.slice(0, -1)},);\n`, 'scss', { ...opts, trailingComma: 'none' })).includes('  huge: 2000px,\n);'));
      assert.throws(() => restoreCssTokens('$a:(1 2)', '$a:(1,2)'), SafetyError);
    });

    it('CRLF files with a multi-line comment or a string line continuation are not refused (regression: CR compared against Prettier\'s LF)', async () => {
      for (const [language, decl] of [['scss', '$c:red;'], ['less', '@c:red;']] as const) {
        const src = `/* line one\r\n   line two */\r\n${decl}\r\n.a{b:0.50PX}\r\n`;
        const out = await formatCode(src, language, opts);
        assert.ok(out.includes('/* line one\n   line two */') && out.includes('b: 0.50PX;'), out);
        assert.deepEqual(await formatLines(src, language, opts, 0, 1), { from: 0, to: 1, text: '/* line one\n   line two */' });
        assert.deepEqual(await formatLines(src, language, opts, 3, 3), { from: 3, to: 3, text: '.a {\n  b: 0.50PX;\n}' });
      }
      assert.ok((await formatCode('.a{content:"a\\\r\nb"}\r\n', 'scss', opts)).includes('content: "a\\\nb";'));
    });

    it('Format Selection keeps spelling too, and a CRLF document formats with its spelling kept (LF-normalized verification)', async () => {
      assert.deepEqual(await formatLines('.a{color:red}\n.b{width:0.50PX;color:#ABCDEF}\n.c{}\n', 'scss', opts, 1, 1), { from: 1, to: 1, text: '.b {\n  width: 0.50PX;\n  color: #ABCDEF;\n}' });
      assert.equal(await formatCode('.a{\r\nwidth:0.50PX;\r\ncolor:#ABCDEF}\r\n', 'scss', opts), '.a {\n  width: 0.50PX;\n  color: #ABCDEF;\n}\n');
    });
  });

  describe('fixed point', () => {
    it('formatCode reaches a fixed point on minified JavaScript with comments', async () => {
      const large = readFileSync(join(__dirname, '..', '..', '..', 'playground', 'large', 'large.js'), 'utf8');
      const options = { tabWidth: 2, useTabs: false } as unknown as CodeFormatOptions;
      const once = await formatCode(await minifyCode(large, 'javascript', 'preserveAll'), 'javascript', options);
      assert.equal(await formatCode(once, 'javascript', options), once);
    });
  });
  describe('CRLF input', () => {
    for (const language of ['html', 'ejs'] as const) {
      it(`${language}: formatting CRLF text is idempotent and prints LF`, async () => {
        // Minified CRLF markup: its only line break is inside <pre>, and js-beautify took its EOL from it.
        const crlf = '<div> <pre>x\r\n  y</pre> </div> ';
        const once = await formatCode(crlf, language, opts);
        assert.ok(!once.includes('\r'), JSON.stringify(once));
        assert.equal(await formatCode(once, language, opts), once);
      });
    }
  });

  describe('prettierFixedPoint (injected formatter)', () => {
    const run = (format: (text: string) => Promise<string>): Promise<string> => prettierFixedPoint('x', {}, (text) => format(text));
    it('refuses with a safety message when the output never settles', async () => {
      let n = 0;
      await assert.rejects(run(async () => `v${n++ % 2}`), (e: unknown) => e instanceof SafetyError && /^Safety check failed: the formatter does not produce stable output/.test(e.message));
      assert.equal(n, 3);
    });
    it('returns the pass-2 result when it matches pass 1, and stops there', async () => {
      let n = 0;
      assert.equal(await run(async () => (++n === 1 ? 'one' : 'two')), 'two'); // settles at pass 3
      n = 0;
      assert.equal(await run(async () => (++n <= 2 ? 'a' : 'b')), 'a'); // stable at pass 2
      let calls = 0;
      assert.equal(await run(async () => (++calls, 'same')), 'same');
      assert.equal(calls, 2);
      calls = 0;
      assert.equal(await prettierFixedPoint('x', {}, async () => (++calls, 'x')), 'x'); // unchanged by pass 1: no second pass
      assert.equal(calls, 1);
    });
  });

  describe('SCSS and Less restored tokens (more cases)', () => {
    it('Format Selection of a multi-line Sass map keeps the trailing-comma choice as written', async () => {
      const without = '$m:(\na:1,\nb:2\n);\n.x{y:0.50px}\n';
      const withComma = '$m:(\na:1,\nb:2,\n);\n.x{y:0.50px}\n';
      assert.ok((await formatLines(without, 'scss', opts, 0, 3))?.text.includes('  b: 2\n);'));
      assert.ok((await formatLines(withComma, 'scss', { ...opts, trailingComma: 'none' }, 0, 3))?.text.includes('  b: 2,\n);'));
    });
    it('a restored token next to non-BMP text keeps both', async () => {
      const out = await formatCode('😀.a{b:0.50px}\n', 'scss', opts);
      assert.ok(out.includes('b: 0.50px;') && out.includes('😀'), out);
    });
  });

  describe('LF text goes into verification (CRLF documents are not refused)', () => {
    const samples = [['scss', '.a{\r\nb:0.50px;\r\n/* x\r\n y */}\r\n'], ['json', '{\r\n"a":1.50,\r\n"b":[1,2]}\r\n'], ['yaml', '# c\r\na:   1\r\nb:\r\n    - x\r\n'], ['markdown', '# T\r\n\r\n*  a\r\n*  b\r\n\r\ntext   here\r\n']] as const;
    it('formatCode and formatLines format CRLF input without refusal and print LF', async () => {
      for (const [language, text] of samples) {
        const out = await formatCode(text, language, opts);
        assert.ok(!out.includes('\r'), `${language}: ${JSON.stringify(out)}`);
        if (language === 'yaml' || language === 'markdown') continue; // no Format Selection for these
        const edit = await formatLines(text.replace(/\r\n/g, '\n'), language, opts, 0, 0);
        assert.ok(edit === undefined || !edit.text.includes('\r'), language);
      }
    });
  });

  describe('log redaction', () => {
    it('quoted segments (a piece of the file) are replaced, the rest of the message stays', () => {
      assert.equal(redactForLog('The HTML minifier could not parse the markup that starts with "<a href="x">secret" (line 1, column 2)'), 'The HTML minifier could not parse the markup that starts with "…" (line 1, column 2)');
      assert.equal(redactForLog('Unexpected token (3:5)'), 'Unexpected token (3:5)');
    });
  });

  describe('final review fixes', () => {
    it('Markdown fences and CSS-in-JS templates are kept as written, not re-formatted by Prettier', async () => {
      const md = '# T\n\n```js\nx\n```\n\n```css\n.a{color:red}\n```\n';
      assert.equal(await formatCode(md, 'markdown', opts), md);
      const js = 'const A = styled.div`\ncolor:red;\n`;\n';
      assert.equal(await formatCode(js, 'javascript', opts), js);
      assert.match(await formatCode('const c = css`.a{color:red}`', 'typescript', opts), /css`\.a\{color:red\}`/);
    });
    it('Markdown prose may be re-wrapped or joined (proseWrap) without a refusal', async () => {
      const long = 'word '.repeat(30).trim() + '\n';
      assert.ok((await formatCode(long, 'markdown', { ...opts, printWidth: 40, proseWrap: 'always' } as CodeFormatOptions)).split('\n').length > 2);
      assert.equal(await formatCode('short line one\nline two\n', 'markdown', { ...opts, proseWrap: 'never' } as CodeFormatOptions), 'short line one line two\n');
    });
    it('template and ECMAScript scripts in HTML', async () => {
      const tpl = '<div><script type="text/html" id="t">\n  <div class="a">\n    <span>{{x}}</span>\n  </div>\n</script></div>';
      assert.ok((await formatCode(tpl, 'html', opts)).includes('<script type="text/html" id="t">\n  <div class="a">\n    <span>{{x}}</span>\n  </div>\n</script>'));
      assert.match(await formatCode('<body>\n<script type="text/ecmascript">\nif(a){b()}\n</script>\n</body>\n', 'html', opts), /if \(a\) \{/);
      const x = '<p>a</p>\n<script type="text/x-template">\n   <b>  x </b>\n\t<i>y</i>\n</script>\n';
      assert.ok((await formatCode(x, 'html', opts)).includes('<script type="text/x-template">\n   <b>  x </b>\n\t<i>y</i>\n</script>'));
    });
    it('an already formatted CRLF file formats to its LF form', async () => {
      assert.equal(await formatCode('const a = 1;\r\nconst b = 2;\r\n', 'javascript', opts), 'const a = 1;\nconst b = 2;\n');
    });
  });
});
