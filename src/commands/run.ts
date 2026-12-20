import * as vscode from 'vscode';
import { assertWholeCssStatements, parse, transform } from '../engine';
import { balanceLines } from '../formatter/scan';
import { isParseError, redactForLog } from '../errors';
import { backupEnabled, buildOptions, formatMode, indentationFor, largeFileThresholdBytes, maxFileSizeBytes, presetLevel, previewBeforeApply, type Indentation } from '../config/settings';
import { languageFor } from '../languages/meta';
import { embeddedAt, embeddedElementAt, embeddedElementHolding } from '../languages/text';
import type { Preset, TransformResult } from '../types';
import { writeBackup } from '../utils/backup';
import { runInWorker } from '../utils/workerRun';

let workerScript: string | undefined;
/** Set once on activation: the bundled worker used for large inputs. */
export function setWorkerScript(path: string): void {
  workerScript = path;
}
export const workerScriptPath = (): string | undefined => workerScript;

/** What a command works on: the whole document or the primary selection. */
export interface Target {
  document: vscode.TextDocument;
  range: vscode.Range;
  isSelection: boolean;
  /** Indentation added to every output line, so a selection inside a block keeps its depth. */
  baseIndent: string;
}

/** 'css' or 'js' when `range` (not empty) lies inside a <style> or JavaScript <script> of an HTML or EJS document. */
export function embeddedIn(document: vscode.TextDocument, range: vscode.Range): 'css' | 'js' | undefined {
  const language = languageFor(document.languageId, document.fileName);
  if ((language !== 'html' && language !== 'ejs') || range.isEmpty) return undefined;
  return embeddedAt(document.getText(), document.offsetAt(range.start), document.offsetAt(range.end), language === 'ejs');
}

/** The <style> or JavaScript <script> that a selection in an HTML/EJS file covers whole, start and end tags included. */
function wholeElement(document: vscode.TextDocument, range: vscode.Range): ReturnType<typeof embeddedElementAt> {
  const language = languageFor(document.languageId, document.fileName);
  if ((language !== 'html' && language !== 'ejs') || range.isEmpty) return undefined;
  return embeddedElementAt(document.getText(), document.offsetAt(range.start), document.offsetAt(range.end), language === 'ejs');
}

/** 'css' or 'js' for code selected inside a <style> or <script>, or for a whole such element selected with its tags. */
export function selectionLanguage(document: vscode.TextDocument, range: vscode.Range): 'css' | 'js' | undefined {
  return embeddedIn(document, range) ?? wholeElement(document, range)?.kind;
}

/**
 * A selection that covers a whole <style> or <script> element, tags included, is narrowed to the
 * lines between the tags, so the CSS or JavaScript commands work on that code (and the user sees what).
 */
export function narrowToEmbedded(editor: vscode.TextEditor): void {
  const element = wholeElement(editor.document, editor.selection);
  if (!element) return;
  const text = editor.document.getText();
  let from = element.from;
  let to = element.to;
  // Whole lines: skip the line break after the start tag, stop before the end tag's own line.
  from += /^\r?\n/.exec(text.slice(from, to))?.[0].length ?? 0;
  to -= /\r?\n[ \t]*$/.exec(text.slice(from, to))?.[0].length ?? 0;
  if (to <= from) return; // nothing between the tags
  editor.selection = new vscode.Selection(editor.document.positionAt(from), editor.document.positionAt(to));
}

/** The active editor when it holds CSS: a CSS file, or CSS selected inside a <style> of an HTML or EJS file. */
export function activeCssEditor(): vscode.TextEditor | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showInformationMessage('CSS Power Compressor: open a CSS file first.');
    return undefined;
  }
  narrowToEmbedded(editor);
  if (editor.document.languageId !== 'css' && embeddedIn(editor.document, editor.selection) !== 'css') {
    void vscode.window.showWarningMessage(`CSS Power Compressor: this command uses the CSS layouts. It works on CSS files, and on CSS you select inside a <style> element of an HTML or EJS file; this file is ${editor.document.languageId}. Use Format or Minify from the action menu instead.`);
    return undefined;
  }
  return editor;
}

