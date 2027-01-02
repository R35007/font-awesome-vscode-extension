import * as vscode from "vscode";

/** Replaces the selections of the active editor with the text, then moves the focus there. */
export const insertIntoEditor = async (text: string, what: string, onInserted: () => void) => {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage(`Open a text editor to insert the ${what}`);
    return;
  }

  if (!await editor.edit((builder) => editor.selections.forEach((selection) => builder.replace(selection, text)))) {
    vscode.window.showErrorMessage(`Could not insert the ${what} into the editor.`);
    return;
  }
  onInserted();
  // Moves the keyboard focus from the view back to the editor so typing continues where the text was inserted.
  await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
};
