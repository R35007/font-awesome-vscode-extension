import * as vscode from "vscode";

export function updateCollectionTitle(view: vscode.WebviewView | undefined, name: string, favorites: boolean, recent: boolean) {
  if (view) view.title = recent ? `${name}: Recent` : favorites ? `${name}: Favourites` : undefined;
}

export function notifyToggle(label: string, enabled: boolean) {
  void vscode.window.showInformationMessage(`${label} ${enabled ? "enabled" : "disabled"}.`);
}
