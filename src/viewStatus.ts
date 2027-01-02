import * as vscode from "vscode";

export function updateCollectionTitle(view: vscode.WebviewView | undefined, name: string, favorites: boolean, recent: boolean) {
  if (view) view.title = recent ? `${name}: Recent` : favorites ? `${name}: Favourites` : undefined;
}

/** The largest size of the slider of both views; the smallest is 0. */
const MAX_ICON_SIZE = 150;

export async function enterIconSize(current: number) {
  const size = await vscode.window.showInputBox({
    title: "Icon Size",
    prompt: `Enter a whole number from 0 to ${MAX_ICON_SIZE}`,
    value: `${current}`,
    validateInput: (value) => /^\d+$/.test(value.trim()) && Number(value) <= MAX_ICON_SIZE
      ? undefined : `Size must be a whole number from 0 to ${MAX_ICON_SIZE}, without decimals.`,
  });
  return size === undefined ? undefined : Number(size);
}

export function notifyToggle(label: string, enabled: boolean) {
  void vscode.window.showInformationMessage(`${label} ${enabled ? "enabled" : "disabled"}.`);
}
