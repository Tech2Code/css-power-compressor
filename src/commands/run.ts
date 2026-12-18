import * as vscode from 'vscode';
import { transform } from '../engine';
import { isParseError } from '../errors';
import { backupEnabled, buildOptions, indentationFor, largeFileThresholdBytes, maxFileSizeBytes, presetLevel, previewBeforeApply, type Indentation } from '../config/settings';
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

export function activeCssEditor(): vscode.TextEditor | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showInformationMessage('CSS Power Compressor: open a CSS file first.');
    return undefined;
  }
  if (editor.document.languageId !== 'css') {
    void vscode.window.showWarningMessage(`CSS Power Compressor: this command uses the CSS layouts and works on CSS files; this file is ${editor.document.languageId}. Use Format or Minify from the action menu instead.`);
    return undefined;
  }
  return editor;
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

/** Shows a parse or engine error. The document is never modified when this runs. */
export function reportError(error: unknown, target: Target, language = 'CSS'): void {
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
  const message = error instanceof Error ? error.message : String(error);
  void vscode.window.showErrorMessage(`CSS Power Compressor: ${message} Your file was left unchanged.`);
}

/** Runs the engine; for large inputs shows a cancellable notification. Returns undefined when cancelled. */
export async function compute(target: Target, preset: Preset, indentation: Indentation): Promise<{ result: TransformResult; text: string; version: number } | undefined> {
  const version = target.document.version;
  const original = target.document.getText(target.range);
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
  const target = targetFor(editor.document, editor.selection);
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
