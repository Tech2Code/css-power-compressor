import * as vscode from 'vscode';
import { backupEnabled, indentationFor, largeFileThresholdBytes, maxFileSizeBytes, previewBeforeApply, SECTION, type Indentation } from '../config/settings';
import { LANGUAGES, PRETTIER_OPTION_KEYS, languageFor, type CodeFormatOptions, type CodeLanguage } from '../languages/meta';
import type { CommentMode } from '../types';
import { runCodeInWorker, type Cancellation, type CodeJob } from '../utils/workerRun';
import { adaptOutput, applyText, describeSavings, formatBytes, fullRange, reportError, workerScriptPath, type Target } from './run';

export type CodeAction = 'format' | 'minify';

let languagesScript: string | undefined;
/** Set once on activation: dist/languages/index.js, loaded on first use. */
export function setLanguagesScript(path: string): void {
  languagesScript = path;
}

type Languages = typeof import('../languages');
function loadLanguages(): Languages {
  if (!languagesScript) throw new Error('The formatter bundle is missing; reinstall the extension.');
  return require(languagesScript) as Languages; // eslint-disable-line @typescript-eslint/no-require-imports -- lazy: Prettier and the minifiers are large
}

export const codeLanguageOf = (document: vscode.TextDocument): CodeLanguage | undefined => languageFor(document.languageId, document.fileName);

/** The active editor when it holds a language this module handles (anything but plain CSS). */
export function activeCodeEditor(): { editor: vscode.TextEditor; language: CodeLanguage } | undefined {
  const editor = vscode.window.activeTextEditor;
  const language = editor && codeLanguageOf(editor.document);
  return editor && language ? { editor, language } : undefined;
}

const config = (document: vscode.TextDocument): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration(SECTION, document);

async function readJson(uri: vscode.Uri): Promise<unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
  } catch {
    return undefined;
  }
}

/**
 * The nearest Prettier config between the file and its workspace folder root.
 * shortcut: JSON only (.prettierrc, .prettierrc.json, package.json "prettier") and no `overrides`;
 * YAML/JS/TOML configs are skipped. Add a parser if users ask for them.
 */
async function projectPrettierConfig(uri: vscode.Uri): Promise<Partial<CodeFormatOptions>> {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) return {};
  let dir = vscode.Uri.joinPath(uri, '..');
  for (;;) {
    for (const name of ['.prettierrc', '.prettierrc.json', 'package.json']) {
      const data = await readJson(vscode.Uri.joinPath(dir, name));
      const found = name === 'package.json' ? (data as { prettier?: unknown } | undefined)?.prettier : data;
      if (found && typeof found === 'object' && !Array.isArray(found)) {
        const picked: Record<string, unknown> = {};
        for (const key of PRETTIER_OPTION_KEYS) {
          const value = (found as Record<string, unknown>)[key];
          if (['number', 'boolean', 'string'].includes(typeof value)) picked[key] = value;
        }
        return picked as Partial<CodeFormatOptions>;
      }
    }
    const parent = vscode.Uri.joinPath(dir, '..');
    if (dir.path.length <= folder.uri.path.length || parent.path === dir.path) return {};
    dir = parent;
  }
}

/** Editor indentation, then the code.* settings, then the project's Prettier config (which wins, as with Prettier itself). */
export async function codeFormatOptions(document: vscode.TextDocument, indentation: Indentation): Promise<CodeFormatOptions> {
  const c = config(document);
  const options: CodeFormatOptions = {
    tabWidth: indentation.tabSize,
    useTabs: !indentation.insertSpaces,
    printWidth: c.get<number>('code.printWidth', 80),
    singleQuote: c.get<boolean>('code.singleQuote', false),
    semi: c.get<boolean>('code.semi', true),
    trailingComma: c.get<'all' | 'es5' | 'none'>('code.trailingComma', 'all'),
  };
  return c.get<boolean>('code.useProjectPrettierConfig', true) ? { ...options, ...(await projectPrettierConfig(document.uri)) } : options;
}

/** Runs a job inline, or in the worker thread above the large-file threshold. Undefined when cancelled. */
async function transformCode(job: CodeJob, token?: Cancellation): Promise<string | undefined> {
  const script = workerScriptPath();
  // Prettier takes ~8 ms per KB (the CSS engine is far faster), so code moves to the worker at 100 KB at most.
  if (Buffer.byteLength(job.text, 'utf8') < Math.min(largeFileThresholdBytes(), 100 * 1024) || !script || !languagesScript) {
    const languages = loadLanguages();
    return job.action === 'format' ? languages.formatCode(job.text, job.language, job.format) : languages.minifyCode(job.text, job.language, job.comments);
  }
  if (token) return runCodeInWorker(script, languagesScript, job, token);
  const scriptPath = languagesScript;
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `CSS Power Compressor: ${job.action === 'format' ? 'formatting' : 'minifying'} ${LANGUAGES[job.language].label} (${formatBytes(Buffer.byteLength(job.text, 'utf8'))})…`, cancellable: true },
    (_progress, cancel) => runCodeInWorker(script, scriptPath, job, cancel),
  );
}

const wholeFile = (document: vscode.TextDocument): Target => ({ document, range: fullRange(document), isSelection: false, baseIndent: '' });

async function makeJob(document: vscode.TextDocument, language: CodeLanguage, action: CodeAction, indentation: Indentation): Promise<CodeJob> {
  return {
    text: document.getText(),
    language,
    action,
    format: await codeFormatOptions(document, indentation),
    comments: config(document).get<CommentMode>('comments.mode', 'preserveAll'),
  };
}

