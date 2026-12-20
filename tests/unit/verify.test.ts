import assert from 'assert/strict';
import { LANGUAGES, type CodeLanguage } from '../../src/languages/meta';
import { formatCode, formatLines, type CodeFormatOptions } from '../../src/languages';
import { assertSameJsonTokens, SafetyError, verifyFormat, verifyMinify } from '../../src/languages/verify';
import { fixture } from './helpers';

const opts: CodeFormatOptions = { tabWidth: 2, useTabs: false };

describe('verify', () => {
  const languages = Object.keys(LANGUAGES) as CodeLanguage[];

  it('resolves for identical input in every language', async () => {
    for (const language of languages) {
      await verifyFormat('x', 'x', language);
      await verifyMinify('x', 'x', language);
    }
  });

  it('SafetyError carries its name and the message prefix', () => {
    const error = new SafetyError('boom');
    assert.equal(error.name, 'SafetyError');
    assert.equal(error.message, 'Safety check failed: boom');
    assert.ok(error instanceof Error);
  });

  describe('JavaScript and TypeScript', () => {
    it('accepts a same-meaning respelling', async () => {
      await verifyFormat("const a='it\\'s'", 'const a = "it\'s";\n', 'javascript');
      await verifyFormat('x = 0XFF + 1.50', 'x = 0xff + 1.5;\n', 'javascript');
    });
    it('rejects changed code', async () => {
      await assert.rejects(verifyFormat('a = b + c', 'a = b - c', 'javascript'), SafetyError);
      await assert.rejects(verifyFormat('a = 1 // x', 'a = 1 // y', 'typescript'), SafetyError);
    });
    it('rejects the changes the normalizations must not hide', async () => {
      await assert.rejects(verifyFormat('const a = String.raw`\\n`;', 'const a = String.raw`\n`;', 'javascript'), SafetyError); // raw `\n` vs a real newline
      await assert.rejects(verifyFormat('x = {1.0: x};', "x = {'1.0': x};", 'javascript'), SafetyError); // key `1.0` is the property "1", not "1.0"
      await assert.rejects(verifyFormat('x = <a>a  b</a>;', 'x = <a>a b</a>;', 'javascript'), SafetyError); // not whitespace JSX collapses
      await assert.rejects(verifyFormat('a = 1; // x\nb = 2;', 'a = 1;\nb = 2;', 'javascript'), SafetyError); // dropped comment
    });
    it('compares the kind of each comment: a line comment is not a block comment', async () => {
      await assert.rejects(verifyFormat('a = 1; // a\n', 'a = 1; /* a */\n', 'javascript'), SafetyError);
      await assert.rejects(verifyFormat('a = 1; /* a */\n', 'a = 1; // a\n', 'typescript'), SafetyError);
      await verifyFormat('a = 1;   // a\n', 'a = 1; // a\n', 'javascript');
    });
    it('handles hashbang, JSX in .js, decorators, regex vs division', async () => {
      await verifyFormat('#!/usr/bin/env node\nlet x=1', '#!/usr/bin/env node\nlet x = 1;\n', 'javascript');
      await verifyFormat('const e=<div a="1"/>', 'const e = <div a="1" />;\n', 'javascript');
      await verifyFormat('@d class A{}', '@d\nclass A {}\n', 'typescript');
      await verifyFormat('const r = /a\\/b/g, q = a / b / c;', 'const r = /a\\/b/g,\n  q = a / b / c;\n', 'javascript');
    });
    it('does not treat a braced string as raw JSX text (entities)', async () => {
      for (const language of ['javascript', 'typescriptreact'] as const) {
        await assert.rejects(verifyFormat('const e = <a>&amp;</a>;', 'const e = <a>{"&amp;"}</a>;', language), SafetyError);
        await verifyFormat('const e = <p>a{" "}\n<b/></p>;', 'const e = (\n  <p>\n    a <b />\n  </p>\n);\n', language);
      }
    });
    it('rejects minified output that does not parse', async () => {
      await assert.rejects(verifyMinify('let x=1', 'let x=', 'javascript'), SafetyError);
      await verifyMinify('let x = 1;', 'let x=1;', 'javascript');
    });
  });

  describe('JSON, JSONC and YAML', () => {
    it('JSON keeps number spelling and rejects changed data', async () => {
      await verifyFormat('{"a":1}', '{\n  "a": 1\n}\n', 'json');
      await assert.rejects(verifyFormat('{"a":1.50}', '{ "a": 1.5 }', 'json'), SafetyError);
      await assert.rejects(verifyFormat('{"a":1}', '{ "a": 2 }', 'json'), SafetyError);
      await assert.rejects(verifyFormat('{"a":1}', '{ "a": "1" }', 'jsonc'), SafetyError);
      await verifyMinify('{ "a": 1.50 }', '{"a":1.50}', 'json');
      await assert.rejects(verifyMinify('{ "a": 1.50 }', '{"a":1.5}', 'json'), SafetyError);
    });
    it('JSONC allows a trailing comma only when the file had one', async () => {
      await verifyFormat('{"a":1,}', '{ "a": 1 }', 'jsonc');
      await verifyFormat('{"a":1,}', '{ "a": 1, }', 'jsonc');
      await verifyFormat('// c\n{"a":[1,2,]}', '// c\n{ "a": [1, 2,] }', 'jsonc');
      await assert.rejects(verifyFormat('{"a":1}', '{ "a": 1, }', 'jsonc'), SafetyError);
    });
    it('Prettier respells JSON numbers; formatCode puts the original spelling back', async () => {
      const input = '{"a":1.50,"b":1E3,"c":-0,"d":12345678901234567890,"e":1e+5,"f":0.10}';
      for (const language of ['json', 'jsonc'] as const) {
        const out = await formatCode(input, language, opts);
        for (const n of ['1.50', '1E3', '-0', '12345678901234567890', '1e+5', '0.10']) assert.ok(out.includes(n), `${n} in ${out}`);
      }
    });
    it('Format Selection in JSON keeps number spelling', async () => {
      const text = '{\n"a":1.50,\n"b":1E3\n}';
      const edit = await formatLines(text, 'json', opts, 1, 2);
      assert.ok(edit);
      assert.ok(edit.text.includes('1.50') && edit.text.includes('1E3'), edit.text);
    });
    it('YAML accepts quote changes and rejects changed meaning', async () => {
      await verifyFormat("a: 'x'\n", 'a: "x"\n', 'yaml');
      await assert.rejects(verifyFormat('a: 1\n', 'a: "1"\n', 'yaml'), SafetyError);
      await assert.rejects(verifyFormat('a: 1 # x\n', 'a: 1 # y\n', 'yaml'), SafetyError);
      await assert.rejects(verifyFormat('a: 1 # x\n', 'a: 1\n', 'yaml'), SafetyError);
      await assert.rejects(verifyFormat('a: 1\n', 'a: [1\n', 'yaml'), SafetyError);
    });
    it('YAML handles several documents, custom tags, anchors and aliases', async () => {
      const before = '---\nr: !Ref Foo\nb: &x {k: 1}\nc: *x\ns: !Sub "${A}"\n---\n# second\nz:   [1,2]\n';
      const after = '---\nr: !Ref Foo\nb: &x { k: 1 }\nc: *x\ns: !Sub "${A}"\n---\n# second\nz: [1, 2]\n';
      await verifyFormat(before, after, 'yaml');
      await assert.rejects(verifyFormat(before, after.replace('[1, 2]', '[1, 3]'), 'yaml'), SafetyError);
      await assert.rejects(verifyFormat(before, after.replace('---\n# second', '# second'), 'yaml'), SafetyError);
    });
    it('YAML refuses a text that expands too many aliases instead of hanging', async function () {
      this.timeout(5000);
      let bomb = 'a0: &a0 [x, x, x, x, x, x, x, x, x, x]\n';
      for (let i = 1; i < 6; i++) bomb += `a${i}: &a${i} [${Array(10).fill(`*a${i - 1}`).join(', ')}]\n`;
      await assert.rejects(verifyFormat(bomb, bomb, 'yaml'), SafetyError);
    });
    it('YAML keys keep their type: `1:` is not `"1":`', async () => {
      await assert.rejects(verifyFormat('1: a\n', '"1": a\n', 'yaml'), SafetyError);
      await verifyFormat('1: a\n', '1:   a\n', 'yaml');
    });
    it('YAML says which alias problem it found: too many, or one with no anchor', async () => {
      let bomb = 'a0: &a0 [x, x, x, x, x, x, x, x, x, x]\n';
      for (let i = 1; i < 6; i++) bomb += `a${i}: &a${i} [${Array(10).fill(`*a${i - 1}`).join(', ')}]\n`;
      await assert.rejects(verifyFormat(bomb, bomb, 'yaml'), /too many aliases/);
      await assert.rejects(verifyFormat('a: &x 1\nb: *x\n', 'a: &x 1\nb: *nope\n', 'yaml'), (e: unknown) => e instanceof SafetyError && /alias without a matching anchor/.test(e.message));
    });
    it('the "Use Format Document" hint belongs to Format Selection only', async () => {
      await assert.rejects(verifyFormat('{"a":1}', '{"a":2}', 'json'), (e: unknown) => e instanceof SafetyError && !/Format Document/.test(e.message));
      assert.throws(() => assertSameJsonTokens('{"a":1}', '{"a":2}'), (e: unknown) => e instanceof SafetyError && !/Format Document/.test(e.message));
      assert.throws(() => assertSameJsonTokens('{"a":1}', '{"a":2}', ' Use Format Document.'), /nothing was changed\. Use Format Document\.$/);
    });
    it('YAML tags are compared: a dropped or changed tag is refused', async () => {
      await verifyFormat('a: !Ref Foo\nb: !GetAtt [X, y]\nc: !Sub z\n', 'a: !Ref Foo\nb: !GetAtt [X, y]\nc: !Sub z\n', 'yaml');
      await assert.rejects(verifyFormat('r: !Ref Foo\n', 'r: Foo\n', 'yaml'), SafetyError);
      await assert.rejects(verifyFormat('r: !Ref Foo\n', 'r: !Sub Foo\n', 'yaml'), SafetyError);
    });
    it('YAML the library cannot parse is not refused', async () => {
      await verifyFormat('a: 1\n\tb: 2\n', 'a: 1\n\tb: 2\n', 'yaml');
    });
  });
  describe('Markdown', () => {
    it('accepts marker and emphasis respelling', async () => {
      await verifyFormat('* a\n* b\n\n*em*\n', '- a\n- b\n\n_em_\n', 'markdown');
    });
    it('rejects changed code, a dropped item, a lost hard break, a changed spread', async () => {
      await assert.rejects(verifyFormat('```js\nlet a = 1;\n```\n', '```js\nlet a = 2;\n```\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('- a\n- b\n', '- a\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('a  \nb\n', 'a\nb\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('- a\n\n- b\n', '- a\n- b\n', 'markdown'), SafetyError);
      await verifyFormat('a   b\n', 'a b\n', 'markdown');
      await assert.rejects(verifyFormat('`a   b`\n', '`a b`\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('ab\n', 'a b\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('[x](http://a)\n', '[x](http://b)\n', 'markdown'), SafetyError);
    });
    it('compares front matter, reference definitions, raw HTML and HTML comments strictly', async () => {
      await assert.rejects(verifyFormat('---\ntitle: a\n---\n\n# x\n', '---\ntitle: b\n---\n\n# x\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('[a]: http://x\n\n[a]\n', '[a]: http://y\n\n[a]\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('<div>x</div>\n', '<div>y</div>\n', 'markdown'), SafetyError);
      await assert.rejects(verifyFormat('<!-- a -->\n\ntext\n', '<!-- b -->\n\ntext\n', 'markdown'), SafetyError);
    });
  });
  describe('HTML and EJS', () => {
    it('format: swapped sibling elements are refused (a sorted tag list would accept them)', async () => {
      await assert.rejects(verifyFormat('<ul><li>a</li><b>x</b></ul>', '<ul>\n  <b>x</b>\n  <li>a</li>\n</ul>\n', 'html'), SafetyError);
    });
    it('format: a changed attribute value, text or comment is refused', async () => {
      await assert.rejects(verifyFormat('<a href="/a" class="x  y">t</a>', '<a href="/b" class="x  y">t</a>', 'html'), SafetyError);
      await assert.rejects(verifyFormat('<a href="/a" class="x  y">t</a>', '<a href="/a" class="x y">t</a>', 'html'), SafetyError);
      await assert.rejects(verifyFormat('<p>a b</p>', '<p>ab</p>', 'html'), SafetyError);
      // A non-breaking space is text, not whitespace HTML collapses.
      await assert.rejects(verifyFormat('<p>a\u00A0\u00A0b</p>', '<p>a b</p>', 'html'), SafetyError);
      await assert.rejects(verifyFormat('<p class="a">x</p>', '<p\u00A0class="a">x</p>', 'html'), SafetyError);
      await assert.rejects(verifyFormat('<p>a<!-- c --></p>', '<p>a</p>', 'html'), SafetyError);
      await assert.rejects(verifyFormat('<% if (a) { %><p>x</p><% } %>', '<% if (b) { %><p>x</p><% } %>', 'ejs'), SafetyError);
    });
    it('format: whitespace between attributes and in text is layout', async () => {
      await verifyFormat('<div><a  href = "/a"\n   id=x >one\n two</a><br/></div>', '<div>\n  <a href="/a" id=x>one two</a><br />\n</div>\n', 'html');
    });
    it('format: <pre> and <textarea> keep their text exactly, unless joining them was asked for', async () => {
      await assert.rejects(verifyFormat('<pre>a\n  b</pre>', '<pre>a b</pre>', 'html'), SafetyError);
      await verifyFormat('<pre>a\n  b</pre>', '<pre>a b</pre>', 'html', true);
    });
    it('format: re-indented <script> and <style> pass, changed code in them does not', async () => {
      await verifyFormat('<style>.a{color:red}</style><script>var a=1</script>', '<style>\n  .a {\n    color: red\n  }\n</style>\n<script>\n  var a = 1\n</script>\n', 'html');
      await assert.rejects(verifyFormat('<style>.a .b{color:red}</style>', '<style>\n  .a.b {\n    color: red\n  }\n</style>\n', 'html'), SafetyError);
      await assert.rejects(verifyFormat('<script>var a=1</script>', '<script>\n  var a = 2\n</script>\n', 'html'), SafetyError);
    });
    it('format: js-beautify output for the markup fixtures passes', async () => {
      for (const [name, language] of [['site.html', 'html'], ['tricky.html', 'html'], ['page.ejs', 'ejs']] as const) {
        for (const joinPreformattedLines of [false, true]) await formatCode(fixture(`markup/${name}`), language, { ...opts, joinPreformattedLines });
      }
    });
    it('a non-JavaScript <script> body is text, not tags', async () => {
      const json = '<script type="application/ld+json">{"a":"<b>"}</script>';
      await verifyFormat(json, '<script type="application/ld+json">\n  {\n    "a": "<b>"\n  }\n</script>\n', 'html');
      await assert.rejects(verifyFormat(json, '<script type="application/ld+json">{"a":"< b >"}</script>', 'html'), SafetyError);
      const template = '<script type="text/template"><li><%= x %></li></script><p>y</p>';
      await verifyFormat(template, '<script type="text/template">\n  <li><%= x %></li></script>\n<p>y</p>\n', 'html');
      await assert.rejects(verifyFormat(template, '<script type="text/template"><li><%= x %></script><p>y</p>', 'html'), SafetyError);
    });
    it('minify: attributes may be respelled, but reordered or dropped tags are refused', async () => {
      await verifyMinify('<input checked="checked" class="a">\n<p>x</p>', '<input checked class=a> <p>x</p>', 'html');
      await assert.rejects(verifyMinify('<b>x</b><i>y</i>', '<i>y</i><b>x</b>', 'html'), SafetyError);
      await assert.rejects(verifyMinify('<div><p>x</p></div>', '<div>x</div>', 'html'), SafetyError);
      await assert.rejects(verifyMinify('<% if (a) { %><p>x</p><% } %>', '<% if(a){ %><p>x</p><% } %>', 'ejs'), SafetyError);
    });
  });
});
