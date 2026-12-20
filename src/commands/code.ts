import * as vscode from 'vscode';
import { backupEnabled, indentationFor, largeFileThresholdBytes, maxFileSizeBytes, previewBeforeApply, SECTION, type Indentation } from '../config/settings';
import { LANGUAGES, PRETTIER_OPTION_KEYS, languageFor, type CodeFormatOptions, type CodeLanguage } from '../languages/meta';
import type { CommentMode } from '../types';
import { embeddedElementHolding, indentOutside, preClasses, protectedSpans, tagSignature } from '../languages/text';
import { runCodeInWorker, type Cancellation, type CodeJob } from '../utils/workerRun';
import { adaptOutput, applyText, cssFormatEdits, describeSavings, embeddedIn, narrowToEmbedded, formatBytes, fullRange, reportError, targetFor, workerScriptPath, type Target } from './run';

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
  if (editor) narrowToEmbedded(editor);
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
    joinPreformattedLines: c.get<boolean>('code.joinPreformattedLines', false),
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

/** `joinPre` overrides code.joinPreformattedLines for one run (the two HTML/EJS Format items in the menu). */
/** `comments` overrides comments.mode for one run (the menu's "Minify — also remove comments"). */
async function makeJob(document: vscode.TextDocument, language: CodeLanguage, action: CodeAction, indentation: Indentation, joinPre?: boolean, comments?: CommentMode): Promise<CodeJob> {
  const format = await codeFormatOptions(document, indentation);
  return {
    text: document.getText(),
    language,
    action,
    format: joinPre === undefined ? format : { ...format, joinPreformattedLines: joinPre },
    comments: comments ?? config(document).get<CommentMode>('comments.mode', 'preserveAll'),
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
/** The lines a range covers; a selection that ends at the start of a line does not include that line. */
const lineSpan = (range: vscode.Range): [number, number] => [range.start.line, range.end.character === 0 && range.end.line > range.start.line ? range.end.line - 1 : range.end.line];

/**
 * Format Selection for one range. Returns the edit and the target it replaces, or undefined when
 * nothing changes. shortcut: always inline (no worker); a selection is small, the whole-file path has the worker.
 */
async function selectionEdit(document: vscode.TextDocument, range: vscode.Range, language: CodeLanguage, format: CodeFormatOptions): Promise<{ target: Target; text: string } | undefined> {
  const [first, last] = lineSpan(range);
  const edit = await loadLanguages().formatLines(document.getText().replace(/\r\n/g, '\n'), language, format, first, last);
  if (!edit) return undefined;
  const target: Target = { document, range: new vscode.Range(edit.from, 0, edit.to, document.lineAt(edit.to).text.length), isSelection: true, baseIndent: '' };
  return { target, text: document.eol === vscode.EndOfLine.CRLF ? edit.text.replace(/\n/g, '\r\n') : edit.text };
}

async function formatSelection(context: vscode.ExtensionContext, editor: vscode.TextEditor, language: CodeLanguage, preview: boolean, joinPre?: boolean): Promise<boolean> {
  const document = editor.document;
  const { label } = LANGUAGES[language];
  try {
    const version = document.version;
    const edit = await selectionEdit(document, editor.selection, language, (await makeJob(document, language, 'format', indentationFor(document, editor), joinPre)).format);
    if (!edit) {
      vscode.window.setStatusBarMessage('CSS Power Compressor: the selection is already formatted.', 4000);
      return true;
    }
    if (preview && !(await confirmInDiff(document, withReplacement(document, edit.target.range, edit.text), `Format Selection (${label})`))) return false;
    const applied = await applyText(context, edit.target, edit.text, version, false);
    if (applied) vscode.window.setStatusBarMessage(`CSS Power Compressor: Format Selection (${label})`, 4000);
    return applied;
  } catch (error) {
    reportError(error, wholeFile(document), label); // formatLines reports document lines
    return false;
  }
}

/**
 * Minify with text selected: only the selection, indented like its first line. HTML and EJS refuse a
 * selection that cuts through a tag, a comment or a whitespace-sensitive element; JavaScript and
 * JSON report a selection that is not complete code as a parse error. The file is never changed then.
 */
async function minifySelection(context: vscode.ExtensionContext, editor: vscode.TextEditor, language: CodeLanguage, preview: boolean, comments?: CommentMode): Promise<boolean> {
  const document = editor.document;
  const { label } = LANGUAGES[language];
  const target = targetFor(document, editor.selection);
  try {
    const markup = language === 'html' || language === 'ejs';
    const classes = markup ? [...preClasses(document.getText())] : [];
    if (markup) {
      const spans = protectedSpans(document.getText(), language === 'ejs', classes);
      const cuts = (offset: number): boolean => spans.some(([s, e]) => offset > s && offset < e);
      if (cuts(document.offsetAt(target.range.start)) || cuts(document.offsetAt(target.range.end))) {
        throw new Error('The selection starts or ends inside a tag, a comment, an EJS tag, or a <pre>, <textarea>, <script> or <style> element. Select whole elements.');
      }
    }
    if (language === 'javascript') await loadLanguages().assertWholeStatements(document.getText(), document.offsetAt(target.range.start), document.offsetAt(target.range.end));
    if (language === 'json') loadLanguages().assertJsonSelection(document.getText(), document.offsetAt(target.range.start), document.offsetAt(target.range.end));
    const version = document.version;
    const original = document.getText(target.range);
    const job = await makeJob(document, language, 'minify', indentationFor(document, editor), undefined, comments);
    let output = await loadLanguages().minifyCode(original, language, job.comments, classes, true);
    if (markup && tagSignature(output, language === 'ejs') !== tagSignature(original, language === 'ejs')) {
      throw new Error('The selection does not hold whole elements: a tag in it is opened or closed outside it, and minifying it alone would add tags. Select whole elements.');
    }
    // At a line's start or end the selection's own indentation collapsed to a space; the line break
    // next to it is whitespace already, and adaptOutput puts the indentation back.
    if (target.range.start.character === 0) output = output.replace(/^\s+/, '');
    if (target.range.end.character === document.lineAt(target.range.end.line).text.length) output = output.replace(/\s+$/, '');
    // Lines inside <pre>, <textarea> or a multi-line template literal are content: never re-indent them.
    let placed = target;
    if (target.baseIndent && markup) {
      output = indentOutside(output.replace(/\r\n/g, '\n').replace(/\n+$/, ''), target.baseIndent, language === 'ejs', classes);
      placed = { ...target, baseIndent: '' };
    } else if (target.baseIndent && /`[^`]*\n/.test(output)) placed = { ...target, baseIndent: '' };
    const text = adaptOutput(output, placed, original);
    if (text === original) {
      vscode.window.setStatusBarMessage('CSS Power Compressor: the selection is already minified.', 4000);
      return true;
    }
    const title = `Minify ${label} selection`;
    if (preview && !(await confirmInDiff(document, withReplacement(document, target.range, text), title))) return false;
    const applied = await applyText(context, target, text, version, backupEnabled());
    if (applied) vscode.window.setStatusBarMessage(`CSS Power Compressor: ${title}`, 4000);
    return applied;
  } catch (error) {
    reportError(error, target, label);
    return false;
  }
}

/** The whole document with `range` replaced: what the diff preview shows. */
const withReplacement = (document: vscode.TextDocument, range: vscode.Range, text: string): string =>
  document.getText(new vscode.Range(new vscode.Position(0, 0), range.start)) + text + document.getText(new vscode.Range(range.end, fullRange(document).end));

/**
 * Formats or minifies JavaScript selected inside a <script> of an HTML or EJS file. The result is
 * indented like the selection's first line. Undefined when nothing changes.
 */
async function embeddedJsEdit(document: vscode.TextDocument, range: vscode.Range, action: CodeAction, format: CodeFormatOptions, comments: CommentMode): Promise<{ target: Target; text: string } | undefined> {
  const languages = loadLanguages();
  const source = document.getText();
  let target = targetFor(document, range);
  const [start, end] = [document.offsetAt(target.range.start), document.offsetAt(target.range.end)];
  const script = embeddedElementHolding(source, start, end, languageFor(document.languageId, document.fileName) === 'ejs');
  if (!script) throw new Error('The selection is not inside one <script> element.');
  // Checked against the script's own code: Minify needs whole statements; Format widens to them, as in a .js file.
  const code = source.slice(script.from, script.to);
  if (action === 'minify') await languages.assertWholeStatements(code, start - script.from, end - script.from);
  else {
    const [s, e] = await languages.widenToStatements(code, start - script.from, end - script.from);
    if (s + script.from !== start || e + script.from !== end) target = targetFor(document, new vscode.Range(document.positionAt(s + script.from), document.positionAt(e + script.from)));
  }
  const original = document.getText(target.range);
  const output = action === 'format' ? await languages.formatCode(original, 'javascript', format) : await languages.minifyCode(original, 'javascript', comments);
  // shortcut: indenting a multi-line template literal would change its text, so such output stays at column 0; a token-aware re-indent would fix that if users ask.
  const placed = /`[^`]*\n/.test(output) ? { ...target, baseIndent: '' } : target;
  const text = adaptOutput(output, placed, original);
  return text === original ? undefined : { target: placed, text };
}

