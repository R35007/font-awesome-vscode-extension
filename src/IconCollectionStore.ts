import { TextDecoder, TextEncoder } from "util";
import * as vscode from "vscode";
import LocalStorageService from "./LocalStorageService";
import { IconReference, iconReferenceKey, parseFavoritesFile, toIconReference } from "./utilities";

const SAVE_DELAY_MS = 300;

/** Stores icon references in global storage, migrating the previous workspace-state list when needed. */
export default class IconCollectionStore {
  private _items: IconReference[] = [];
  private _timer?: NodeJS.Timeout;
  private _pending = false;
  private _writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly _directory: vscode.Uri,
    private readonly _legacy: LocalStorageService,
    private readonly _collection: "favorites" | "recentIcons",
    private readonly _limit = Infinity
  ) { }

  private get file() {
    return vscode.Uri.joinPath(this._directory, this._collection === "favorites" ? "favorites.json" : "recent-icons.json");
  }

  private get legacyKey() {
    return this._collection === "favorites" ? "favoriteIcons" : "recentIcons";
  }

  public get items(): IconReference[] {
    return this._items;
  }

  public async init() {
    try {
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(this.file));
      const data = this._collection === "favorites" ? parseFavoritesFile(text) : JSON.parse(text)?.recentIcons;
      if (!Array.isArray(data)) throw new Error("The file does not contain a recent icons list.");
      this._items = IconCollectionStore.unique(data.flatMap((icon) => toIconReference(icon) ?? [])).slice(0, this._limit);
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError) || error.code !== "FileNotFound") {
        vscode.window.showErrorMessage(`Could not read the ${this._collection === "favorites" ? "favorite" : "recent"} icons: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      const legacy = this._legacy.getValue<Partial<IconReference>[]>(this.legacyKey, []);
      this._items = IconCollectionStore.unique(legacy.flatMap((icon) => toIconReference(icon) ?? [])).slice(0, this._limit);
      if (this._items.length) {
        if (await this.write()) this._legacy.setValue(this.legacyKey, undefined);
      }
    }
  }

  /** Replaces the list. Icons are accepted too; only their name and family are kept. */
  public set(items: Partial<IconReference>[]) {
    this._items = IconCollectionStore.unique(items.flatMap((icon) => toIconReference(icon) ?? [])).slice(0, this._limit);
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
    const content = new TextEncoder().encode(JSON.stringify({ version: 1, [this._collection]: this._items }, null, 2));
    let saved = false;
    // Writes run one after another so an older list can never overwrite a newer one.
    this._writing = this._writing.then(async () => {
      try {
        await vscode.workspace.fs.createDirectory(this._directory);
        await vscode.workspace.fs.writeFile(this.file, content);
        saved = true;
      } catch (error) {
        vscode.window.showErrorMessage(`Could not save the ${this._collection === "favorites" ? "favorite" : "recent"} icons: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    return this._writing.then(() => saved);
  }

  private static unique(items: IconReference[]) {
    const seen = new Set<string>();
    return items.filter((item) => {
      const key = iconReferenceKey(item);
      return !seen.has(key) && !!seen.add(key);
    });
  }
}
