/**
 * The manual release checklist, automated against real files: runTest.ts opens a temporary copy
 * of tests/fixtures/workspace. Menus are driven with quickInput commands and the diff preview's
 * Apply button with notification.acceptPrimaryAction, as a user would click them.
 */
import assert from 'assert/strict';
import * as vscode from 'vscode';
import type { ExtensionApi } from '../../src/extension';
import { ejsTags } from '../../src/languages/ejs';

const ID = 'csspowertools.css-power-compressor';
const cfg = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('cssPowerCompressor');
const run = (command: string): Thenable<unknown> => vscode.commands.executeCommand(`cssPowerCompressor.${command}`);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Fixture files may be checked out with CRLF; compare with LF. */
const text = (editor: vscode.TextEditor): string => editor.document.getText().replace(/\r\n/g, '\n');

async function openFixture(...path: string[]): Promise<vscode.TextEditor> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'the fixture workspace is open');
  const editor = await vscode.window.showTextDocument(vscode.Uri.joinPath(folder.uri, ...path));
  editor.options = { tabSize: 2, insertSpaces: true };
  return editor;
}

/** Opens the action menu, moves down `down` items and accepts, as with the arrow keys and Enter. */
async function pickFromMenu(down: number): Promise<void> {
  void run('showMenu');
  await wait(600);
  for (let i = 0; i < down; i++) await vscode.commands.executeCommand('quickInput.next');
  await vscode.commands.executeCommand('quickInput.accept');
  await wait(1200);
}

const diffTabs = (): vscode.Tab[] => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputTextDiff);