/** A selected part of CSS (in a CSS file, or in a <style>) must be whole rules or declarations; throws otherwise. */
function checkCssSelection(target: Target): void {
  if (!target.isSelection) return;
  const document = target.document;
  const text = document.getText();
  const [start, end] = [document.offsetAt(target.range.start), document.offsetAt(target.range.end)];
  const language = languageFor(document.languageId, document.fileName);
  const style = language === 'html' || language === 'ejs' ? embeddedElementHolding(text, start, end, language === 'ejs') : undefined;
  assertWholeCssStatements(text, start, end, style?.from ?? 0, style?.to ?? text.length);
}

/**
 * Layout-only formatting widens a CSS selection, as VS Code's formatters widen a range: when it is
 * not whole rules or declarations, or does not parse alone (a block opened or closed outside it), it
 * grows to whole lines with balanced braces, inside its <style> when it has one. Optimization never
 * widens: it keeps the exact selection or refuses.
 */
export function widenForLayout(target: Target): Target {
  if (!target.isSelection) return target;
  try {
    checkCssSelection(target);
    parse(target.document.getText(target.range));
    return target;
  } catch {
    // widened below
  }
  const document = target.document;
  const text = document.getText();
  const [start, end] = [document.offsetAt(target.range.start), document.offsetAt(target.range.end)];
  const language = languageFor(document.languageId, document.fileName);
  const style = language === 'html' || language === 'ejs' ? embeddedElementHolding(text, start, end, language === 'ejs') : undefined;
  const [lo, hi] = [style?.from ?? 0, style?.to ?? text.length];
  const base = document.positionAt(lo).line;
  const lastLine = target.range.end.character === 0 && target.range.end.line > target.range.start.line ? target.range.end.line - 1 : target.range.end.line;
  const [first, last] = balanceLines(text.slice(lo, hi).replace(/\r\n/g, '\n'), target.range.start.line - base, lastLine - base, false);
  const lines = (f: number, l: number): Target => {
    const from = Math.max(lo, document.offsetAt(new vscode.Position(f + base, 0)));
    const to = Math.min(hi, document.offsetAt(document.lineAt(l + base).range.end));
    return targetFor(document, new vscode.Range(document.positionAt(from), document.positionAt(to)));
  };
  // A selector list or a value written over several lines (`grid-template-areas`) can still be cut:
  // take the nearest lines up and down that make whole statements.
  const maxLine = document.positionAt(hi).line - base;
  for (let grow = 0; grow <= 20; grow++) {
    for (let up = 0; up <= grow; up++) {
      const [f, l] = [first - up, last + grow - up];
      if (f < 0 || l > maxLine) continue;
      const candidate = lines(f, l);
      try {
        checkCssSelection(candidate);
        parse(document.getText(candidate.range));
        return candidate;
      } catch {
        // try a wider range
      }
    }
  }
  return lines(first, last);
}

/** Format Document/Selection with the CSS engine: layout only, never optimization. */
export async function cssFormatEdits(document: vscode.TextDocument, range: vscode.Range | undefined, options: vscode.FormattingOptions): Promise<vscode.TextEdit[]> {
  if (range && !document.getText(range).trim()) return []; // only whitespace selected: nothing to format
  const target: Target = range ? widenForLayout(targetFor(document, range)) : { document, range: fullRange(document), isSelection: false, baseIndent: '' };
  const preset: Preset = { id: 'format', label: 'Format', description: '', mode: formatMode(), level: 'none', comments: 'preserveAll', builtIn: true };
  const original = document.getText(target.range);
  try {
    checkCssSelection(target);
    const result = await transform(original, buildOptions(preset, document, { tabSize: options.tabSize, insertSpaces: options.insertSpaces }));
    return [vscode.TextEdit.replace(target.range, adaptOutput(result.output, target, original))];
  } catch (error) {
    reportError(error, target, 'CSS', false);
    return [];
  }
}

