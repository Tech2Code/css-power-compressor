import { Worker } from 'worker_threads';
import { CssParseError } from '../engine';
import type { TransformOptions, TransformResult } from '../types';

/** The subset of vscode.CancellationToken used here (keeps this module testable without VS Code). */
export interface Cancellation {
  isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
}

type Reply =
  | { ok: true; result: TransformResult }
  | { ok: false; error: { reason: string; line?: number; column?: number } | { message: string } };

/**
 * Runs the engine in a worker thread. Cancelling terminates the worker at once and resolves
 * undefined. Errors are rethrown as they would be inline (CssParseError keeps its location).
 */
export function runInWorker(script: string, css: string, options: TransformOptions, token: Cancellation): Promise<TransformResult | undefined> {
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
    worker.on('message', (reply: Reply) =>
      finish(() => {
        if (reply.ok) resolve(reply.result);
        else if ('reason' in reply.error) reject(new CssParseError(reply.error.reason, reply.error.line, reply.error.column));
        else reject(new Error(reply.error.message));
      }),
    );
    worker.on('error', (error) => finish(() => reject(error)));
    worker.on('exit', (code) => finish(() => reject(new Error(`The worker stopped unexpectedly (exit code ${code}).`))));
    worker.postMessage({ css, options });
  });
}
