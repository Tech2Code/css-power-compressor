import assert from 'assert/strict';
import { render as renderEjs } from 'ejs';
import { isParseError } from '../../src/errors';
import { ejsTags } from '../../src/languages/ejs';
import { embeddedAt, tagSignature } from '../../src/languages/text';
import { assertWholeStatements, formatCode, formatLines, languageFor, minifyCode, type CodeFormatOptions } from '../../src/languages';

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
    const cases: [Parameters<typeof formatCode>[1], string, string][] = [
      ['javascript', 'const a={b:1}\nfunction f(x){return x+1}', 'const a = { b: 1 };\nfunction f(x) {\n  return x + 1;\n}\n'],
      ['javascriptreact', 'const A=()=><div className="x">{a}</div>', 'const A = () => <div className="x">{a}</div>;\n'],
      ['typescript', 'let a:number=1;interface I{a:string}', 'let a: number = 1;\ninterface I {\n  a: string;\n}\n'],
      ['typescriptreact', 'const A=(p:{a:string})=><b>{p.a}</b>', 'const A = (p: { a: string }) => <b>{p.a}</b>;\n'],
      ['scss', '$c:red;.a{.b{color:$c}}', '$c: red;\n.a {\n  .b {\n    color: $c;\n  }\n}\n'],
      ['less', '@c:red;.a{.b{color:@c}}', '@c: red;\n.a {\n  .b {\n    color: @c;\n  }\n}\n'],
      ['json', '{"a":1,"b":[1,2]}', '{ "a": 1, "b": [1, 2] }\n'],
      ['jsonc', '{\n// c\n"a":1}', '{\n  // c\n  "a": 1,\n}\n'],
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

    it('SCSS: the selected lines are formatted and keep their indentation', async () => {
      assert.deepEqual(await formatLines('.a{color:red}\n  .b{color:blue}\n.c{color:green}\n', 'scss', opts, 1, 1), { from: 1, to: 1, text: '  .b {\n    color: blue;\n  }' });
    });

    it('YAML and Markdown refuse: lines formatted alone can change what the file means (an audit sweep broke both)', async () => {
      await assert.rejects(formatLines('notes: |\n  keep these\n    lines\n', 'yaml', opts, 1, 2), /not available for YAML/);
      await assert.rejects(formatLines('*  a\n*  b\n', 'markdown', opts, 0, 0), /not available for Markdown/);
    });

    it('JSON: a complete value works; half an object is refused with a hint and its line', async () => {
      assert.deepEqual(await formatLines('{\n  "b":\n    {"y":2,"z":[1,2]}\n}', 'json', opts, 2, 2), { from: 2, to: 2, text: '    { "y": 2, "z": [1, 2] }' });
      await assert.rejects(formatLines('{"a":1,\n"b":{"y":2},\n"c":3}', 'json', opts, 1, 1), (e: unknown) => isParseError(e) && /Select complete code/.test(e.message));
    });

    it('HTML: joins text, never re-indents a <pre> line, refuses a selection that cuts through <pre>', async () => {
      assert.deepEqual(await formatLines('<div>\n    <p>Some\n  text</p>\n    <pre>  x\n y</pre>\n</div>', 'html', opts, 1, 4), { from: 1, to: 4, text: '    <p>Some text</p>\n    <pre>  x\n y</pre>' });
      await assert.rejects(formatLines('<div>\n<pre>a\nb\nc</pre>\n</div>', 'html', opts, 2, 2), /starts or ends inside/);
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
    it('refuses part of an expression (regression: `1 + 2` minified to nothing), half a function, or two lists', async () => {
      assert.equal(await minifyCode('1 + 2', 'javascript', 'removeAll'), '', 'why the check exists');
      for (const [from, to] of [['1 + 2', '1 + 2;'], ['function f', 'return 1;'], ['z();', 'return 1;']]) await assert.rejects(assertWholeStatements(code, ...range(from, to)), /whole statements/);
    });
    it('refuses when the surrounding code does not parse', async () => {
      await assert.rejects(assertWholeStatements('var a = <%= x %>;', 0, 5), /does not parse/);
    });
  });

  describe('tags added by the HTML minifier (tagSignature)', () => {
    it('the minifier completes partial markup, which tagSignature detects', async () => {
      for (const part of ['<p>a', '</p>\n<p>b</p>', '<ul><li>x']) assert.notEqual(tagSignature(await minifyCode(part, 'html', 'preserveAll'), false), tagSignature(part, false), part);
      assert.equal(tagSignature(await minifyCode('<p>a</p>\n<p>b</p>', 'html', 'preserveAll'), false), tagSignature('<p>a</p>\n<p>b</p>', false));
    });
    it('EJS: minifying a template whose element opens in two branches is refused, not completed', async () => {
      await assert.rejects(minifyCode('<% if (a) { %><div class="a"><% } else { %><div class="b"><% } %>\n<p>x</p>\n</div>\n', 'ejs', 'removeAll'), /add closing tags/);
    });
  });

  describe('minify', () => {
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

    it('HTML: a minifier parse error is short, has its location and a hint, and never the rest of the document', async () => {
      await assert.rejects(minifyCode('<p>a</p>\n<p>if a < b then</p>\n' + 'filler '.repeat(50), 'html', 'removeAll'), (e: unknown) => isParseError(e) && e.line === 2 && e.column === 9 && /&lt;/.test(e.message) && e.message.length < 160);
    });

    it('refuses languages without a safe minifier', async () => {
      await assert.rejects(minifyCode('let a: number = 1', 'typescript', 'removeAll'), /not available for TypeScript/);
    });
  });
});
