import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { convertReactToVue } from './converter';

export function activate(context: vscode.ExtensionContext) {
  console.log('React to Vue Converter is now active!');

  // Command 1: Convert current file
  const convertFileCmd = vscode.commands.registerCommand('reactToVue.convertFile', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage('No active editor found. Please open a React file (.jsx/.tsx).');
      return;
    }

    const doc = editor.document;
    const ext = path.extname(doc.fileName);
    if (!['.jsx', '.tsx', '.js', '.ts'].includes(ext)) {
      vscode.window.showWarningMessage('Please open a React file (.jsx or .tsx) to convert.');
      return;
    }

    const reactCode = doc.getText();
    await runConversion(reactCode, doc.fileName, context);
  });

  // Command 2: Convert selected code
  const convertSelectionCmd = vscode.commands.registerCommand('reactToVue.convertSelection', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      vscode.window.showWarningMessage('Please select some React code to convert.');
      return;
    }

    const reactCode = editor.document.getText(editor.selection);
    await runConversion(reactCode, editor.document.fileName, context, true);
  });

  // Command 3: Convert all JSX/TSX files in workspace
  const convertWorkspaceCmd = vscode.commands.registerCommand('reactToVue.convertWorkspace', async () => {
    const files = await vscode.workspace.findFiles('**/*.{jsx,tsx}', '**/node_modules/**');

    if (files.length === 0) {
      vscode.window.showInformationMessage('No .jsx or .tsx files found in the workspace.');
      return;
    }

    const confirm = await vscode.window.showQuickPick(
      [`Convert all ${files.length} React file(s)`, 'Cancel'],
      { placeHolder: `Found ${files.length} React file(s). Proceed?` }
    );

    if (!confirm || confirm === 'Cancel') return;

    let success = 0, failed = 0;

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Converting React files to Vue...',
        cancellable: true,
      },
      async (progress, token) => {
        for (let i = 0; i < files.length; i++) {
          if (token.isCancellationRequested) break;
          const fileUri = files[i];
          progress.report({ increment: (100 / files.length), message: path.basename(fileUri.fsPath) });

          try {
            const reactCode = fs.readFileSync(fileUri.fsPath, 'utf-8');
            const vueCode = await convertReactToVue(reactCode);
            const outPath = getOutputPath(fileUri.fsPath, false);
            fs.writeFileSync(outPath, vueCode, 'utf-8');
            success++;
          } catch {
            failed++;
          }
        }
      }
    );

    vscode.window.showInformationMessage(
      `✅ Conversion complete: ${success} succeeded, ${failed} failed.`
    );
  });

  context.subscriptions.push(convertFileCmd, convertSelectionCmd, convertWorkspaceCmd);
}

async function runConversion(
  reactCode: string,
  sourceFilePath: string,
  _context: vscode.ExtensionContext,
  isSelection = false
) {
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: '⚡ Converting React → Vue.js...',
      cancellable: false,
    },
    async () => {
      try {
        const vueCode = await convertReactToVue(reactCode);
        const config = vscode.workspace.getConfiguration('reactToVue');
        const openInNewTab = config.get<boolean>('openResultInNewTab', true);

        if (isSelection || openInNewTab) {
          // Show in new untitled document beside the current editor
          const doc = await vscode.workspace.openTextDocument({
            content: vueCode,
            language: 'vue',
          });
          await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
        } else {
          // Write to .vue file
          const outPath = getOutputPath(sourceFilePath, false);
          fs.writeFileSync(outPath, vueCode, 'utf-8');
          const doc = await vscode.workspace.openTextDocument(outPath);
          await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
        }

        vscode.window.showInformationMessage('✅ Successfully converted to Vue.js!', 'Copy to Clipboard').then(action => {
          if (action === 'Copy to Clipboard') {
            vscode.env.clipboard.writeText(vueCode);
            vscode.window.showInformationMessage('📋 Copied to clipboard!');
          }
        });
      } catch (err: any) {
        vscode.window.showErrorMessage(`❌ Conversion failed: ${err.message}`);
        console.error('[React to Vue]', err);
      }
    }
  );
}

function getOutputPath(sourceFilePath: string, _useCustomDir: boolean): string {
  const config = vscode.workspace.getConfiguration('reactToVue');
  const customDir = config.get<string>('outputDirectory', '');
  const dir = customDir || path.dirname(sourceFilePath);
  const base = path.basename(sourceFilePath, path.extname(sourceFilePath));
  return path.join(dir, `${base}.vue`);
}

export function deactivate() {}
