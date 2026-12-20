import assert from 'assert/strict';
import { LANGUAGES, type CodeLanguage } from '../../src/languages/meta';
import { formatCode, formatLines, type CodeFormatOptions } from '../../src/languages';
import { SafetyError, verifyFormat, verifyMinify } from '../../src/languages/verify';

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
  });
});
