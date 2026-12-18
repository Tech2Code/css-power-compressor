import * as vscode from 'vscode';
import { activeCodeEditor, registerCodeFormatting, runCode, setLanguagesScript, showCodeMenu } from './commands/code';
import {
  activeCssEditor, adaptOutput, executePreset, fullRange, reportError, setWorkerScript, targetFor, type Target,
} from './commands/run';
import {
  customPresets, defaultPreset, findPreset, formatMode, optimizationLevel, restoreDefaults, saveCustomPresets, showReleaseNotes, buildOptions,
} from './config/settings';
import { transform } from './engine';
import { BUILT_IN_PRESETS } from './presets';
import type { Preset } from './types';
import { PreviewPanel } from './ui/panel';
import { listBackups } from './utils/backup';

const DOCS: readonly { label: string; file: string }[] = [
  { label: 'README', file: 'README.md' },
  { label: 'Features', file: 'docs/FEATURES.md' },
  { label: 'Compression Guide', file: 'docs/COMPRESSION-GUIDE.md' },
  { label: 'Formatting Guide', file: 'docs/FORMATTING-GUIDE.md' },
  { label: 'Settings', file: 'docs/SETTINGS.md' },
  { label: 'Installation & Updates', file: 'docs/INSTALLATION.md' },
  { label: 'FAQ', file: 'docs/FAQ.md' },
  { label: 'Changelog', file: 'CHANGELOG.md' },
];

/** Returned from activate(); used by the integration tests. */
export interface ExtensionApi {
  currentPanel(): PreviewPanel | undefined;
  storageUri: vscode.Uri;
}