async function runEmbeddedJs(context: vscode.ExtensionContext, editor: vscode.TextEditor, action: CodeAction, preview: boolean, comments?: CommentMode): Promise<boolean> {
  const document = editor.document;
  try {
    const version = document.version;
    const job = await makeJob(document, 'javascript', action, indentationFor(document, editor), undefined, comments);
    const edit = await embeddedJsEdit(document, editor.selection, action, job.format, job.comments);
    if (!edit) {
      vscode.window.setStatusBarMessage('CSS Power Compressor: the selected JavaScript is already in this form.', 4000);
      return true;
    }
    const title = `${action === 'format' ? 'Format' : 'Minify'} selected JavaScript`;
    if (preview && !(await confirmInDiff(document, withReplacement(document, edit.target.range, edit.text), title))) return false;
    const applied = await applyText(context, edit.target, edit.text, version, action === 'minify' && backupEnabled());
    if (applied) vscode.window.setStatusBarMessage(`CSS Power Compressor: ${title}`, 4000);
    return applied;
  } catch (error) {
    reportError(error, targetFor(document, editor.selection), 'JavaScript');
    return false;
  }
}

export async function runCode(
  context: vscode.ExtensionContext,
  editor: vscode.TextEditor,
  language: CodeLanguage,
  action: CodeAction,
  preview = previewBeforeApply(),
  joinPre?: boolean,
  comments?: CommentMode,
): Promise<boolean> {
  const { label, minify } = LANGUAGES[language];
  const document = editor.document;
  // JavaScript selected inside a <script> of an HTML/EJS file: only that code, as JavaScript.
  if (embeddedIn(document, editor.selection) === 'js') return runEmbeddedJs(context, editor, action, preview, comments);
  // With text selected, Format and Minify work on the selection only, like VS Code's Format Selection.
  if (action === 'format' && !editor.selection.isEmpty) return formatSelection(context, editor, language, preview, joinPre);
  if (action === 'minify' && !minify) {
    void vscode.window.showInformationMessage(`CSS Power Compressor: minify is not available for ${label}; it can be formatted. Minify works on CSS, JavaScript, JSON, HTML and EJS.`);
    return false;
  }
  if (action === 'minify' && !editor.selection.isEmpty) return minifySelection(context, editor, language, preview, comments);
  const target = wholeFile(document);
  try {
    const size = Buffer.byteLength(document.getText(), 'utf8');
    if (size > maxFileSizeBytes()) {
      const go = await vscode.window.showWarningMessage(`This file is ${formatBytes(size)}, above the performance.maxFileSizeKB limit. Processing may take a while. Continue?`, { modal: true }, 'Continue');
      if (go !== 'Continue') return false;
    }
    const version = document.version;
    const original = document.getText();
    const output = await transformCode(await makeJob(document, language, action, indentationFor(document, editor), joinPre, comments));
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
  const { minify, parser } = LANGUAGES[language];
  // With text selected every item works on the selection only; the labels say so.
  const label = editor.selection.isEmpty ? LANGUAGES[language].label : `${LANGUAGES[language].label} selection`;
  type Item = vscode.QuickPickItem & { action: () => unknown };
  const format: Item[] =
    parser === null
      ? [
          { label: `$(list-flat) Format ${label}`, detail: 'Text joined onto one line. <pre>, <textarea> and elements whose CSS is white-space: pre… keep their line breaks, because there a line break shows on the page.', action: () => runCode(context, editor, language, 'format', false, false) },
          { label: `$(list-flat) Format ${label} — also join <pre>, <textarea> and white-space: pre… lines`, detail: 'Their line breaks become spaces too, so everything is joined. This changes what the page shows.', action: () => runCode(context, editor, language, 'format', false, true) },
        ]
      : [{ label: `$(list-flat) Format ${label}`, detail: 'Prettier, with your editor indentation, code.* settings and the project .prettierrc.', action: () => runCode(context, editor, language, 'format', false) }];
  const items: Item[] = [
    ...format,
    { label: `$(diff) Preview Format ${label}…`, detail: 'Shows the result in a diff before applying.', action: () => runCode(context, editor, language, 'format', true) },
    ...(minify
      ? [
          { label: `$(fold) Minify ${label}`, detail: 'Removes whitespace (and comments, per comments.mode). A backup is saved first.', action: () => runCode(context, editor, language, 'minify', false) },
          // JSON has no comments, so it gets no such item.
          ...(language === 'json'
            ? []
            : [{ label: `$(fold) Minify ${label} — also remove comments`, detail: 'Every comment goes, license comments included, whatever comments.mode says. A backup is saved first.', action: () => runCode(context, editor, language, 'minify', false, undefined, 'removeAll') }]),
          { label: `$(diff) Preview Minify ${label}…`, detail: 'Shows the result in a diff before applying.', action: () => runCode(context, editor, language, 'minify', true) },
        ]
      : []),
    { label: '$(gear) Settings', action: () => vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${context.extension.id} code`) },
  ];
  const pick = await vscode.window.showQuickPick(items, { title: `CSS Power Compressor — ${label}`, placeHolder: editor.selection.isEmpty ? 'Format or minify the whole file' : 'Format or minify the selected lines only' });
  if (pick) await pick.action();
}

/** Format Document for every handled language (layout only; never minifies). */
export function registerCodeFormatting(context: vscode.ExtensionContext): void {
  const selector: vscode.DocumentFilter[] = [...Object.keys(LANGUAGES).map((language) => ({ language })), { pattern: '**/*.ejs' }];
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, { provideTextDocumentContent: (uri) => previews.get(uri.path.split('/')[1]) ?? '' }),
    vscode.languages.registerDocumentRangeFormattingEditProvider(selector, {
      async provideDocumentRangeFormattingEdits(document, range, options) {
        const language = codeLanguageOf(document);
        if (!language) return [];
        // Inside a <style> or <script>: the selection is formatted as CSS or JavaScript.
        const embedded = embeddedIn(document, range);
        if (embedded === 'css') return cssFormatEdits(document, range, options);
        try {
          if (embedded === 'js') {
            const job = await makeJob(document, 'javascript', 'format', { tabSize: options.tabSize, insertSpaces: options.insertSpaces });
            const js = await embeddedJsEdit(document, range, 'format', job.format, job.comments);
            return js ? [vscode.TextEdit.replace(js.target.range, js.text)] : [];
          }
          const edit = await selectionEdit(document, range, language, (await makeJob(document, language, 'format', { tabSize: options.tabSize, insertSpaces: options.insertSpaces })).format);
          return edit ? [vscode.TextEdit.replace(edit.target.range, edit.text)] : [];
        } catch (error) {
          reportError(error, wholeFile(document), LANGUAGES[language].label, false);
          return [];
        }
      },
    }),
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
          reportError(error, target, LANGUAGES[language].label, false);
          return [];
        }
      },
    }),
  );
}
