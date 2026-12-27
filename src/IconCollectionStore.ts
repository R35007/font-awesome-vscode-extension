import { TextDecoder, TextEncoder } from "util";
import * as vscode from "vscode";
import { logger } from "./logger";
import { IconReference, iconReferenceKey, parseFavoritesFile, toIconReference } from "./utilities";

const SAVE_DELAY_MS = 300;

/** The global state key of the favorites. It is the only key in Settings Sync, so favorites follow the user to other machines. */
export const SYNCED_FAVORITES_KEY = "font-awesome.favoriteIcons";
export const SYNCED_ANIMATION_FAVORITES_KEY = "font-awesome.favoriteAnimations";

/**
 * Stores icon references. With a `synced` memento (the favorites) the list lives in global state, which Settings Sync can
 * carry to other machines; without it (the recent icons) the list is a file in global storage, which stays on this machine.
 */
export default class IconCollectionStore {
  private _items: IconReference[] = [];
  private _timer?: NodeJS.Timeout;
  private _pending = false;
  private _writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly _directory: vscode.Uri,
    private readonly _collection: "favorites" | "recentIcons",
    private readonly _limit = Infinity,
    private readonly _synced?: vscode.Memento,
    private readonly _scope: "icons" | "animations" = "icons"
  ) { }

  private get file() {
    return vscode.Uri.joinPath(this._directory, this._collection === "favorites" ? "favorites.json" : "recent-icons.json");
  }

  private get syncedKey() {
    return this._scope === "animations" ? SYNCED_ANIMATION_FAVORITES_KEY : SYNCED_FAVORITES_KEY;
  }

  public get items(): IconReference[] {
    return this._items;
  }

  public async init() {
    if (this._synced) {
      const stored = this._synced.get<unknown>(this.syncedKey);
      this._items = IconCollectionStore.unique(Array.isArray(stored) ? stored.flatMap((icon) => toIconReference(icon) ?? []) : []).slice(0, this._limit);
      return;
    }
    await this.initFromFile();
  }

  private async initFromFile() {
    try {
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(this.file));
      const data = this._collection === "favorites" ? parseFavoritesFile(text) : JSON.parse(text)?.recentIcons;
      if (!Array.isArray(data)) throw new Error("The file does not contain a recent icons list.");
      this._items = IconCollectionStore.unique(data.flatMap((icon) => toIconReference(icon) ?? [])).slice(0, this._limit);
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError) || error.code !== "FileNotFound") {
        // A file that cannot be read must not stop the extension: keep a copy of it and start with an empty list.
        this._items = [];
        const backup = await this.backupUnreadableFile();
        logger.error(`Could not read ${this.file.fsPath}`, error);
        vscode.window.showWarningMessage(
          `Could not read the ${this._collection === "favorites" ? "favorite" : "recent"} ${this._scope}, so the list was reset: ${error instanceof Error ? error.message : String(error)}${backup ? ` A copy of the file was saved as ${backup}.` : ""}`
        );
        return;
      }
      this._items = [];
    }
  }

  /** Copies the unreadable file next to the original so its content is not lost when the list is saved again. */
  private async backupUnreadableFile() {
    try {
      const name = `${this._collection === "favorites" ? "favorites" : "recent-icons"}.corrupt-${Date.now()}.json`;
      await vscode.workspace.fs.copy(this.file, vscode.Uri.joinPath(this._directory, name), { overwrite: true });
      return name;
    } catch {
      return undefined;
    }
  }

  /** Replaces the list. Icons are accepted too; only their name and family are kept. */
  public set(items: Partial<IconReference>[]) {
    this._items = IconCollectionStore.unique(items.flatMap((icon) => toIconReference(icon) ?? [])).slice(0, this._limit);
    this._pending = true;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Saves a change that is still waiting for its delay, so no timer outlives the extension. */
  public dispose() {
    void this.flush();
  }

  /** Writes any change that is still waiting for the delay to pass. */
  public async flush() {
    clearTimeout(this._timer);
    let saved = true;
    if (this._pending) {
      this._pending = false;
      saved = await this.write();
    }
    await this._writing;
    return saved;
  }

  private write() {
    const items = this._items;
    const content = new TextEncoder().encode(JSON.stringify({ version: 1, [this._collection]: items }, null, 2));
    let saved = false;
    // Writes run one after another so an older list can never overwrite a newer one.
    this._writing = this._writing.then(async () => {
      try {
        if (this._synced) {
          await this._synced.update(this.syncedKey, items);
        } else {
          await vscode.workspace.fs.createDirectory(this._directory);
          await vscode.workspace.fs.writeFile(this.file, content);
        }
        saved = true;
      } catch (error) {
        logger.error(`Could not save the ${this._collection}`, error);
        vscode.window.showErrorMessage(`Could not save the ${this._collection === "favorites" ? "favorite" : "recent"} ${this._scope}: ${error instanceof Error ? error.message : String(error)}`);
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