const builtIn = (id: string): Preset => {
  const preset = BUILT_IN_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Missing built-in preset ${id}`);
  return preset;
};

/** Formatting through VS Code's Format Document/Selection: layout only, never optimization. */
async function formatEdits(document: vscode.TextDocument, range: vscode.Range | undefined, options: vscode.FormattingOptions): Promise<vscode.TextEdit[]> {
  const target: Target = range ? targetFor(document, range) : { document, range: fullRange(document), isSelection: false, baseIndent: '' };
  const preset: Preset = { id: 'format', label: 'Format', description: '', mode: formatMode(), level: 'none', comments: 'preserveAll', builtIn: true };
  const original = document.getText(target.range);
  try {
    const result = await transform(original, buildOptions(preset, document, { tabSize: options.tabSize, insertSpaces: options.insertSpaces }));
    return [vscode.TextEdit.replace(target.range, adaptOutput(result.output, target, original))];
  } catch (error) {
    reportError(error, target);
    return [];
  }
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
  setWorkerScript(vscode.Uri.joinPath(context.extensionUri, 'dist', 'worker.js').fsPath);
  setLanguagesScript(vscode.Uri.joinPath(context.extensionUri, 'dist', 'languages', 'index.js').fsPath);
  const openPreview = (editor: vscode.TextEditor, target: Target, preset: Preset): void => {
    PreviewPanel.show(context, editor, target, preset);
  };
  const run = (preset: Preset, preview?: boolean): Promise<boolean> => executePreset(context, preset, openPreview, preview);
  const register = (id: string, handler: (...args: unknown[]) => unknown): void => {
    context.subscriptions.push(vscode.commands.registerCommand(`cssPowerCompressor.${id}`, handler));
  };

  // Minify and Format follow the file: the CSS engine for CSS, Prettier and the minifiers for the rest.
  register('minify', () => {
    const code = activeCodeEditor();
    return code ? runCode(context, code.editor, code.language, 'minify') : run({ id: 'minify', label: 'Minify CSS', description: '', mode: 'minify', level: optimizationLevel(), builtIn: true });
  });
  register('format', () => {
    const code = activeCodeEditor();
    return code ? runCode(context, code.editor, code.language, 'format') : run({ id: 'format', label: 'Format CSS', description: '', mode: formatMode(), level: 'none', builtIn: true });
  });
  register('oneRulePerLine', () => run(builtIn('oneRulePerLine')));
  register('structured', () => run(builtIn('structured')));
  register('customFormat', () => run({ id: 'customFormat', label: 'Custom Formatting', description: '', mode: 'custom', level: 'none', builtIn: true }));
  register('compressWithPreset', () => run(defaultPreset()));
  register('preview', () => (activeCodeEditor() ? showMenu() : run(defaultPreset(), true)));
  register('openPanel', () => run(defaultPreset(), true));
  register('applyPreset', (id: unknown) => {
    const preset = typeof id === 'string' ? findPreset(id) : undefined;
    return preset ? run(preset) : showMenu();
  });
  register('showMenu', () => showMenu());
  register('managePresets', () => managePresets());
  register('restoreDefaults', () => confirmRestoreDefaults());
  register('openDocs', () => openDocs(context));
  register('openBackup', () => openBackup(context));

  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider('css', { provideDocumentFormattingEdits: (doc, options) => formatEdits(doc, undefined, options) }),
    vscode.languages.registerDocumentRangeFormattingEditProvider('css', { provideDocumentRangeFormattingEdits: (doc, range, options) => formatEdits(doc, range, options) }),
  );
  registerCodeFormatting(context);

  async function showMenu(): Promise<void> {
    const code = activeCodeEditor();
    if (code) return showCodeMenu(context, code.editor, code.language);
    if (!activeCssEditor()) return;
    type Item = vscode.QuickPickItem & { preset?: Preset; action?: () => unknown };
    const previewButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('eye'), tooltip: 'Preview before applying' };
    const customSettingsButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('gear'), tooltip: 'Edit custom layout settings' };
    const levelText: Record<string, string> = { none: 'format only', conservative: 'conservative', standard: 'standard', advanced: 'maximum safe', aggressive: 'aggressive ⚠' };
    const presetItem = (p: Preset): Item => ({
      label: `${p.level === 'none' && p.mode !== 'custom' ? '$(list-flat)' : '$(fold)'} ${p.label}`,
      description: p.id === 'custom' ? `custom layout · ${levelText[optimizationLevel()]}` : levelText[p.level],
      detail: p.description,
      preset: p,
      buttons: [previewButton],
    });
    const sep = (label: string): Item => ({ label, kind: vscode.QuickPickItemKind.Separator });
    const user = customPresets();
    // Production first, then the format presets developers use most, then the other compress levels.
    const items: Item[] = [
      sep('Recommended'),
      ...BUILT_IN_PRESETS.filter((p) => p.id === 'production').map(presetItem),
      sep('Format (layout only, values unchanged)'),
      // Preserve Everything matches Readable unless comments.mode removes comments, so the menu leaves it out; the panel and defaultPreset still offer it.
      ...BUILT_IN_PRESETS.filter((p) => p.level === 'none' && p.mode !== 'custom' && p.id !== 'preserveEverything').map(presetItem),
      { label: '$(settings) Custom Formatting', description: 'format only', detail: 'Your own indentation, spacing and blank-line settings (gear button to edit them).', preset: { id: 'customFormat', label: 'Custom Formatting', description: '', mode: 'custom', level: 'none', builtIn: true }, buttons: [previewButton, customSettingsButton] },
      sep('Compress (single line + optimization)'),
      ...BUILT_IN_PRESETS.filter((p) => p.id !== 'production' && (p.level !== 'none' || p.mode === 'custom')).map(presetItem),
      ...(user.length ? [sep('Your presets'), ...user.map(presetItem)] : []),
      sep('More'),
      { label: '$(preview) Open Panel…', detail: 'Preview, compare sizes and fine-tune every optimization.', action: () => run(defaultPreset(), true) },
      { label: '$(bookmark) Manage Custom Presets…', action: () => managePresets() },
      { label: '$(gear) Settings', action: () => vscode.commands.executeCommand('workbench.action.openSettings', '@ext:csspowertools.css-power-compressor') },
      { label: '$(book) Documentation', action: () => openDocs(context) },
    ];
    const pick = vscode.window.createQuickPick<Item>();
    pick.title = 'CSS Power Compressor — CSS file';
    pick.placeholder = 'Choose a CSS preset (eye button previews). In JS, TS, HTML, EJS, JSON… files this menu offers Format and Minify.';
    pick.items = items;
    pick.matchOnDetail = true;
    await new Promise<void>((resolve) => {
      pick.onDidTriggerItemButton((e) => {
        pick.hide();
        if (e.button === customSettingsButton) void vscode.commands.executeCommand('workbench.action.openSettings', 'cssPowerCompressor.custom');
        else if (e.item.preset) void run(e.item.preset, true);
      });
      pick.onDidAccept(() => {
        const item = pick.selectedItems[0];
        pick.hide();
        if (item?.preset) void run(item.preset);
        else if (item?.action) void item.action();
      });
      pick.onDidHide(() => {
        pick.dispose();
        resolve();
      });
      pick.show();
    });
  }

  async function managePresets(): Promise<void> {
    const presets = customPresets();
    if (presets.length === 0) {
      void vscode.window.showInformationMessage('You have no custom presets yet. Open the panel, tune the options and choose "Save as Preset…".', 'Open Panel').then((c) => c && run(defaultPreset(), true));
      return;
    }
    const chosen = await vscode.window.showQuickPick(presets.map((p) => ({ label: p.label, description: `${p.mode} · ${p.level}`, preset: p })), { title: 'Custom Presets', placeHolder: 'Choose a preset' });
    if (!chosen) return;
    const action = await vscode.window.showQuickPick(['Apply', 'Preview', 'Rename', 'Duplicate', 'Delete'], { title: chosen.label });
    const others = presets.filter((p) => p !== chosen.preset);
    const nameInput = (value: string): Thenable<string | undefined> =>
      vscode.window.showInputBox({ value, prompt: 'Preset name', validateInput: (v) => (v.trim() === '' ? 'Enter a name.' : others.some((p) => p.label === v.trim()) ? 'A preset with this name exists.' : undefined) });
    switch (action) {
      case 'Apply':
        await run(chosen.preset, false);
        return;
      case 'Preview':
        await run(chosen.preset, true);
        return;
      case 'Rename': {
        const name = await nameInput(chosen.label);
        if (name) await saveCustomPresets(presets.map((p) => (p === chosen.preset ? { ...p, label: name.trim() } : p)));
        return;
      }
      case 'Duplicate': {
        const name = await nameInput(`${chosen.label} copy`);
        if (name) await saveCustomPresets([...presets, { ...chosen.preset, label: name.trim() }]);
        return;
      }
      case 'Delete': {
        await saveCustomPresets(others);
        const undo = await vscode.window.showInformationMessage(`Deleted preset "${chosen.label}".`, 'Undo');
        if (undo) await saveCustomPresets([...customPresets(), chosen.preset]);
        return;
      }
      default:
        return;
    }
  }

  showWelcomeOrReleaseNotes(context);
  return { currentPanel: () => PreviewPanel.current, storageUri: context.globalStorageUri };
}

async function confirmRestoreDefaults(): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    'Restore all CSS Power Compressor settings to their defaults in your user settings? Workspace settings are not touched.',
    { modal: true },
    'Restore (keep my presets)',
    'Restore everything',
  );
  if (!choice) return;
  await restoreDefaults(choice === 'Restore (keep my presets)');
  void vscode.window.showInformationMessage('CSS Power Compressor settings were restored to their defaults.');
}

/** vsce stores README.md/CHANGELOG.md as readme.md/changelog.md; case-sensitive file systems need the right name. */
async function bundledDoc(context: vscode.ExtensionContext, file: string): Promise<vscode.Uri> {
  const exact = vscode.Uri.joinPath(context.extensionUri, ...file.split('/'));
  try {
    await vscode.workspace.fs.stat(exact);
    return exact;
  } catch {
    return vscode.Uri.joinPath(context.extensionUri, ...file.toLowerCase().split('/'));
  }
}

async function openDocs(context: vscode.ExtensionContext): Promise<void> {
  const pick = await vscode.window.showQuickPick(DOCS.map((d) => ({ label: d.label, file: d.file })), { title: 'CSS Power Compressor Documentation' });
  if (pick) await vscode.commands.executeCommand('markdown.showPreview', await bundledDoc(context, pick.file));
}

async function openBackup(context: vscode.ExtensionContext): Promise<void> {
  const backups = await listBackups(context.globalStorageUri);
  if (backups.length === 0) {
    void vscode.window.showInformationMessage('No backups yet. A backup is saved each time an optimization (not plain formatting) is applied.');
    return;
  }
  const pick = await vscode.window.showQuickPick(
    backups.map((b) => {
      const [stamp, ...rest] = b.name.split('__');
      return { label: rest.join('__'), description: stamp.replace(/T(\d\d)-(\d\d)-(\d\d)-\d+Z$/, ' $1:$2:$3 UTC'), uri: b.uri };
    }),
    { title: 'Open Backup (newest first)', placeHolder: 'The backup opens in an editor; copy what you need back into your file.' },
  );
  if (pick) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(pick.uri), { preview: true });
}

/** First install: open the walkthrough once. Update: one dismissible notice per new version. */
function showWelcomeOrReleaseNotes(context: vscode.ExtensionContext): void {
  if (context.extensionMode === vscode.ExtensionMode.Test) return;
  const version = String((context.extension.packageJSON as { version?: string }).version ?? '');
  const previous = context.globalState.get<string>('lastVersion');
  void context.globalState.update('lastVersion', version);
  if (previous === undefined) {
    void vscode.commands.executeCommand('workbench.action.openWalkthrough', `${context.extension.id}#cssPowerCompressor.welcome`, false);
  } else if (previous !== version && showReleaseNotes()) {
    void vscode.window.showInformationMessage(`CSS Power Compressor was updated to v${version}.`, "What's New").then((choice) => {
      if (choice) void bundledDoc(context, 'CHANGELOG.md').then((uri) => vscode.commands.executeCommand('markdown.showPreview', uri));
    });
  }
}

export function deactivate(): void {
  PreviewPanel.current?.dispose();
}
