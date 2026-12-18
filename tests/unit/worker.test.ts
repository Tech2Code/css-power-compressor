import assert from 'assert/strict';
import { join } from 'path';
import { ParseError, transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import type { TransformOptions } from '../../src/types';
import { formatCode } from '../../src/languages';
import { runCodeInWorker, runInWorker, type Cancellation, type CodeJob } from '../../src/utils/workerRun';
import { fixture } from './helpers';

const script = join(__dirname, '..', '..', 'src', 'worker.js');
const languagesScript = join(__dirname, '..', '..', 'src', 'languages', 'index.js');
const options: TransformOptions = { layout: builtInLayout('minify'), level: 'advanced', comments: 'preserveAll', browserslist: 'defaults' };

function token(): Cancellation & { cancel(): void } {
  const listeners: (() => void)[] = [];
  const t = {
    isCancellationRequested: false,
    onCancellationRequested: (l: () => void) => {
      listeners.push(l);
      return { dispose: () => undefined };
    },
    cancel: () => {
      t.isCancellationRequested = true;
      listeners.forEach((l) => l());
    },
  };
  return t;
}

describe('worker thread', function () {
  this.timeout(60000);

  it('returns the same result as running inline', async () => {
    const css = fixture('site.css');
    const result = await runInWorker(script, css, options, token());
    assert.deepEqual(result, await transform(css, options));
  });

  it('rethrows parse errors with their location', async () => {
    await assert.rejects(runInWorker(script, '.a{\n.b{', options, token()), (e: unknown) => e instanceof ParseError && e.line !== undefined);
  });

  it('cancels a long run immediately', async () => {
    const t = token();
    const started = Date.now();
    const pending = runInWorker(script, fixture('site.css').repeat(2000), options, t);
    setTimeout(() => t.cancel(), 200);
    assert.equal(await pending, undefined);
    assert.ok(Date.now() - started < 2000, `cancel took ${Date.now() - started} ms`);
  });

  describe('code jobs', () => {
    const job = (text: string, action: CodeJob['action'] = 'format'): CodeJob => ({ text, language: 'javascript', action, format: { tabWidth: 2, useTabs: false }, comments: 'removeAll' });

    it('formats and minifies other languages like the inline call', async () => {
      const text = 'function f(a){return a+1}';
      assert.equal(await runCodeInWorker(script, languagesScript, job(text), token()), await formatCode(text, 'javascript', { tabWidth: 2, useTabs: false }));
      assert.equal(await runCodeInWorker(script, languagesScript, job(text, 'minify'), token()), 'function f(n){return n+1}');
    });

    it('rethrows their parse errors with the location', async () => {
      await assert.rejects(runCodeInWorker(script, languagesScript, job('a\nconst = ;'), token()), (e: unknown) => e instanceof ParseError && e.line === 2);
    });
  });
});