const PREVIEW_SCHEME = 'cssPowerCompressor-preview';
const previews = new Map<string, string>();
let previewCount = 0;

/** Shows the result in a diff editor and asks whether to apply it. */
async function confirmInDiff(document: vscode.TextDocument, text: string, title: string): Promise<boolean> {
  const key = String(++previewCount);
  previews.set(key, text);
  const name = document.uri.path.split('/').pop() || 'result';
  const result = vscode.Uri.from({ scheme: PREVIEW_SCHEME, path: `/${key}/${name}` });
  try {
    await vscode.commands.executeCommand('vscode.diff', document.uri, result, `${title} (preview)`, { preview: true });
    return (await vscode.window.showInformationMessage(`${title}: apply the changes shown in the diff?`, 'Apply', 'Discard')) === 'Apply';
  } finally {
    const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputTextDiff && t.input.modified.toString() === result.toString());
    await vscode.window.tabGroups.close(tabs);
    previews.delete(key);
  }
}

/** Formats or minifies the whole document of `editor`, directly or after a diff preview. */
export async function runCode(context: vscode.ExtensionContext, editor: vscode.TextEditor, language: CodeLanguage, action: CodeAction, preview = previewBeforeApply()): Promise<boolean> {
  const { label, minify } = LANGUAGES[language];
  const document = editor.document;
  if (action === 'minify' && !minify) {
    void vscode.window.showInformationMessage(`CSS Power Compressor: minify is not available for ${label}; it can be formatted. Minify works on CSS, JavaScript, JSON, HTML and EJS.`);
    return false;
  }
  const target = wholeFile(document);
  try {
    const size = Buffer.byteLength(document.getText(), 'utf8');
    if (size > maxFileSizeBytes()) {
      const go = await vscode.window.showWarningMessage(`This file is ${formatBytes(size)}, above the performance.maxFileSizeKB limit. Processing may take a while. Continue?`, { modal: true }, 'Continue');
      if (go !== 'Continue') return false;
    }
    const version = document.version;
    const original = document.getText();
    const output = await transformCode(await makeJob(document, language, action, indentationFor(document, editor)));
    if (output === undefined) return false;
    const text = adaptOutput(output, target, original);
    const title = `${action === 'format' ? 'Format' : 'Minify'} ${label}`;
    if (preview && text !== original && !(await confirmInDiff(document, text, title))) return false;
    const applied = await applyText(context, target, text, version, action === 'minify' && backupEnabled());
    if (applied) {
      const bytes = { originalBytes: size, outputBytes: Buffer.byteLength(text, 'utf8') };
      vscode.window.setStatusBarMessage(`CSS Power Compressor: ${title} — ${describeSavings(bytes)}`, 6000);
    }
    return applied;
  } catch (error) {
    reportError(error, target, label);
    return false;
  }
}

/** The action menu for non-CSS files. */
export async function showCodeMenu(context: vscode.ExtensionContext, editor: vscode.TextEditor, language: CodeLanguage): Promise<void> {
  const { label, minify } = LANGUAGES[language];
  type Item = vscode.QuickPickItem & { action: () => unknown };
  const items: Item[] = [
    { label: `$(list-flat) Format ${label}`, detail: 'Prettier, with your editor indentation, code.* settings and the project .prettierrc.', action: () => runCode(context, editor, language, 'format', false) },
    { label: `$(diff) Preview Format ${label}…`, detail: 'Shows the result in a diff before applying.', action: () => runCode(context, editor, language, 'format', true) },
    ...(minify
      ? [
          { label: `$(fold) Minify ${label}`, detail: 'Removes whitespace (and comments, per comments.mode). A backup is saved first.', action: () => runCode(context, editor, language, 'minify', false) },
          { label: `$(diff) Preview Minify ${label}…`, detail: 'Shows the result in a diff before applying.', action: () => runCode(context, editor, language, 'minify', true) },
        ]
      : []),
    { label: '$(gear) Settings', action: () => vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${context.extension.id} code`) },
  ];
  const pick = await vscode.window.showQuickPick(items, { title: `CSS Power Compressor — ${label}`, placeHolder: 'Format or minify the whole file' });
  if (pick) await pick.action();
}

/** Format Document for every handled language (layout only; never minifies). */
export function registerCodeFormatting(context: vscode.ExtensionContext): void {
  const selector: vscode.DocumentFilter[] = [...Object.keys(LANGUAGES).map((language) => ({ language })), { pattern: '**/*.ejs' }];
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, { provideTextDocumentContent: (uri) => previews.get(uri.path.split('/')[1]) ?? '' }),
    vscode.languages.registerDocumentFormattingEditProvider(selector, {
      async provideDocumentFormattingEdits(document, options, token) {
        const language = codeLanguageOf(document);
        if (!language) return [];
        const target = wholeFile(document);
        const original = document.getText();
        try {
          const output = await transformCode(await makeJob(document, language, 'format', { tabSize: options.tabSize, insertSpaces: options.insertSpaces }), token);
          if (output === undefined || token.isCancellationRequested) return [];
          const text = adaptOutput(output, target, original);
          return text === original ? [] : [vscode.TextEdit.replace(target.range, text)];
        } catch (error) {
          reportError(error, target, LANGUAGES[language].label);
          return [];
        }
      },
    }),
  );
}
