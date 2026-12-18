import assert from 'assert/strict';
import * as vscode from 'vscode';
import type { ExtensionApi } from '../../src/extension';

const ID = 'csspowertools.css-power-compressor';
const CSS = '.box {\n  width: 100%;\n  color: red;\n}\n\n.title {\n  font-size: 20px;\n}\n';
const cfg = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('cssPowerCompressor');

let api: ExtensionApi;

async function open(content: string, language = 'css'): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument({ language, content });
  return vscode.window.showTextDocument(doc);
}

const run = (command: string): Thenable<unknown> => vscode.commands.executeCommand(`cssPowerCompressor.${command}`);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('integration', () => {
  before(async () => {
    const ext = vscode.extensions.getExtension<ExtensionApi>(ID);
    assert.ok(ext, 'extension is installed');
    api = await ext.activate();
    // Untitled documents without a newline get the platform EOL (CRLF on Windows); pin LF. CRLF has its own test.
    await vscode.workspace.getConfiguration('files').update('eol', '\n', vscode.ConfigurationTarget.Global);
  });

  afterEach(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    for (const key of ['formatMode', 'optimization.level', 'custom.indentStyle', 'custom.declarations', 'performance.largeFileThresholdKB', 'backup.enabled']) {
      await cfg().update(key, undefined, vscode.ConfigurationTarget.Global);
    }
  });

  describe('contributions', () => {
    it('lists Production CSS first', () => {
      const presets = (vscode.extensions.getExtension(ID)?.packageJSON as { contributes: { configuration: { properties: Record<string, { enum?: string[] }> } } }).contributes.configuration.properties['cssPowerCompressor.defaultPreset'].enum;
      assert.equal(presets?.[0], 'production');
    });

    const extension = (): vscode.Extension<ExtensionApi> => {
      const ext = vscode.extensions.getExtension<ExtensionApi>(ID);
      assert.ok(ext);
      return ext;
    };
    // package.json is untyped JSON; the tests assert on its shape.
    const pkg = (): { contributes: Record<string, any> } => extension().packageJSON; // eslint-disable-line @typescript-eslint/no-explicit-any

    it('lists every command under the "CSS Power Compressor" category', () => {
      for (const c of pkg().contributes.commands as { command: string; category: string }[]) assert.equal(c.category, 'CSS Power Compressor', c.command);
    });

    it('registers every contributed command', async () => {
      const all = await vscode.commands.getCommands(true);
      for (const c of pkg().contributes.commands as { command: string }[]) assert.ok(all.includes(c.command), c.command);
    });

    it('shows its own icon in the editor title bar for CSS files only', async () => {
      const item = (pkg().contributes.menus['editor/title'] as { command: string; when: string; group: string }[])[0];
      assert.equal(item.command, 'cssPowerCompressor.showMenu');
      assert.equal(item.when, 'editorLangId == css');
      assert.equal(item.group, 'navigation');
      const icon = (pkg().contributes.commands as { command: string; icon?: { light: string; dark: string } }[]).find((c) => c.command === item.command)?.icon;
      assert.ok(icon);
      const root = extension().extensionUri;
      for (const file of [icon.light, icon.dark]) await vscode.workspace.fs.stat(vscode.Uri.joinPath(root, file));
    });

    it('adds a CSS-only context submenu', () => {
      const entry = (pkg().contributes.menus['editor/context'] as { submenu: string; when: string }[])[0];
      assert.equal(entry.when, 'editorLangId == css');
      assert.ok((pkg().contributes.menus[entry.submenu] as unknown[]).length >= 6);
    });

    it('keybindings do not collide with VS Code default keybindings', async () => {
      await vscode.commands.executeCommand('workbench.action.openDefaultKeybindingsFile');
      await wait(500);
      const text = vscode.window.activeTextEditor?.document.getText() ?? '';
      assert.ok(text.length > 10000, 'default keybindings loaded');
      const defaults = new Set([...text.matchAll(/"key":\s*"([^"]+)"/g)].map((m) => m[1].toLowerCase()));
      for (const kb of pkg().contributes.keybindings as { key: string }[]) assert.ok(!defaults.has(kb.key.toLowerCase()), `${kb.key} is a default keybinding`);
    });
  });

  describe('editing', () => {
    it('minifies the whole file as one undoable edit, with redo', async () => {
      const editor = await open(CSS);
      await run('minify');
      assert.equal(editor.document.getText(), '.box{width:100%;color:red}.title{font-size:20px}');
      assert.ok(editor.document.isDirty);
      await vscode.commands.executeCommand('undo');
      assert.equal(editor.document.getText(), CSS);
      await vscode.commands.executeCommand('redo');
      assert.equal(editor.document.getText(), '.box{width:100%;color:red}.title{font-size:20px}');
    });

    it('works on unsaved changes of a dirty document', async () => {
      const editor = await open(CSS);
      await editor.edit((e) => e.insert(new vscode.Position(0, 0), '.new{top:0}\n'));
      await run('oneRulePerLine');
      assert.equal(editor.document.getText(), '.new { top: 0; }\n.box { width: 100%; color: red; }\n.title { font-size: 20px; }\n');
    });

    it('formats with structured media query layout', async () => {
      const editor = await open('.a{x:1}@media (max-width:899px){.a{y:2}.b{z:3}}');
      editor.options = { tabSize: 2, insertSpaces: true };
      await run('structured');
      assert.equal(editor.document.getText(), '.a { x: 1; }\n\n@media (max-width:899px) {\n  .a { y: 2; }\n  .b { z: 3; }\n}\n');
    });

    it('Format CSS follows the formatMode setting and the editor indentation', async () => {
      await cfg().update('formatMode', 'pretty', vscode.ConfigurationTarget.Global);
      const editor = await open('.a{x:1}');
      editor.options = { tabSize: 4, insertSpaces: true };
      await run('format');
      assert.equal(editor.document.getText(), '.a {\n    x: 1;\n}\n');
    });

    it('Custom Formatting uses the custom.* settings', async () => {
      await cfg().update('custom.indentStyle', 'tab', vscode.ConfigurationTarget.Global);
      await cfg().update('custom.declarations', 'inline', vscode.ConfigurationTarget.Global);
      const editor = await open('@media print{.a{x:1}}');
      await run('customFormat');
      assert.equal(editor.document.getText(), '@media print {\n\t.a { x: 1; }\n}\n');
    });

    it('formats only the selection and keeps its indentation', async () => {
      const editor = await open('.keep{a:1}\n@media print {\n  .a{x:1;y:2}\n  .b{z:3}\n}\n');
      editor.selection = new vscode.Selection(2, 0, 3, 9);
      await run('format');
      assert.equal(editor.document.getText(), '.keep{a:1}\n@media print {\n  .a {\n    x: 1;\n    y: 2;\n  }\n  .b {\n    z: 3;\n  }\n}\n');
    });

    it('keeps CRLF line endings', async () => {
      const editor = await open('.a{x:1}.b{y:2}');
      await editor.edit((e) => e.setEndOfLine(vscode.EndOfLine.CRLF));
      await run('oneRulePerLine');
      assert.equal(editor.document.getText(), '.a { x: 1; }\r\n.b { y: 2; }\r\n');
    });

    it('leaves the file untouched when the CSS cannot be parsed', async () => {
      const broken = '.a { color: red;\n.b { x';
      const editor = await open(broken);
      const version = editor.document.version;
      await run('minify');
      assert.equal(editor.document.getText(), broken);
      assert.equal(editor.document.version, version, 'no edit was made');
    });

    it('does nothing on non-CSS files', async () => {
      const editor = await open('{"a": 1}', 'json');
      await run('minify');
      assert.equal(editor.document.getText(), '{"a": 1}');
    });

    it('uses the progress path for large inputs', async () => {
      await cfg().update('performance.largeFileThresholdKB', 0, vscode.ConfigurationTarget.Global);
      const editor = await open(CSS);
      await run('minify');
      assert.equal(editor.document.getText(), '.box{width:100%;color:red}.title{font-size:20px}');
    });

    it('backs up the previous content before an optimization', async () => {
      await cfg().update('backup.enabled', true, vscode.ConfigurationTarget.Global);
      const editor = await open('.backup{color:#ff0000}');
      await run('compressWithPreset');
      assert.equal(editor.document.getText(), '.backup{color:red}');
      const dir = vscode.Uri.joinPath(api.storageUri, 'backups');
      const files = await vscode.workspace.fs.readDirectory(dir);
      const contents = await Promise.all(files.map(([name]) => vscode.workspace.fs.readFile(vscode.Uri.joinPath(dir, name))));
      assert.ok(contents.some((c) => Buffer.from(c).toString('utf8') === '.backup{color:#ff0000}'));
    });
  });

  describe('Format Document provider', () => {
    it('provides edits when chosen as the CSS formatter', async () => {
      await vscode.workspace.getConfiguration('', { languageId: 'css' }).update('editor.defaultFormatter', ID, vscode.ConfigurationTarget.Global, true);
      await cfg().update('formatMode', 'oneRulePerLine', vscode.ConfigurationTarget.Global);
      const editor = await open('.a{x:1}.b{y:2}');
      await vscode.commands.executeCommand('editor.action.formatDocument');
      assert.equal(editor.document.getText(), '.a { x: 1; }\n.b { y: 2; }\n');
      await vscode.workspace.getConfiguration('', { languageId: 'css' }).update('editor.defaultFormatter', undefined, vscode.ConfigurationTarget.Global, true);
    });
  });

  describe('preview panel', () => {
    it('opens, recomputes on changes and applies', async () => {
      const editor = await open(CSS);
      await run('preview');
      const panel = api.currentPanel();
      assert.ok(panel, 'panel opened');
      await panel.handleMessage({ type: 'update', state: { presetId: 'modified', mode: 'structured', level: 'none', comments: 'preserveAll', overrides: {} } });
      assert.equal(editor.document.getText(), CSS, 'preview does not change the file');
      await panel.handleMessage({ type: 'apply' });
      assert.equal(editor.document.getText(), '.box { width: 100%; color: red; }\n.title { font-size: 20px; }\n');
      assert.equal(api.currentPanel(), undefined, 'panel closes after Apply');
    });

    it('Cancel closes without changing the file', async () => {
      const editor = await open(CSS);
      await run('openPanel');
      await api.currentPanel()?.handleMessage({ type: 'cancel' });
      assert.equal(api.currentPanel(), undefined);
      assert.equal(editor.document.getText(), CSS);
    });

    it('Copy Output puts the full result on the clipboard', async () => {
      await open(CSS);
      await run('preview');
      const panel = api.currentPanel();
      await panel?.handleMessage({ type: 'update', state: { presetId: 'modified', mode: 'minify', level: 'advanced', comments: 'preserveAll', overrides: {} } });
      await panel?.handleMessage({ type: 'copy' });
      assert.equal(await vscode.env.clipboard.readText(), '.box{width:100%;color:red}.title{font-size:20px}');
      panel?.dispose();
    });

    it('rejects malformed messages from the webview', async () => {
      const editor = await open(CSS);
      await run('preview');
      const panel = api.currentPanel();
      await panel?.handleMessage({ type: 'update', state: { mode: 'rm -rf', level: 'none' } });
      await panel?.handleMessage(null);
      await panel?.handleMessage({ type: 'apply' });
      // The default preset (Production CSS) was applied; the bad state was ignored.
      assert.equal(editor.document.getText(), '.box{width:100%;color:red}.title{font-size:20px}');
    });

    it('does not apply a parse failure', async () => {
      const broken = '.a { color: red';
      const editor = await open(broken);
      await run('preview');
      await api.currentPanel()?.handleMessage({ type: 'apply' });
      assert.equal(editor.document.getText(), broken);
      api.currentPanel()?.dispose();
    });
  });
});
