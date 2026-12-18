import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { resolveToggles, RISKY_TOGGLES } from '../compressor/optimizer';
import { TOGGLE_INFO } from '../compressor/toggleInfo';
import { allPresets, backupEnabled, customPresets, indentationFor, presetLevel, saveCustomPresets, settingsOverrides } from '../config/settings';
import { OPTIMIZER_TOGGLES, type CommentMode, type FormatMode, type OptimizationLevel, type OptimizerOverrides, type Preset, type TransformResult } from '../types';
import { applyText, compute, describeSavings, reportError, showWarnings, type Target } from '../commands/run';
import { CssParseError } from '../engine';

const MODES: readonly FormatMode[] = ['minify', 'oneRulePerLine', 'structured', 'pretty', 'custom'];
const LEVELS: readonly OptimizationLevel[] = ['none', 'conservative', 'standard', 'advanced', 'aggressive'];
const COMMENTS: readonly CommentMode[] = ['preserveAll', 'preserveImportant', 'removeAll'];
/** Larger texts are shown truncated; Apply and Copy always use the full result. */
const DISPLAY_LIMIT = 200_000;

interface PanelState {
  presetId: string;
  mode: FormatMode;
  level: OptimizationLevel;
  comments: CommentMode;
  overrides: OptimizerOverrides;
}

function stateFor(preset: Preset): PanelState {
  return {
    presetId: preset.id,
    mode: preset.mode,
    level: presetLevel(preset),
    comments: preset.comments ?? vscode.workspace.getConfiguration('cssPowerCompressor').get<CommentMode>('comments.mode', 'preserveAll'),
    overrides: { ...settingsOverrides(), ...preset.overrides },
  };
}

/** Validates a state sent by the webview. */
function parseState(value: unknown): PanelState | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.presetId !== 'string') return undefined;
  if (!MODES.includes(v.mode as FormatMode) || !LEVELS.includes(v.level as OptimizationLevel) || !COMMENTS.includes(v.comments as CommentMode)) return undefined;
  const overrides: OptimizerOverrides = {};
  if (typeof v.overrides === 'object' && v.overrides !== null) {
    for (const t of OPTIMIZER_TOGGLES) {
      const b = (v.overrides as Record<string, unknown>)[t];
      if (typeof b === 'boolean') overrides[t] = b;
    }
  }
  return { presetId: v.presetId, mode: v.mode as FormatMode, level: v.level as OptimizationLevel, comments: v.comments as CommentMode, overrides };
}

const truncate = (s: string): string => (s.length > DISPLAY_LIMIT ? s.slice(0, DISPLAY_LIMIT) : s);

export class PreviewPanel {
  static current: PreviewPanel | undefined;

  private state: PanelState;
  private readonly initial: PanelState;
  private last: { request: number; text: string; version: number; result: TransformResult } | undefined;
  private request = 0;
  private readonly disposables: vscode.Disposable[] = [];

  static show(context: vscode.ExtensionContext, editor: vscode.TextEditor, target: Target, preset: Preset): PreviewPanel {
    PreviewPanel.current?.dispose();
    PreviewPanel.current = new PreviewPanel(context, editor, target, preset);
    return PreviewPanel.current;
  }

