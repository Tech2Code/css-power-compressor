import * as vscode from 'vscode';

const KEEP = 20;

const backupDir = (storage: vscode.Uri): vscode.Uri => vscode.Uri.joinPath(storage, 'backups');

/** Saves the document's current text to extension storage (outside the workspace); keeps the newest 20. */
export async function writeBackup(storage: vscode.Uri, document: vscode.TextDocument): Promise<vscode.Uri> {
  const dir = backupDir(storage);
  await vscode.workspace.fs.createDirectory(dir);
  const base = (document.uri.path.split('/').pop() || 'untitled.css').replace(/[^\w.-]/g, '_');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const uri = vscode.Uri.joinPath(dir, `${stamp}__${base}`);
  await vscode.workspace.fs.writeFile(uri, Buffer.from(document.getText(), 'utf8'));
  const old = (await listBackups(storage)).slice(KEEP);
  await Promise.all(old.map((b) => vscode.workspace.fs.delete(b.uri).then(undefined, () => undefined)));
  return uri;
}

/** Newest first. */
export async function listBackups(storage: vscode.Uri): Promise<{ uri: vscode.Uri; name: string }[]> {
  const dir = backupDir(storage);
  let entries: [string, vscode.FileType][];
  try {
    entries = await vscode.workspace.fs.readDirectory(dir);
  } catch {
    return [];
  }
  return entries
    .filter(([, type]) => type === vscode.FileType.File)
    .map(([name]) => ({ uri: vscode.Uri.joinPath(dir, name), name }))
    .sort((a, b) => b.name.localeCompare(a.name));
}
