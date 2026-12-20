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
    for (const key of ['formatMode', 'optimization.level', 'custom.indentStyle', 'custom.declarations', 'performance.largeFileThresholdKB', 'backup.enabled', 'previewBeforeApply']) {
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

    it('shows its own icon in the editor title bar for supported files only', async () => {
      const item = (pkg().contributes.menus['editor/title'] as { command: string; when: string; group: string }[])[0];
      assert.equal(item.command, 'cssPowerCompressor.showMenu');
      for (const id of ['css', 'javascript', 'typescriptreact', 'json', 'html', 'ejs', 'markdown']) assert.match(item.when, new RegExp(`\\b${id}\\b`));
      assert.doesNotMatch(item.when, /plaintext|python/);
      assert.equal(item.group, 'navigation');
      const icon = (pkg().contributes.commands as { command: string; icon?: { light: string; dark: string } }[]).find((c) => c.command === item.command)?.icon;
      assert.ok(icon);
      const root = extension().extensionUri;
      for (const file of [icon.light, icon.dark]) await vscode.workspace.fs.stat(vscode.Uri.joinPath(root, file));
    });

    it('adds a context submenu whose CSS layout commands show on CSS and on selections in HTML/EJS', () => {
      const entry = (pkg().contributes.menus['editor/context'] as { submenu?: string; when: string }[]).find((e) => e.submenu) as { submenu: string; when: string };
      assert.match(entry.when, /\bejs\b/);
      const items = pkg().contributes.menus[entry.submenu] as { command: string; when?: string }[];
      assert.ok(items.length >= 6);
      for (const item of items) {
        const name = item.command.split('.')[1];
        const generic = ['format', 'preview', 'showMenu'].includes(name);
        // Minify shows only where it exists; CSS layouts also show for CSS selected inside a <style> (context key set by the extension).
        const expected = name === 'minify' ? '(editorLangId =~ /^(css|javascript|json|html|ejs)$/ || resourceExtname == .ejs)' : generic ? undefined : 'editorLangId == css || cssPowerCompressor.selectionIn == css';
        assert.equal(item.when, expected, item.command);
      }
    });

    it('has short Shift+Alt shortcuts for Minify, Preview and the action menu, in every supported language', () => {
      const keys = pkg().contributes.keybindings as { command: string; key: string; mac: string; when: string }[];
      for (const [key, command] of [['shift+alt+m', 'minify'], ['shift+alt+p', 'preview'], ['shift+alt+x', 'showMenu']]) {
        const kb = keys.find((k) => k.key === key);
        assert.ok(kb, key);
        assert.equal(kb.command, `cssPowerCompressor.${command}`);
        assert.equal(kb.mac, key);
        assert.match(kb.when, /editorTextFocus/);
        assert.match(kb.when, /\bejs\b/);
      }
    });

    it('puts Minify Selection in the context menu next to Format Selection, only with a selection', () => {
      const item = (pkg().contributes.menus['editor/context'] as { command?: string; when: string; group: string }[]).find((e) => e.command === 'cssPowerCompressor.minifySelection');
      assert.ok(item);
      assert.equal(item.group, '1_modification@99');
      assert.match(item.when, /^editorHasSelection && !editorReadonly && /);
    });

    it('keybindings do not collide with VS Code default keybindings', async () => {
      await vscode.commands.executeCommand('workbench.action.openDefaultKeybindingsFile');
      await wait(500);
      const text = vscode.window.activeTextEditor?.document.getText() ?? '';
      assert.ok(text.length > 10000, 'default keybindings loaded');
      // VS Code writes modifiers in its own order (ctrl+shift+alt+c): compare them as sets.
      const normalize = (key: string): string => key.toLowerCase().split(' ').map((chord) => chord.split('+').sort().join('+')).join(' ');
      // The file also lists this extension's own keybindings; those are not collisions.
      const defaults = new Set([...text.matchAll(/"key":\s*"([^"]+)",\s*"command":\s*"([^"]+)"/g)].filter((m) => !m[2].startsWith('cssPowerCompressor.')).map((m) => normalize(m[1])));
      // Copy Path has a different default key per platform.
      const copyPath = process.platform === 'win32' ? 'shift+alt+c' : process.platform === 'darwin' ? 'alt+cmd+c' : 'ctrl+shift+alt+c';
      assert.ok(defaults.has(normalize(copyPath)), `the check sees VS Code's own ${copyPath} (Copy Path)`);
      // The key VS Code actually uses on this platform: a `linux`/`mac`/`win` entry overrides `key`.
      const platformKey = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux';
      for (const kb of pkg().contributes.keybindings as ({ key: string } & Partial<Record<'win' | 'mac' | 'linux', string>>)[]) {
        const key = kb[platformKey] ?? kb.key;
        assert.ok(!defaults.has(normalize(key)), `${key} is a default keybinding`);
      }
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

    it('format commands keep comments even when comments.mode is removeAll', async () => {
      await cfg().update('comments.mode', 'removeAll', vscode.ConfigurationTarget.Global);
      try {
        for (const command of ['format', 'oneRulePerLine', 'structured', 'customFormat']) {
          const editor = await open('/* keep me */\n.a{color:red /* note */}');
          await run(command);
          const text = editor.document.getText();
          assert.ok(text.includes('/* keep me */') && text.includes('/* note */'), `${command}: ${text}`);
          await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        }
      } finally {
        await cfg().update('comments.mode', undefined, vscode.ConfigurationTarget.Global);
      }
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

    it('does nothing on unsupported files', async () => {
      const editor = await open('a   b', 'plaintext');
      await run('minify');
      await run('format');
      assert.equal(editor.document.getText(), 'a   b');
    });

    it('CSS layout commands leave other languages alone', async () => {
      const editor = await open('const a={b:1}', 'javascript');
      await run('structured');
      assert.equal(editor.document.getText(), 'const a={b:1}');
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

  describe('other languages', () => {
    it('Format formats JavaScript with Prettier and the editor indentation, as one undo step', async () => {
      const editor = await open('function f(a){if(a){return 1}}', 'javascript');
      editor.options = { tabSize: 4, insertSpaces: true };
      await run('format');
      assert.equal(editor.document.getText(), 'function f(a) {\n    if (a) {\n        return 1;\n    }\n}\n');
      await vscode.commands.executeCommand('undo');
      assert.equal(editor.document.getText(), 'function f(a){if(a){return 1}}');
    });

    it('Minify minifies JSON and JavaScript', async () => {
      const json = await open('{\n  "a": [1, 2],\n  "b": "x y"\n}\n', 'json');
      await run('minify');
      assert.equal(json.document.getText(), '{"a":[1,2],"b":"x y"}');
      const js = await open('function add(a, b) {\n  return a + b;\n}\n', 'javascript');
      await run('minify');
      assert.equal(js.document.getText(), 'function add(n,d){return n+d}');
    });

    it('formats and minifies EJS without touching its tags', async () => {
      const src = '<ul>\n<% items.forEach(function(i){ %>\n<li><%= i %></li>\n<% }) %>\n</ul>\n';
      const editor = await open(src, 'ejs');
      editor.options = { tabSize: 2, insertSpaces: true };
      await run('format');
      assert.equal(editor.document.getText(), '<ul>\n  <% items.forEach(function(i){ %>\n  <li><%= i %></li>\n  <% }) %>\n</ul>\n');
      await run('minify');
      assert.equal(editor.document.getText(), '<ul> <% items.forEach(function(i){ %> <li><%= i %></li> <% }) %> </ul> '); // the final newline stays as one space (conservativeCollapse)
    });

    it('does not minify TypeScript and leaves it unchanged', async () => {
      const editor = await open('let a: number = 1;\n', 'typescript');
      await run('minify');
      assert.equal(editor.document.getText(), 'let a: number = 1;\n');
    });

    it('leaves the file untouched on a syntax error', async () => {
      const editor = await open('const = ;', 'javascript');
      const version = editor.document.version;
      await run('format');
      assert.equal(editor.document.version, version);
    });

    it('runs large files in the worker thread', async () => {
      await cfg().update('performance.largeFileThresholdKB', 0, vscode.ConfigurationTarget.Global);
      const editor = await open('const a={b:1}', 'javascript');
      await run('format');
      assert.equal(editor.document.getText(), 'const a = { b: 1 };\n');
    });

    it('previewBeforeApply shows the result in a diff and changes nothing until Apply', async () => {
      await cfg().update('previewBeforeApply', true, vscode.ConfigurationTarget.Global);
      const editor = await open('{ "a": 1 }', 'json');
      void run('minify');
      await wait(1500);
      const diff = vscode.window.tabGroups.all.flatMap((g) => g.tabs).map((t) => t.input).find((i): i is vscode.TabInputTextDiff => i instanceof vscode.TabInputTextDiff);
      assert.ok(diff, 'a diff editor is open');
      assert.equal((await vscode.workspace.openTextDocument(diff.modified)).getText(), '{"a":1}');
      assert.equal(editor.document.getText(), '{ "a": 1 }');
    });

    it('Format Document works for YAML when chosen as its formatter', async () => {
      await vscode.workspace.getConfiguration('', { languageId: 'yaml' }).update('editor.defaultFormatter', ID, vscode.ConfigurationTarget.Global, true);
      const editor = await open('a:   1\nb:\n    - x\n', 'yaml');
      editor.options = { tabSize: 2, insertSpaces: true };
      await vscode.commands.executeCommand('editor.action.formatDocument');
      assert.equal(editor.document.getText(), 'a: 1\nb:\n  - x\n');
      await vscode.workspace.getConfiguration('', { languageId: 'yaml' }).update('editor.defaultFormatter', undefined, vscode.ConfigurationTarget.Global, true);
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

    it('Format Document on a broken file shows no error notification and changes nothing', async () => {
      await vscode.workspace.getConfiguration('', { languageId: 'css' }).update('editor.defaultFormatter', ID, vscode.ConfigurationTarget.Global, true);
      const window = vscode.window as unknown as Record<string, unknown>;
      const original = window.showErrorMessage;
      let calls = 0;
      window.showErrorMessage = () => {
        calls++;
        return Promise.resolve(undefined);
      };
      try {
        const editor = await open('.a{color:red');
        await vscode.commands.executeCommand('editor.action.formatDocument');
        assert.equal(calls, 0, 'format-on-save style errors must not pop up');
        assert.equal(editor.document.getText(), '.a{color:red');
      } finally {
        window.showErrorMessage = original;
        await vscode.workspace.getConfiguration('', { languageId: 'css' }).update('editor.defaultFormatter', undefined, vscode.ConfigurationTarget.Global, true);
      }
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

    it('Copy Output puts the full result on the clipboard', async function () {
      // The clipboard is shared with other programs (and absent in some sessions): poll up to ~2 s for a value to show up.
      const read = async (expected: string): Promise<string> => {
        let text = await vscode.env.clipboard.readText();
        for (let i = 0; i < 20 && text !== expected; i++) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          text = await vscode.env.clipboard.readText();
        }
        return text;
      };
      await vscode.env.clipboard.writeText('clipboard probe');
      if ((await read('clipboard probe')) !== 'clipboard probe') this.skip(); // this session's clipboard does not hold anything: nothing to assert against
      await open(CSS);
      await run('preview');
      const panel = api.currentPanel();
      await panel?.handleMessage({ type: 'update', state: { presetId: 'modified', mode: 'minify', level: 'advanced', comments: 'preserveAll', overrides: {} } });
      await panel?.handleMessage({ type: 'copy' });
      const expected = '.box{width:100%;color:red}.title{font-size:20px}';
      assert.equal(await read(expected), expected);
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
