import { Worker } from 'worker_threads';
import { ParseError } from '../errors';
import type { CodeFormatOptions, CodeLanguage } from '../languages/meta';
import type { CommentMode, TransformOptions, TransformResult } from '../types';

/** The subset of vscode.CancellationToken used here (keeps this module testable without VS Code). */
export interface Cancellation {
  isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
}

/** A format or minify request for a non-CSS language. */
export interface CodeJob {
  text: string;
  language: CodeLanguage;
  action: 'format' | 'minify';
  format: CodeFormatOptions;
  comments: CommentMode;
}

type Reply<T> =
  | { ok: true; result: T }
  | { ok: false; error: { reason: string; line?: number; column?: number } | { message: string } };

/**
 * Posts one message to a new worker thread. Cancelling terminates the worker at once and resolves
 * undefined. Errors are rethrown as they would be inline (ParseError keeps its location).
 */
function post<T>(script: string, message: unknown, token: Cancellation): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    if (token.isCancellationRequested) return resolve(undefined);
    const worker = new Worker(script);
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      subscription.dispose();
      void worker.terminate();
      fn();
    };
    const subscription = token.onCancellationRequested(() => finish(() => resolve(undefined)));
    worker.on('message', (reply: Reply<T>) =>
      finish(() => {
        if (reply.ok) resolve(reply.result);
        else if ('reason' in reply.error) reject(new ParseError(reply.error.reason, reply.error.line, reply.error.column));
        else reject(new Error(reply.error.message));
      }),
    );
    worker.on('error', (error) => finish(() => reject(error)));
    worker.on('exit', (code) => finish(() => reject(new Error(`The worker stopped unexpectedly (exit code ${code}).`))));
    worker.postMessage(message);
  });
}

/** Runs the CSS engine in a worker thread. */
export function runInWorker(script: string, css: string, options: TransformOptions, token: Cancellation): Promise<TransformResult | undefined> {
  return post<TransformResult>(script, { css, options }, token);
}

/** Formats or minifies another language in a worker thread; `languagesScript` is the languages bundle. */
export function runCodeInWorker(script: string, languagesScript: string, job: CodeJob, token: Cancellation): Promise<string | undefined> {
  return post<string>(script, { code: job, languagesScript }, token);
}
