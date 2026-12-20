/**
 * Post-conditions for every format and minify result outside plain CSS: a result that fails is thrown
 * away and the document stays untouched. Lives in the lazy bundle (src/languages), never in the extension bundle.
 * Both texts are LF-normalized by the caller. Each language's check is added by its own task.
 */
import type { CodeLanguage } from './meta';

export class SafetyError extends Error {
  constructor(reason: string) {
    super(`Safety check failed: ${reason}`);
    this.name = 'SafetyError';
  }
}

/** Throws a SafetyError when `after` is not `before` formatted. */
export async function verifyFormat(before: string, after: string, language: CodeLanguage): Promise<void> {
  void before;
  void after;
  switch (language) {
    case 'scss':
    case 'less':
      return; // verified in Task 4
    case 'javascript':
    case 'javascriptreact':
    case 'typescript':
    case 'typescriptreact':
      return; // verified in Task 5
    case 'json':
    case 'jsonc':
    case 'yaml':
      return; // verified in Task 6
    case 'markdown':
      return; // verified in Task 7
    case 'html':
    case 'ejs':
      return; // verified in Task 8
    default: {
      const unhandled: never = language;
      throw new Error(`No format check for ${String(unhandled)}`);
    }
  }
}

/** Throws a SafetyError when `after` is not `before` minified. */
export async function verifyMinify(before: string, after: string, language: CodeLanguage): Promise<void> {
  void before;
  void after;
  switch (language) {
    case 'scss':
    case 'less':
    case 'javascript':
    case 'javascriptreact':
    case 'typescript':
    case 'typescriptreact':
    case 'json':
    case 'jsonc':
    case 'yaml':
    case 'markdown':
    case 'html':
    case 'ejs':
      return; // verified in Tasks 4–8
    default: {
      const unhandled: never = language;
      throw new Error(`No minify check for ${String(unhandled)}`);
    }
  }
}