  private readonly panel: vscode.WebviewPanel;

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly editor: vscode.TextEditor,
    private readonly target: Target,
    preset: Preset,
  ) {
    this.initial = stateFor(preset);
    this.state = { ...this.initial, overrides: { ...this.initial.overrides } };
    const name = target.document.uri.path.split('/').pop() ?? 'CSS';
    this.panel = vscode.window.createWebviewPanel('cssPowerCompressor.preview', `CSS Preview: ${name}`, vscode.ViewColumn.Beside, {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
    });
    this.panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
    this.panel.webview.html = this.html();
    this.disposables.push(
      this.panel.webview.onDidReceiveMessage((m: unknown) => void this.handleMessage(m)),
      this.panel.onDidDispose(() => this.dispose()),
      vscode.workspace.onDidCloseTextDocument((d) => {
        if (d === target.document) this.panel.dispose();
      }),
    );
  }

  dispose(): void {
    if (PreviewPanel.current === this) PreviewPanel.current = undefined;
    this.disposables.splice(0).forEach((d) => d.dispose());
    this.panel.dispose();
  }

  private post(message: Record<string, unknown>): void {
    void this.panel.webview.postMessage(message);
  }

  private presetFromState(): Preset {
    return { id: 'panel', label: 'Preview', description: '', mode: this.state.mode, level: this.state.level, comments: this.state.comments, overrides: this.state.overrides, builtIn: false };
  }

  /** Handles a message from the webview. Public so integration tests can drive the panel. */
  async handleMessage(message: unknown): Promise<void> {
    if (typeof message !== 'object' || message === null) return;
    const m = message as { type?: unknown; state?: unknown };
    switch (m.type) {
      case 'ready':
        this.post({
          type: 'init',
          file: this.target.document.uri.path.split('/').pop(),
          isSelection: this.target.isSelection,
          presets: allPresets().map((p) => ({ ...stateFor(p), label: p.label, description: p.description })),
          toggles: TOGGLE_INFO.map((t) => ({ ...t, risky: RISKY_TOGGLES.includes(t.id) })),
          state: this.state,
        });
        await this.recompute();
        return;
      case 'update': {
        const state = parseState(m.state);
        if (state) {
          this.state = state;
          await this.recompute();
        }
        return;
      }
      case 'apply':
        await this.apply();
        return;
      case 'cancel':
        this.dispose();
        return;
      case 'copy':
        if (this.last) {
          await vscode.env.clipboard.writeText(this.last.text);
          this.post({ type: 'notice', text: 'Output copied to the clipboard.' });
        }
        return;
      case 'reset':
        this.state = { ...this.initial, overrides: { ...this.initial.overrides } };
        this.post({ type: 'state', state: this.state });
        await this.recompute();
        return;
      case 'savePreset':
        await this.savePreset();
        return;
      default:
        return;
    }
  }

  private async recompute(): Promise<boolean> {
    const request = ++this.request;
    const original = this.target.document.getText(this.target.range);
    const toggles = resolveToggles(this.state.level, this.state.overrides);
    try {
      const computed = await compute(this.target, this.presetFromState(), indentationFor(this.target.document, this.editor));
      if (!computed || request !== this.request) return false;
      this.last = { request, ...computed };
      this.post({
        type: 'result',
        original: truncate(original),
        output: truncate(computed.text),
        truncated: original.length > DISPLAY_LIMIT || computed.text.length > DISPLAY_LIMIT,
        originalBytes: computed.result.originalBytes,
        outputBytes: computed.result.outputBytes,
        summary: describeSavings(computed.result),
        warnings: computed.result.warnings,
        toggles,
      });
      return true;
    } catch (error) {
      if (request !== this.request) return false;
      this.last = undefined;
      const text = error instanceof CssParseError ? `The CSS could not be parsed: ${error.message}. Nothing will be applied.` : String(error instanceof Error ? error.message : error);
      this.post({ type: 'result', original: truncate(original), output: '', error: text, toggles });
      return false;
    }
  }

  private async apply(): Promise<void> {
    if (!this.last || this.last.version !== this.target.document.version) {
      if (!(await this.recompute()) || !this.last) {
        if (!this.last) reportError(new Error('There is no valid result to apply.'), this.target);
        return;
      }
    }
    const { text, version, result } = this.last;
    showWarnings(result.warnings);
    if (await applyText(this.context, this.target, text, version, backupEnabled() && this.state.level !== 'none')) {
      vscode.window.setStatusBarMessage(`CSS Power Compressor: applied — ${describeSavings(result)}`, 6000);
      this.dispose();
    }
  }

  private async savePreset(): Promise<void> {
    const existing = customPresets();
    const name = await vscode.window.showInputBox({
      title: 'Save as Preset',
      prompt: 'Name for this combination of format, optimization and comments',
      validateInput: (v) => (v.trim() === '' ? 'Enter a name.' : existing.some((p) => p.label === v.trim()) ? 'A preset with this name exists.' : undefined),
    });
    if (!name) return;
    const preset: Preset = { ...this.presetFromState(), id: `user:${name.trim()}`, label: name.trim(), description: 'Custom preset' };
    await saveCustomPresets([...existing, preset]);
    this.state.presetId = preset.id;
    this.post({ type: 'presets', presets: allPresets().map((p) => ({ ...stateFor(p), label: p.label, description: p.description })), state: this.state });
    void vscode.window.showInformationMessage(`Saved preset "${preset.label}" to your user settings.`);
  }

  private html(): string {
    const webview = this.panel.webview;
    const media = (file: string): vscode.Uri => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', file));
    const nonce = randomBytes(16).toString('hex');
    const option = (value: string, label: string): string => `<option value="${value}">${label}</option>`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${media('panel.css')}">
<title>CSS Power Compressor Preview</title>
</head>
<body>
<header class="topBar">
  <div class="brand"><img src="${media('icon.png')}" alt="" width="28" height="28"><div><h1>CSS Power Compressor</h1><p id="file" class="fileName"></p></div></div>
  <div class="actions">
    <button type="button" id="apply" class="primary" title="Replace the CSS in the editor (Ctrl+Enter)">Apply</button>
    <button type="button" id="cancel" class="secondary">Cancel</button>
    <button type="button" id="copy" class="secondary">Copy Output</button>
    <button type="button" id="reset" class="secondary">Reset</button>
    <button type="button" id="save" class="secondary">Save as Preset…</button>
  </div>
</header>
<main>
  <section class="controls" aria-label="Options">
    <label>Preset<select id="preset"></select></label>
    <label>Format<select id="mode">${option('minify', 'Full single-line minify')}${option('oneRulePerLine', 'One rule per line')}${option('structured', 'Structured media query')}${option('pretty', 'Standard pretty CSS')}${option('custom', 'Custom (settings)')}</select></label>
    <label>Optimization<select id="level">${option('none', 'None (format only)')}${option('conservative', 'Conservative')}${option('standard', 'Standard')}${option('advanced', 'Advanced (maximum safe)')}${option('aggressive', 'Aggressive (risky)')}</select></label>
    <label>Comments<select id="comments">${option('preserveAll', 'Preserve all')}${option('preserveImportant', 'Keep license /*! */ only')}${option('removeAll', 'Remove all')}</select></label>
  </section>
  <p id="levelNote" class="note" role="note"></p>
  <details id="advanced"><summary>Advanced optimizations</summary><div id="toggles" class="toggleGroups"></div></details>
  <section class="stats" aria-live="polite">
    <div><span class="statLabel">Original</span><span id="statOriginal" class="statValue">–</span></div>
    <div><span class="statLabel">Result</span><span id="statOutput" class="statValue">–</span></div>
    <div><span class="statLabel">Saved</span><span id="statSaved" class="statValue">–</span></div>
    <div><span class="statLabel">Reduction</span><span id="statPercent" class="statValue">–</span></div>
  </section>
  <div id="error" class="errorBox" role="alert" hidden></div>
  <p id="notice" class="notice" role="status"></p>
  <section class="panes">
    <div class="pane"><label for="original">Original</label><textarea id="original" readonly spellcheck="false" wrap="off"></textarea></div>
    <div class="pane"><label for="output">Result</label><textarea id="output" readonly spellcheck="false" wrap="off"></textarea></div>
  </section>
</main>
<script nonce="${nonce}" src="${media('panel.js')}"></script>
</body>
</html>`;
  }
}
