import { join } from 'path';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { runTests } from '@vscode/test-electron';

/**
 * Launches a downloaded VS Code (never the user's own install or profile) with the extension and runs
 * the integration suite. EXTENSION_PATH points it at an unpacked VSIX; VSCODE_VERSION picks the build.
 */
async function main(): Promise<void> {
  const root = join(__dirname, '..', '..', '..');
  const extensionDevelopmentPath = process.env.EXTENSION_PATH ?? root;
  const userDataDir = mkdtempSync(join(tmpdir(), 'cpc-user-'));
  const extensionsDir = mkdtempSync(join(tmpdir(), 'cpc-ext-'));
  // Newer VS Code builds open the Chat view at startup; it takes keyboard focus, so `undo` and
  // Format Document would act on the chat input instead of the test editor.
  mkdirSync(join(userDataDir, 'User'), { recursive: true });
  writeFileSync(join(userDataDir, 'User', 'settings.json'), JSON.stringify({ 'chat.disableAIFeatures': true, 'workbench.startupEditor': 'none' }));
  // A temporary copy of tests/fixtures/workspace (one sample file per language), so tests never touch the repository.
  const workspace = mkdtempSync(join(tmpdir(), 'cpc-ws-'));
  cpSync(join(root, 'tests', 'fixtures', 'workspace'), workspace, { recursive: true });
  await runTests({
    version: process.env.VSCODE_VERSION ?? 'stable',
    extensionDevelopmentPath,
    extensionTestsPath: join(__dirname, 'index'),
    launchArgs: [workspace, '--disable-extensions', `--user-data-dir=${userDataDir}`, `--extensions-dir=${extensionsDir}`, '--skip-welcome', '--skip-release-notes'],
  });
}

main().catch((error: unknown) => {
  console.error('Integration tests failed:', error);
  process.exit(1);
});
