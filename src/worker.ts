/** Worker-thread entry: runs the engine off the extension host thread for large inputs. */
import { parentPort } from 'worker_threads';
import { isParseError } from './errors';
import { transform } from './engine';
import type { CodeJob } from './utils/workerRun';
import type { TransformOptions } from './types';

type Message = { css: string; options: TransformOptions } | { code: CodeJob; languagesScript: string };

async function run(message: Message): Promise<unknown> {
  if ('css' in message) return transform(message.css, message.options);
  // The languages bundle is loaded only for code jobs; CSS jobs never pay for it.
  const languages = require(message.languagesScript) as typeof import('./languages'); // eslint-disable-line @typescript-eslint/no-require-imports -- path known only at run time
  const { text, language, action, format, comments } = message.code;
  return action === 'format' ? languages.formatCode(text, language, format) : languages.minifyCode(text, language, comments);
}

parentPort?.on('message', (message: Message) => {
  run(message).then(
    (result) => parentPort?.postMessage({ ok: true, result }),
    (error: unknown) =>
      parentPort?.postMessage({
        ok: false,
        error: isParseError(error)
          ? { reason: error.reason, line: error.line, column: error.column }
          : { message: error instanceof Error ? error.message : String(error) },
      }),
  );
});