export function fullRange(document: vscode.TextDocument): vscode.Range {
  return new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
}

export function targetFor(document: vscode.TextDocument, selection?: vscode.Range): Target {
  if (!selection || selection.isEmpty) return { document, range: fullRange(document), isSelection: false, baseIndent: '' };
  const line = document.lineAt(selection.start.line);
  const indent = line.text.slice(0, line.firstNonWhitespaceCharacterIndex);
  // A selection that starts in the leading whitespace covers whole lines: re-indent them.
  if (selection.start.character <= indent.length) {
    return { document, range: new vscode.Range(selection.start.line, 0, selection.end.line, selection.end.character), isSelection: true, baseIndent: indent };
  }
  return { document, range: selection, isSelection: true, baseIndent: '' };
}

/** Fits engine output into the target: selection indentation, trailing newline, document line endings. */
export function adaptOutput(output: string, target: Target, original: string): string {
  let out = output.replace(/\r\n/g, '\n');
  if (target.isSelection) {
    out = out.replace(/\n+$/, '');
    if (target.baseIndent) out = out.split('\n').map((l) => (l ? target.baseIndent + l : l)).join('\n');
    if (/\r?\n$/.test(original)) out += '\n';
  }
  return target.document.eol === vscode.EndOfLine.CRLF ? out.replace(/\n/g, '\r\n') : out;
}

export const formatBytes = (n: number): string => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);

export function describeSavings(r: Pick<TransformResult, 'originalBytes' | 'outputBytes'>): string {
  const saved = r.originalBytes - r.outputBytes;
  const pct = r.originalBytes === 0 ? 0 : (saved / r.originalBytes) * 100;
  return `${formatBytes(r.originalBytes)} → ${formatBytes(r.outputBytes)} (${saved >= 0 ? '−' : '+'}${Math.abs(pct).toFixed(1)}%)`;
}

let channel: vscode.LogOutputChannel | undefined;
/** Output › CSS Power Compressor. Created on first use; never receives file contents. */
export const log = (): vscode.LogOutputChannel => (channel ??= vscode.window.createOutputChannel('CSS Power Compressor', { log: true }));
export function disposeLog(): void {
  channel?.dispose();
  channel = undefined;
}

/**
 * Shows a parse or engine error. The document is never modified when this runs. `interactive: false`
 * (Format Document providers, so also format-on-save) logs it and shows a status-bar note instead of a pop-up.
 */
export function reportError(error: unknown, target: Target, language = 'CSS', interactive = true): void {
  const detail = error instanceof Error ? error.message : String(error);
  log().error(`${language} in ${target.document.uri.path}: ${redactForLog(detail)}`);
  if (!interactive) {
    vscode.window.setStatusBarMessage('CSS Power Compressor: could not format (see Output › CSS Power Compressor)', 6000);
    return;
  }
  if (isParseError(error) && error.line !== undefined) {
    const line = target.range.start.line + error.line - 1;
    const column = (error.line === 1 ? target.range.start.character : 0) + (error.column ?? 1) - 1;
    void vscode.window
      .showErrorMessage(`CSS Power Compressor: the ${language} could not be parsed, so your file was left unchanged. ${error.reason} at line ${line + 1}, column ${column + 1}.`, 'Go to Error')
      .then((choice) => {
        if (choice) {
          const pos = new vscode.Position(line, column);
          void vscode.window.showTextDocument(target.document, { selection: new vscode.Range(pos, pos) });
        }
      });
    return;
  }
  void vscode.window.showErrorMessage(`CSS Power Compressor: ${detail} Your file was left unchanged.`);
}

