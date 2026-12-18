/** Worker-thread entry: runs the engine off the extension host thread for large inputs. */
import { parentPort } from 'worker_threads';
import { CssParseError, transform } from './engine';
import type { TransformOptions } from './types';

parentPort?.on('message', (message: { css: string; options: TransformOptions }) => {
  transform(message.css, message.options).then(
    (result) => parentPort?.postMessage({ ok: true, result }),
    (error: unknown) =>
      parentPort?.postMessage({
        ok: false,
        error: error instanceof CssParseError
          ? { reason: error.reason, line: error.line, column: error.column }
          : { message: error instanceof Error ? error.message : String(error) },
      }),
  );
});