describe('release checklist (fixture workspace)', () => {
  let api: ExtensionApi;

  before(async () => {
    const ext = vscode.extensions.getExtension<ExtensionApi>(ID);
    assert.ok(ext);
    api = await ext.activate();
  });

  afterEach(async () => {
    // Undo unsaved edits so every test starts from the fixture as written.
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.isDirty && doc.uri.scheme === 'file') {
        await vscode.window.showTextDocument(doc);
        await vscode.commands.executeCommand('workbench.action.files.revert');
      }
    }
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    await cfg().update('previewBeforeApply', undefined, vscode.ConfigurationTarget.Global);
  });

  describe('1. CSS', () => {
    it('Minify shortens values onto one line, and one undo restores the file', async () => {
      const editor = await openFixture('style.css');
      const original = text(editor);
      await run('minify');
      assert.equal(text(editor), '.box{width:100%;color:red}@media(max-width:899px){.box{margin:0}}');
      await vscode.commands.executeCommand('undo');
      assert.equal(text(editor), original);
    });

    it('the action menu lists CSS presets first: Enter on the first item runs Production CSS', async () => {
      const editor = await openFixture('style.css');
      await pickFromMenu(0);
      assert.equal(text(editor), '.box{width:100%;color:red}@media(max-width:899px){.box{margin:0}}');
    });

    it('Structured Media Query keeps rules on one line and opens @media', async () => {
      const editor = await openFixture('style.css');
      await run('structured');
      assert.equal(text(editor), '.box { width: 100%; color: #ff0000; }\n\n@media (max-width: 899px) {\n  .box { margin: 0px 0px 0px 0px; }\n}\n');
    });

    it('Preview opens the panel', async () => {
      await openFixture('style.css');
      await run('preview');
      await wait(800);
      assert.ok(api.currentPanel(), 'the preview panel is open');
      api.currentPanel()?.dispose();
    });
  });

  describe('2. JavaScript', () => {
    const formatted = 'function add(a, b) {\n  return a + b;\n}\nconst user = { name: "Ram", age: 20 };\n';

    it('the action menu offers Format first for JavaScript, not the CSS presets', async () => {
      const editor = await openFixture('app.js');
      await pickFromMenu(0);
      assert.equal(text(editor), formatted);
    });

    it('Minify keeps the function name and is undone in one step', async () => {
      const editor = await openFixture('app.js');
      const original = text(editor);
      await run('minify');
      assert.equal(text(editor), 'function add(n,a){return n+a}const user={name:"Ram",age:20};');
      await vscode.commands.executeCommand('undo');
      assert.equal(text(editor), original);
    });

    it('Preview Format (second menu item) shows a diff; Apply changes the file and closes the diff', async () => {
      const editor = await openFixture('app.js');
      await pickFromMenu(1);
      assert.equal(diffTabs().length, 1, 'the diff is open');
      assert.notEqual(text(editor), formatted, 'nothing applied before Apply');
      await vscode.commands.executeCommand('notification.acceptPrimaryAction');
      await wait(800);
      assert.equal(text(editor), formatted);
      assert.equal(diffTabs().length, 0, 'the diff is closed');
    });

    it('with previewBeforeApply, dismissing the question discards: the file stays and the diff closes', async () => {
      await cfg().update('previewBeforeApply', true, vscode.ConfigurationTarget.Global);
      const editor = await openFixture('app.js');
      const original = text(editor);
      void run('minify');
      await wait(1200);
      assert.equal(diffTabs().length, 1);
      await vscode.commands.executeCommand('notifications.clearAll');
      await wait(800);
      assert.equal(text(editor), original);
      assert.equal(diffTabs().length, 0);
    });

    it('a syntax error leaves the file unchanged', async () => {
      const editor = await openFixture('broken.js');
      const version = editor.document.version;
      await run('format');
      assert.equal(editor.document.version, version);
    });
  });

  describe('3. EJS', () => {
    it('Format indents the HTML, keeps every tag in order and the <script> with EJS as written', async () => {
      const editor = await openFixture('page.ejs');
      const original = text(editor);
      const script = original.slice(original.indexOf('<script>'), original.indexOf('</script>') + 9);
      await run('format');
      const out = text(editor);
      assert.match(out, /^<ul class="<%= cls %>">\n {2}<% items\.forEach\(function\(item\)\{ %>\n {2}<li><%= item\.name %><\/li>\n {2}<% \}\) %>\n<\/ul>\n/);
      assert.ok(out.includes(script), out);
      assert.deepEqual(ejsTags(out).map((t) => t.text), ejsTags(original).map((t) => t.text));
    });

    it('Minify joins the HTML but keeps every tag and the script lines', async () => {
      const editor = await openFixture('page.ejs');
      const original = text(editor);
      const script = original.slice(original.indexOf('<script>'), original.indexOf('</script>') + 9);
      await run('minify');
      const out = text(editor);
      assert.ok(out.startsWith('<ul class="<%= cls %>"> <% items.forEach(function(item){ %> <li><%= item.name %></li> <% }) %> </ul>'), out);
      assert.ok(out.includes(script), 'script kept with its line breaks');
      assert.deepEqual(ejsTags(out).map((t) => t.text), ejsTags(original).map((t) => t.text));
    });

    it('formats a template that opens a <div> in two branches without adding a closing tag', async () => {
      const editor = await openFixture('branches.ejs');
      const original = text(editor);
      await run('format');
      const out = text(editor);
      assert.equal(out.match(/<\/div>/g)?.length, 1, out);
      assert.deepEqual(ejsTags(out).map((t) => t.text), ejsTags(original).map((t) => t.text));
    });
  });

  describe('4. JSON, HTML, TypeScript and the rest', () => {
    it('JSON minify keeps the big number exactly', async () => {
      const editor = await openFixture('data.json');
      await run('minify');
      assert.equal(text(editor), '{"a":1,"big":12345678901234567890}');
    });

    it('HTML minify collapses spaces but keeps <pre>', async () => {
      const editor = await openFixture('page.html');
      await run('minify');
      assert.equal(text(editor), '<div> <p> Hello world </p> <pre>  keep\n    this</pre> </div> ');
    });

    it('TypeScript: Minify is refused and changes nothing; Format works', async () => {
      const editor = await openFixture('types.ts');
      const version = editor.document.version;
      await run('minify');
      assert.equal(editor.document.version, version);
      await run('format');
      assert.equal(text(editor), 'let a: number = 1;\n');
    });

    it('Markdown, YAML and SCSS format', async () => {
      const md = await openFixture('notes.md');
      await run('format');
      assert.equal(text(md), '# Title\n\n- one\n- two\n');
      const yml = await openFixture('config.yml');
      await run('format');
      assert.equal(text(yml), 'name: demo\nlist:\n  - a\n');
      const scss = await openFixture('theme.scss');
      await run('format');
      assert.equal(text(scss), '$c: red;\n.a {\n  .b {\n    color: $c;\n  }\n}\n');
    });

    it('a plain text file is never changed', async () => {
      const editor = await openFixture('notes.txt');
      const version = editor.document.version;
      await run('minify');
      await run('format');
      assert.equal(editor.document.version, version);
    });
  });

  describe('5. Project .prettierrc', () => {
    it('is used from two folders up', async () => {
      const editor = await openFixture('prettier-project', 'src', 'lib', 'a.js');
      await run('format');
      assert.equal(text(editor), "const a = 'x'\n");
    });
  });
});
