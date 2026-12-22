import { TextDecoder, TextEncoder } from "util";
import * as vscode from "vscode";
import LocalStorageService from "./LocalStorageService";
import { IconReference, iconReferenceKey, parseFavoritesFile, toIconReference } from "./utilities";

const FILE_NAME = "favorites.json";
const SAVE_DELAY_MS = 300;
const LEGACY_KEY = "favoriteIcons";

/**
 * Keeps the favorite icons as small `{ name, family }` references in a JSON file in the extension's global storage.
 * The list is read once and served from memory, so the webview never has to look the favorites up in the full icon set.
 */
export default class FavoritesStore {
  private _items: IconReference[] = [];
  private _timer?: NodeJS.Timeout;
  private _pending = false;
  private _writing: Promise<void> = Promise.resolve();

  constructor(private readonly _directory: vscode.Uri, private readonly _legacy: LocalStorageService) { }

  private get file() {
    return vscode.Uri.joinPath(this._directory, FILE_NAME);
  }

  public get items(): IconReference[] {
    return this._items;
  }

  public async init() {
    try {
      this._items = FavoritesStore.unique(parseFavoritesFile(new TextDecoder().decode(await vscode.workspace.fs.readFile(this.file))));
    } catch {
      // No file yet (or an unreadable one): continue with the favorites that earlier versions kept in the workspace state.
      const legacy = this._legacy.getValue<Partial<IconReference>[]>(LEGACY_KEY, []);
      this._items = FavoritesStore.unique(legacy.flatMap((icon) => toIconReference(icon) ?? []));
      if (this._items.length) {
        await this.write();
        this._legacy.setValue(LEGACY_KEY, undefined);
      }
    }
  }

  /** Replaces the list. Icons are accepted too; only their name and family are kept. */
  public set(items: Partial<IconReference>[]) {
    this._items = FavoritesStore.unique(items.flatMap((icon) => toIconReference(icon) ?? []));
    this._pending = true;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Writes any change that is still waiting for the delay to pass. */
  public async flush() {
    clearTimeout(this._timer);
    if (this._pending) {
      this._pending = false;
      await this.write();
    }
    await this._writing;
  }

  private write() {
    const content = new TextEncoder().encode(JSON.stringify({ version: 1, favorites: this._items }, null, 2));
    // Writes run one after another so an older list can never overwrite a newer one.
    this._writing = this._writing.then(async () => {
      try {
        await vscode.workspace.fs.createDirectory(this._directory);
        await vscode.workspace.fs.writeFile(this.file, content);
      } catch (error) {
        vscode.window.showErrorMessage(`Could not save the favorite icons: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    return this._writing;
  }

  private static unique(items: IconReference[]) {
    const seen = new Set<string>();
    return items.filter((item) => {
      const key = iconReferenceKey(item);
      return !seen.has(key) && !!seen.add(key);
    });
  }
}