/** Runs the engine; for large inputs shows a cancellable notification. Returns undefined when cancelled. */
export async function compute(target: Target, preset: Preset, indentation: Indentation): Promise<{ result: TransformResult; text: string; version: number } | undefined> {
  const version = target.document.version;
  const original = target.document.getText(target.range);
  checkCssSelection(target);
  const options = buildOptions(preset, target.document, indentation);
  const done = (result: TransformResult): { result: TransformResult; text: string; version: number } => ({ result, text: adaptOutput(result.output, target, original), version });
  const size = Buffer.byteLength(original, 'utf8');
  if (size > maxFileSizeBytes()) {
    const go = await vscode.window.showWarningMessage(`This CSS is ${formatBytes(size)}, above the performance.maxFileSizeKB limit. Processing may take a while. Continue?`, { modal: true }, 'Continue');
    if (go !== 'Continue') return undefined;
  }
  if (size < largeFileThresholdBytes() || !workerScript) return done(await transform(original, options));
  const script = workerScript;
  // Large inputs run in a worker thread: the extension host stays responsive and Cancel stops the work at once.
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `CSS Power Compressor: ${preset.label} (${formatBytes(size)})…`, cancellable: true },
    async (_progress, token) => {
      const result = await runInWorker(script, original, options, token);
      return result ? done(result) : undefined;
    },
  );
}

/** Replaces the target text as one undoable edit. Refuses if the document changed since `version`. */
export async function applyText(context: vscode.ExtensionContext, target: Target, text: string, version: number, makeBackup: boolean): Promise<boolean> {
  const doc = target.document;
  if (doc.isClosed) {
    void vscode.window.showErrorMessage('CSS Power Compressor: the document was closed; nothing was changed.');
    return false;
  }
  if (doc.version !== version) {
    void vscode.window.showWarningMessage('CSS Power Compressor: the document changed while it was being processed, so nothing was applied. Run the command again.');
    return false;
  }
  if (doc.getText(target.range) === text) {
    vscode.window.setStatusBarMessage('CSS Power Compressor: already in this format, nothing to change.', 4000);
    return true;
  }
  if (makeBackup) {
    try {
      await writeBackup(context.globalStorageUri, doc);
    } catch (error) {
      const go = await vscode.window.showWarningMessage(`Could not save a backup (${String(error)}). Apply anyway? Undo (Ctrl+Z) still works.`, { modal: true }, 'Apply');
      if (go !== 'Apply') return false;
    }
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, target.range, text);
  if (!(await vscode.workspace.applyEdit(edit))) {
    void vscode.window.showErrorMessage('CSS Power Compressor: VS Code rejected the edit; nothing was changed.');
    return false;
  }
  return true;
}

export function showWarnings(warnings: readonly string[]): void {
  for (const w of warnings) void vscode.window.showWarningMessage(`CSS Power Compressor: ${w}`);
}

/** Runs a preset on the active CSS editor: straight to the document, or through the preview panel. */
export async function executePreset(
  context: vscode.ExtensionContext,
  preset: Preset,
  openPreview: (editor: vscode.TextEditor, target: Target, preset: Preset) => void,
  preview = previewBeforeApply(),
): Promise<boolean> {
  const editor = activeCssEditor();
  if (!editor) return false;
  const selected = targetFor(editor.document, editor.selection);
  if (selected.isSelection && !editor.document.getText(selected.range).trim()) {
    vscode.window.setStatusBarMessage('CSS Power Compressor: only whitespace is selected; nothing to change.', 4000);
    return false;
  }
  const target = presetLevel(preset) === 'none' ? widenForLayout(selected) : selected;
  if (preview) {
    openPreview(editor, target, preset);
    return false;
  }
  try {
    const computed = await compute(target, preset, indentationFor(editor.document, editor));
    if (!computed) return false;
    showWarnings(computed.result.warnings);
    const applied = await applyText(context, target, computed.text, computed.version, backupEnabled() && presetLevel(preset) !== 'none');
    if (applied) vscode.window.setStatusBarMessage(`CSS Power Compressor: ${preset.label} — ${describeSavings(computed.result)}`, 6000);
    return applied;
  } catch (error) {
    reportError(error, target);
    return false;
  }
}
