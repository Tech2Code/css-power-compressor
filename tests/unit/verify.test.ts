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
});
