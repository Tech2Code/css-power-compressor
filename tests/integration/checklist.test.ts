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

/** Polls `check` until it holds: UI work (menus, notifications, edits) finishes at its own pace. */
async function until(check: () => boolean, ms = 8000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (check()) return true;
  return check();
}

/** Opens the action menu, moves down `down` items and accepts, as with the arrow keys and Enter. */
async function pickFromMenu(down: number): Promise<void> {
  void run('showMenu');
  await wait(800);
  // quickInput.* exist in newer VS Code builds; older ones (1.102) only have the quick-open commands.
  const commands = await vscode.commands.getCommands(true);
  const [next, accept] = commands.includes('quickInput.accept') ? ['quickInput.next', 'quickInput.accept'] : ['workbench.action.quickOpenSelectNext', 'workbench.action.acceptSelectedQuickOpenItem'];
  for (let i = 0; i < down; i++) await vscode.commands.executeCommand(next);
  await vscode.commands.executeCommand(accept);
}

/** Undo in the given editor; focus first, or the command goes to whatever else holds the focus. */
async function undoIn(editor: vscode.TextEditor): Promise<void> {
  await vscode.window.showTextDocument(editor.document, editor.viewColumn);
  await vscode.commands.executeCommand('undo');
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
      await undoIn(editor);
      assert.equal(text(editor), original);
    });

    it('the action menu lists CSS presets first: Enter on the first item runs Production CSS', async () => {
      const editor = await openFixture('style.css');
      await pickFromMenu(0);
      assert.ok(await until(() => text(editor) === '.box{width:100%;color:red}@media(max-width:899px){.box{margin:0}}'), text(editor));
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
      assert.ok(await until(() => text(editor) === formatted), text(editor));
    });

    it('Minify keeps the function name and is undone in one step', async () => {
      const editor = await openFixture('app.js');
      const original = text(editor);
      await run('minify');
      assert.equal(text(editor), 'function add(n,a){return n+a}const user={name:"Ram",age:20};');
      await undoIn(editor);
      assert.equal(text(editor), original);
    });

    it('Preview Format (second menu item) shows a diff; Apply changes the file and closes the diff', async () => {
      const editor = await openFixture('app.js');
      await pickFromMenu(1);
      assert.ok(await until(() => diffTabs().length === 1), 'the diff is open');
      assert.notEqual(text(editor), formatted, 'nothing applied before Apply');
      // Press Apply once the question is shown (it appears just after the diff).
      assert.ok(await until(() => { void vscode.commands.executeCommand('notification.acceptPrimaryAction'); return text(editor) === formatted; }), text(editor));
      assert.ok(await until(() => diffTabs().length === 0), 'the diff is closed');
    });

    it('with previewBeforeApply, dismissing the question discards: the file stays and the diff closes', async () => {
      await cfg().update('previewBeforeApply', true, vscode.ConfigurationTarget.Global);
      const editor = await openFixture('app.js');
      const original = text(editor);
      void run('minify');
      assert.ok(await until(() => diffTabs().length === 1), 'the diff is open');
      await wait(300); // let the question appear, then dismiss it
      await vscode.commands.executeCommand('notifications.clearAll');
      assert.ok(await until(() => diffTabs().length === 0), 'the diff is closed');
      assert.equal(text(editor), original);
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

    it('minifies that template without adding a closing tag (regression: Minify refused it)', async () => {
      const editor = await openFixture('branches.ejs');
      await run('minify');
      assert.ok(await until(() => !text(editor).includes('\n')), text(editor));
      assert.equal(text(editor).match(/<\/div>/g)?.length, 1, text(editor));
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

    it('HTML menu has both Format items: the first keeps <pre> lines, the second joins them', async () => {
      const kept = await openFixture('page.html');
      await pickFromMenu(0);
      assert.ok(await until(() => text(kept).includes('<p> Hello world </p>')), text(kept));
      assert.ok(text(kept).includes('<pre>  keep\n    this</pre>'), text(kept));
      await vscode.commands.executeCommand('workbench.action.files.revert');
      const joined = await openFixture('page.html');
      await pickFromMenu(1);
      assert.ok(await until(() => text(joined).includes('<pre>  keep this</pre>')), text(joined));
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

  describe('6. Format Selection', () => {
    it('our Format command with text selected changes only the selected lines (JavaScript)', async () => {
      const editor = await openFixture('app.js');
      const [line0, line1] = [editor.document.lineAt(0).text, editor.document.lineAt(1).text];
      editor.selection = new vscode.Selection(1, 0, 1, line1.length);
      await run('format');
      assert.ok(await until(() => text(editor).split('\n')[1] === 'const user = { name: "Ram", age: 20 };'), text(editor));
      assert.equal(editor.document.lineAt(0).text, line0, 'the line outside the selection is untouched');
    });

    it('right-click Format Selection uses this extension for HTML once it is the formatter', async () => {
      await vscode.workspace.getConfiguration('', { languageId: 'html' }).update('editor.defaultFormatter', ID, vscode.ConfigurationTarget.Global, true);
      try {
        const editor = await openFixture('page.html');
        const before = text(editor).split('\n');
        editor.selection = new vscode.Selection(1, 0, 1, editor.document.lineAt(1).text.length); // `  <p>  Hello   world  </p>`
        await vscode.commands.executeCommand('editor.action.formatSelection');
        assert.ok(await until(() => text(editor).split('\n')[1] === '  <p> Hello world </p>'), text(editor));
        const after = text(editor).split('\n');
        assert.deepEqual([after[0], ...after.slice(2)], [before[0], ...before.slice(2)], 'only the selected line changed');
      } finally {
        await vscode.workspace.getConfiguration('', { languageId: 'html' }).update('editor.defaultFormatter', undefined, vscode.ConfigurationTarget.Global, true);
      }
    });
  });

  describe('7. CSS and JavaScript inside an HTML file', () => {
    /** Selects whole lines `first`–`last` of the editor. */
    const selectLines = (editor: vscode.TextEditor, first: number, last: number): void => {
      editor.selection = new vscode.Selection(first, 0, last, editor.document.lineAt(last).text.length);
    };
    const outside = (editor: vscode.TextEditor, first: number, last: number): string[] => text(editor).split('\n').filter((_l, i) => i < first || i > last);

    it('Structured Media Query runs on CSS selected inside <style>, indented like the selection', async () => {
      const editor = await openFixture('embedded.html');
      const keep = outside(editor, 3, 4);
      selectLines(editor, 3, 4);
      await run('structured');
      assert.ok(await until(() => text(editor).includes('    .a { color: #ff0000; }\n\n    @media (max-width:600px) {\n      .a { margin: 0px; }\n    }\n')), text(editor));
      assert.deepEqual(outside(editor, 3, 7), keep, 'nothing outside the selection changed');
    });

    it('Minify and the CSS menu (Production CSS) work on the selected CSS only', async () => {
      const editor = await openFixture('embedded.html');
      selectLines(editor, 3, 4);
      await run('minify');
      assert.ok(await until(() => text(editor).includes('    .a{color:red}@media(max-width:600px){.a{margin:0}}\n    </style>')), text(editor));
      await vscode.commands.executeCommand('workbench.action.files.revert');
      const again = await openFixture('embedded.html');
      selectLines(again, 3, 4);
      await pickFromMenu(0);
      assert.ok(await until(() => text(again).includes('    .a{color:red}@media(max-width:600px){.a{margin:0}}\n')), text(again));
    });

    it('Format and Minify run on JavaScript selected inside <script>', async () => {
      const editor = await openFixture('embedded.html');
      selectLines(editor, 10, 11);
      await run('format');
      assert.ok(await until(() => text(editor).includes('    function add(a, b) {\n      return a + b;\n    }\n    var x = { a: 1 };\n    </script>')), text(editor));
      await vscode.commands.executeCommand('workbench.action.files.revert');
      const again = await openFixture('embedded.html');
      selectLines(again, 10, 11);
      await run('minify');
      // terser picks parameter names from character frequency, so only their shape is checked.
      assert.ok(await until(() => /\n {4}function add\((\w),(\w)\)\{return \1\+\2\}var x=\{a:1\};\n {4}<\/script>/.test(text(again))), text(again));
    });

    it('right-click Format Selection formats CSS inside <style> with the CSS engine', async () => {
      await vscode.workspace.getConfiguration('', { languageId: 'html' }).update('editor.defaultFormatter', ID, vscode.ConfigurationTarget.Global, true);
      try {
        const editor = await openFixture('embedded.html');
        selectLines(editor, 3, 3);
        await vscode.commands.executeCommand('editor.action.formatSelection');
        assert.ok(await until(() => text(editor).includes('    .a {\n      color: #ff0000;\n    }\n')), text(editor));
      } finally {
        await vscode.workspace.getConfiguration('', { languageId: 'html' }).update('editor.defaultFormatter', undefined, vscode.ConfigurationTarget.Global, true);
      }
    });

    it('part of the CSS inside <style>: only the selected rule is minified', async () => {
      const editor = await openFixture('embedded.html');
      const line3 = editor.document.lineAt(3).text;
      selectLines(editor, 4, 4); // `@media (max-width:600px){.a{margin:0px}}`
      await run('minify');
      assert.ok(await until(() => text(editor).split('\n')[4] === '    @media(max-width:600px){.a{margin:0}}'), text(editor));
      assert.equal(editor.document.lineAt(3).text, line3, 'the other rule is untouched');
    });

    it('part of the JavaScript inside <script>: only the selected line is minified', async () => {
      const editor = await openFixture('embedded.html');
      const line10 = editor.document.lineAt(10).text;
      selectLines(editor, 11, 11); // `var x={a:1}`
      await run('minify');
      assert.ok(await until(() => text(editor).split('\n')[11] === '    var x={a:1};'), text(editor));
      assert.equal(editor.document.lineAt(10).text, line10);
    });

    it('selecting a whole <style> element, tags included, works on the CSS between the tags', async () => {
      const editor = await openFixture('embedded.html');
      selectLines(editor, 2, 5); // `<style>` … `</style>`
      await run('structured');
      assert.ok(await until(() => text(editor).includes('    <style>\n    .a { color: #ff0000; }\n\n    @media (max-width:600px) {\n      .a { margin: 0px; }\n    }\n    </style>')), text(editor));
    });

    it('selecting a whole <script> element opens the JavaScript menu: Enter formats the script', async () => {
      const editor = await openFixture('embedded.html');
      selectLines(editor, 9, 12); // `<script>` … `</script>`
      await pickFromMenu(0);
      assert.ok(await until(() => text(editor).includes('    <script>\n    function add(a, b) {\n      return a + b;\n    }\n    var x = { a: 1 };\n    </script>')), text(editor));
    });

    it('the preview panel works on CSS selected inside <style>: Apply replaces only the selection', async () => {
      const editor = await openFixture('embedded.html');
      const before = text(editor).split('\n');
      selectLines(editor, 3, 4);
      await run('preview');
      assert.ok(await until(() => api.currentPanel() !== undefined), 'the panel is open');
      await api.currentPanel()?.handleMessage({ type: 'apply' });
      assert.ok(await until(() => text(editor).includes('    .a{color:red}@media(max-width:600px){.a{margin:0}}\n    </style>')), text(editor));
      const after = text(editor).split('\n');
      assert.deepEqual([...after.slice(0, 3), ...after.slice(4)], [...before.slice(0, 3), ...before.slice(5)], 'only the selected lines changed');
    });

    it('a selection that leaves <style> does not run the CSS layouts', async () => {
      const editor = await openFixture('embedded.html');
      const version = editor.document.version;
      selectLines(editor, 3, 8);
      await run('structured');
      await wait(500);
      assert.equal(editor.document.version, version);
    });
  });

  describe('8. Minify — also remove comments', () => {
    it('the HTML menu item removes every comment; plain Minify keeps them under the default comments.mode', async () => {
      const kept = await openFixture('comments.html');
      await pickFromMenu(3); // Format, Format (join <pre>), Preview Format, Minify
      assert.ok(await until(() => !text(kept).includes('\n<p>')), text(kept));
      assert.ok(text(kept).includes('<!-- page note -->') && text(kept).includes('/*! license */'), text(kept));
      await vscode.commands.executeCommand('workbench.action.files.revert');
      const removed = await openFixture('comments.html');
      await pickFromMenu(4); // Minify — also remove comments
      // The removed comment and the final newline leave the one space conservativeCollapse keeps.
      assert.ok(await until(() => text(removed).trim() === '<p>a</p> <script>var a=1</script>'), text(removed));
    });
  });

  describe('9. Minify Selection', () => {
    it('HTML: only the selected line is minified, and keeps its indentation', async () => {
      const editor = await openFixture('page.html');
      const before = text(editor).split('\n');
      editor.selection = new vscode.Selection(1, 0, 1, editor.document.lineAt(1).text.length); // `  <p>  Hello   world  </p>`
      await run('minifySelection');
      assert.ok(await until(() => text(editor).split('\n')[1] === '  <p> Hello world </p>'), text(editor));
      const after = text(editor).split('\n');
      assert.deepEqual([after[0], ...after.slice(2)], [before[0], ...before.slice(2)], 'only the selected line changed');
    });

    it('HTML: a selection holding a multi-line <pre> keeps the <pre> lines exactly (regression: they gained indentation)', async () => {
      const editor = await openFixture('page.html');
      editor.selection = new vscode.Selection(1, 0, 3, editor.document.lineAt(3).text.length); // `  <p>…` to `    this</pre>`
      await run('minifySelection');
      assert.ok(await until(() => text(editor) === '<div>\n  <p> Hello world </p> <pre>  keep\n    this</pre>\n</div>\n'), text(editor));
    });

    it('JavaScript: only the selected statement is minified', async () => {
      const editor = await openFixture('app.js');
      const line1 = editor.document.lineAt(1).text;
      editor.selection = new vscode.Selection(0, 0, 0, editor.document.lineAt(0).text.length);
      await run('minify');
      assert.ok(await until(() => /^function add\((\w),(\w)\)\{return \1\+\2\}$/.test(text(editor).split('\n')[0])), text(editor));
      assert.equal(editor.document.lineAt(1).text, line1);
    });

    it('JSON: half an object is refused and the file stays unchanged', async () => {
      const editor = await openFixture('data.json');
      const version = editor.document.version;
      editor.selection = new vscode.Selection(0, 0, 0, 9); // `{ "a": 1,`
      await run('minifySelection');
      await wait(500);
      assert.equal(editor.document.version, version);
    });
  });

  describe('10. Partial selections are refused and change nothing (audit regressions)', () => {
    const unchanged = async (editor: vscode.TextEditor, act: () => Thenable<unknown>): Promise<void> => {
      const version = editor.document.version;
      await act();
      await wait(600);
      assert.equal(editor.document.version, version, 'the file was changed');
    };

    it('CSS: Production on a selection that starts after the selector (the `.poem` bug) is refused', async () => {
      const editor = await openFixture('embedded.html');
      editor.selection = new vscode.Selection(3, 6, 4, editor.document.lineAt(4).text.length); // from `{color…` (after `.a`)
      await unchanged(editor, () => vscode.commands.executeCommand('cssPowerCompressor.applyPreset', 'production'));
    });

    it('JavaScript: minifying part of an expression inside <script> is refused', async () => {
      const editor = await openFixture('embedded.html');
      const line = editor.document.lineAt(10).text; // `    function add(a,b){return a+b}`
      editor.selection = new vscode.Selection(10, line.indexOf('a+b'), 10, line.indexOf('a+b') + 3);
      await unchanged(editor, () => run('minify'));
    });

    it('HTML: Minify Selection of a start tag without its end tag adds no end tag (nothing changes)', async () => {
      const editor = await openFixture('page.html');
      editor.selection = new vscode.Selection(0, 0, 0, editor.document.lineAt(0).text.length); // `<div>`
      await unchanged(editor, () => run('minifySelection'));
    });

    it('YAML: Format Selection is refused (use Format Document)', async () => {
      const editor = await openFixture('config.yml');
      editor.selection = new vscode.Selection(1, 0, 2, editor.document.lineAt(2).text.length);
      await unchanged(editor, () => run('format'));
    });
  });

  describe('11. Format Selection widens to whole blocks, as VS Code\'s formatters do (2.0.2)', () => {
    const untitled = async (language: string, content: string): Promise<vscode.TextEditor> => vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language, content }));

    it('CSS: a selection that leaves a rule open is formatted as the whole rule', async () => {
      const editor = await openFixture('style.css');
      editor.selection = new vscode.Selection(0, 0, 0, 19); // `.box { width: 100%;`
      await run('format');
      assert.ok(await until(() => text(editor).startsWith('.box {\n  width: 100%;\n  color: #ff0000;\n}\n@media')), text(editor));
    });

    it('CSS: a selection that ends inside a value written over several lines takes the whole declaration; whitespace alone changes nothing', async () => {
      const editor = await untitled('css', '.g {\n  display:grid;\n  grid-template-areas:\n    "a b"\n    "c d";\n}\n\n.h { color: red; }\n');
      editor.selection = new vscode.Selection(1, 0, 2, editor.document.lineAt(2).text.length);
      await run('format');
      assert.ok(await until(() => editor.document.getText().startsWith('.g {\n  display: grid;\n  grid-template-areas: "a b"\n    "c d";\n}')), editor.document.getText());
      const version = editor.document.version;
      const blank = editor.document.getText().split(/\r?\n/).indexOf('', 1);
      editor.selection = new vscode.Selection(blank, 0, blank + 1, 0); // the blank line between the rules
      await run('format');
      await wait(500);
      assert.equal(editor.document.version, version, 'a blank line alone was changed');
    });

    it('JSON: a few members of an object are formatted on their own', async () => {
      const editor = await untitled('json', '{\n  "a": 1,\n  "b":   [1,2],\n  "c": {"d":   true}\n}\n');
      editor.selection = new vscode.Selection(2, 0, 3, editor.document.lineAt(3).text.length);
      await run('format');
      assert.ok(await until(() => editor.document.getText() === '{\n  "a": 1,\n  "b": [1, 2],\n  "c": { "d": true }\n}\n'), editor.document.getText());
    });

    it('SCSS: a selection that closes a block is widened to the block', async () => {
      const editor = await untitled('scss', '.a {\n  color: red;\n  .b {\n      color:blue;\n  }\n}\n');
      editor.selection = new vscode.Selection(3, 0, 4, 3);
      await run('format');
      assert.ok(await until(() => editor.document.getText() === '.a {\n  color: red;\n  .b {\n    color: blue;\n  }\n}\n'), editor.document.getText());
    });

    it('JavaScript in <script>: Format widens part of an expression to its statement (as Prettier does in a .js file)', async () => {
      const editor = await openFixture('embedded.html');
      const line = editor.document.lineAt(10).text; // `    function add(a,b){return a+b}`
      editor.selection = new vscode.Selection(10, line.indexOf('a+b'), 10, line.indexOf('a+b') + 3);
      await run('format');
      assert.ok(await until(() => text(editor).includes('    function add(a,b){return a + b;}')), text(editor));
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
