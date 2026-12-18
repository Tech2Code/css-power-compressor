import assert from 'assert/strict';
import { isParseError } from '../../src/errors';
import { ejsTags } from '../../src/languages/ejs';
import { formatCode, languageFor, minifyCode, type CodeFormatOptions } from '../../src/languages';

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

    it('keeps HTML comments that contain EJS as written', async () => {
      const comment = '<!-- old: <% if (a) { %> x <% } %>\n   -->';
      assert.ok((await formatCode(`<div>\n${comment}\n<p>x</p>\n</div>\n`, 'ejs', opts)).includes(comment));
    });

    it('does not mistake document text for a placeholder', async () => {
      const src = '<p>ejsph0x <%= a %></p>\n';
      assert.equal(await formatCode(src, 'ejs', opts), src);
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
