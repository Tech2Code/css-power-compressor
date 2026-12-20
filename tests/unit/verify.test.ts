import assert from 'assert/strict';
import { LANGUAGES, type CodeLanguage } from '../../src/languages/meta';
import { SafetyError, verifyFormat, verifyMinify } from '../../src/languages/verify';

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
});
