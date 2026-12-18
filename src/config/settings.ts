import * as vscode from 'vscode';
import { builtInLayout } from '../formatter/layouts';
import { BUILT_IN_PRESETS, parseCustomPreset } from '../presets';
import type { CommentMode, FormatMode, Layout, OptimizationLevel, OptimizerOverrides, Preset, TransformOptions } from '../types';

export const SECTION = 'cssPowerCompressor';

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration(SECTION);

export interface Indentation {
  tabSize: number;
  insertSpaces: boolean;
}

/** Indentation of an editor, or of the editor settings for a document that is not visible. */
export function indentationFor(document: vscode.TextDocument, editor?: vscode.TextEditor): Indentation {
  if (editor) {
    const { tabSize, insertSpaces } = editor.options;
    if (typeof tabSize === 'number' && typeof insertSpaces === 'boolean') return { tabSize, insertSpaces };
  }
  const editorConfig = vscode.workspace.getConfiguration('editor', document);
  return { tabSize: editorConfig.get<number>('tabSize', 2), insertSpaces: editorConfig.get<boolean>('insertSpaces', true) };
}

const clampInt = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(value)));

/** The user's `custom.*` layout. */
export function customLayout(): Layout {
  const c = config();
  const useTabs = c.get<string>('custom.indentStyle', 'space') === 'tab';
  return {
    indent: useTabs ? '\t' : ' '.repeat(clampInt(c.get<number>('custom.indentSize', 2), 0, 8)),
    singleLine: c.get<boolean>('custom.singleLine', false),
    spaceBeforeBrace: c.get<boolean>('custom.spaceBeforeBrace', true),
    spaceAfterColon: c.get<boolean>('custom.spaceAfterColon', true),
    spaceAroundCombinators: c.get<boolean>('custom.spaceAroundCombinators', true),
    selectorsOnSeparateLines: c.get<boolean>('custom.selectorsOnSeparateLines', true),
    leafRules: c.get<string>('custom.declarations', 'perLine') === 'inline' ? 'inline' : 'expanded',
    nestedBlocks: c.get<string>('custom.nestedBlocks', 'expanded') === 'inline' ? 'inline' : 'expanded',
    blankLinesBetweenRules: clampInt(c.get<number>('custom.blankLinesBetweenRules', 1), 0, 3),
    blankLinesAroundBlocks: clampInt(c.get<number>('custom.blankLinesAroundBlocks', 1), 0, 3),
    blankLineBeforeComments: c.get<boolean>('custom.blankLineBeforeComments', false),
    commentSpacing: c.get<string>('custom.commentSpacing', 'preserve') === 'padded' ? 'padded' : 'preserve',
    trailingSemicolon: c.get<boolean>('custom.trailingSemicolon', true),
    finalNewline: c.get<boolean>('custom.finalNewline', true),
  };
}

export function layoutFor(mode: FormatMode, indentation: Indentation): Layout {
  if (mode === 'custom') return customLayout();
  return builtInLayout(mode, indentation.insertSpaces ? ' '.repeat(indentation.tabSize) : '\t');
}

export function customPresets(): Preset[] {
  const raw = config().get<unknown[]>('customPresets', []);
  return (Array.isArray(raw) ? raw : []).map(parseCustomPreset).filter((p): p is Preset => p !== undefined);
}

export function allPresets(): Preset[] {
  return [...BUILT_IN_PRESETS, ...customPresets()];
}

export function findPreset(id: string): Preset | undefined {
  return allPresets().find((p) => p.id === id);
}

export function defaultPreset(): Preset {
  return findPreset(config().get<string>('defaultPreset', 'production')) ?? BUILT_IN_PRESETS[0];
}

export const optimizationLevel = (): OptimizationLevel => config().get<OptimizationLevel>('optimization.level', 'advanced');
export const formatMode = (): FormatMode => config().get<FormatMode>('formatMode', 'pretty');

/** The level a preset runs at: the Custom preset takes it from settings. */
export const presetLevel = (preset: Preset): OptimizationLevel => (preset.id === 'custom' ? optimizationLevel() : preset.level);

export function settingsOverrides(): OptimizerOverrides {
  const raw = config().get<Record<string, unknown>>('optimization.overrides', {});
  const result: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw ?? {})) if (typeof v === 'boolean') result[k] = v;
  return result;
}

/** Turns a preset into engine options for one document. */
export function buildOptions(preset: Preset, document: vscode.TextDocument, indentation: Indentation): TransformOptions {
  const c = config();
  // Reading the project's browserslist config can load shareable configs from node_modules: trusted workspaces only.
  const from = vscode.workspace.isTrusted && document.uri.scheme === 'file' ? document.uri.fsPath : undefined;
  return {
    layout: layoutFor(preset.mode, indentation),
    level: presetLevel(preset),
    overrides: { ...settingsOverrides(), ...preset.overrides },
    comments: preset.comments ?? c.get<CommentMode>('comments.mode', 'preserveAll'),
    preserveCommentPatterns: c.get<string[]>('comments.preservePatterns', []),
    browserslist: c.get<string>('browserslist', '').trim() || undefined,
    from,
  };
}

export const previewBeforeApply = (): boolean => config().get<boolean>('previewBeforeApply', false);
export const backupEnabled = (): boolean => config().get<boolean>('backup.enabled', true);
export const largeFileThresholdBytes = (): number => config().get<number>('performance.largeFileThresholdKB', 500) * 1024;
export const maxFileSizeBytes = (): number => config().get<number>('performance.maxFileSizeKB', 10240) * 1024;
export const showReleaseNotes = (): boolean => config().get<boolean>('showReleaseNotes', true);

/** Saves user presets to user (global) settings; workspace settings are never written. */
export async function saveCustomPresets(presets: readonly Preset[]): Promise<void> {
  const stored = presets.map((p) => ({ name: p.label, mode: p.mode, level: p.level, comments: p.comments, overrides: p.overrides }));
  await config().update('customPresets', stored, vscode.ConfigurationTarget.Global);
}

/** Resets every setting of this extension in user settings. */
export async function restoreDefaults(keepCustomPresets: boolean): Promise<void> {
  const c = config();
  const pkg = vscode.extensions.getExtension(EXTENSION_ID)?.packageJSON as { contributes?: { configuration?: { properties?: Record<string, unknown> } } } | undefined;
  const keys = Object.keys(pkg?.contributes?.configuration?.properties ?? {}).map((k) => k.slice(SECTION.length + 1));
  for (const key of keys) {
    if (keepCustomPresets && key === 'customPresets') continue;
    await c.update(key, undefined, vscode.ConfigurationTarget.Global);
  }
}

export const EXTENSION_ID = 'csspowertools.css-power-compressor';
