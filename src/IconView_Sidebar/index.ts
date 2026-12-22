/* eslint-disable @typescript-eslint/naming-convention */
import * as path from "path";
import { TextDecoder, TextEncoder } from "util";
import * as vscode from "vscode";
import LocalStorageService from "../LocalStorageService";
import { Settings } from "../Settings";
import { Action, ICONS_VIEW, IconSnippet, WebViewAPIMessage, WebViewAPIMessagePayload } from "../enum.constants.modal";
import { IconReference, filterEnabledIcons, getIcons, getJsxComponentSnippet, getTsxComponentSnippet, iconReferenceKey, isFamilyDisabled, migrateFamily, parseFavoritesFile, toIconReference } from "../utilities";

import getWebView from "./WebView";

const MAX_RECENT_ICONS = 20;
const RENDER_DELAY_MS = 150;

let sharp: any;
try {
  sharp = require("sharp");
} catch (err) {
  console.error(err);
}

const ViewType = {
  Staggered: "staggered",
  List: "list",
  Grid: "grid",
};


export class IconsView implements vscode.WebviewViewProvider {
  public static readonly viewType = ICONS_VIEW;

  private _view?: vscode.WebviewView;
  private _renderTimer?: NodeJS.Timeout;
  defaultViewState = {
    showOnlyFavoriteIcons: false,
    showIconName: true,
    showCategoryBadge: false,
    sortByFeature: true,
    copySnippetAs: "name",
    snippetMode: "copy",
    iconFamily: "all",
    iconCategory: "all",
    iconSize: 25,
    searchText: "",
    matchWholeWord: false,
    viewType: ViewType.Staggered,
    isInverted: false,
  };

  private _allIcons: IconSnippet[];
  private _catalog: IconSnippet[];

  constructor(private readonly _extensionUri: vscode.Uri, private readonly _storage: LocalStorageService, private _icons: IconSnippet[]) {
    this._catalog = _icons;
    this._allIcons = this._icons = filterEnabledIcons(_icons);
  }

  /** Every loaded icon, including the ones of disabled families. */
  public get catalog() {
    return this._catalog;
  }

  /** The icons of the enabled families. */
  public get allIcons() {
    return this._allIcons;
  }

  private get favoriteIcons() {
    return filterEnabledIcons(this.viewState.favoriteIcons);
  }

  private get shownIcons() {
    return this.viewState.showOnlyFavoriteIcons ? this.favoriteIcons : this._allIcons;
  }

  public get viewState() {
    const showOnlyFavoriteIcons = this._storage.getValue("showOnlyFavoriteIcons", this.defaultViewState.showOnlyFavoriteIcons);
    const showIconName = this._storage.getValue("showIconName", this.defaultViewState.showIconName);
    const showCategoryBadge = this._storage.getValue("showCategoryBadge", this.defaultViewState.showCategoryBadge);
    const sortByFeature = this._storage.getValue("sortByFeature", this.defaultViewState.sortByFeature);


    const copySnippetAs = this._storage.getValue("copySnippetAs", this.defaultViewState.copySnippetAs);
    const snippetMode = this._storage.getValue("snippetMode", this.defaultViewState.snippetMode);
    const viewType = this._storage.getValue("viewType", this.defaultViewState.viewType);
    const matchWholeWord = this._storage.getValue("matchWholeWord", this.defaultViewState.matchWholeWord);

    const iconFamily = migrateFamily(this._storage.getValue("iconFamily", this.defaultViewState.iconFamily));
    const iconCategory = this._storage.getValue("iconCategory", this.defaultViewState.iconCategory);

    const iconSize = this._storage.getValue("iconSize", this.defaultViewState.iconSize);
    const isInverted = this._storage.getValue("isInverted", this.defaultViewState.isInverted);


    const withCurrentFamily = (icon: IconSnippet) => (icon?.family ? { ...icon, family: migrateFamily(icon.family) } : icon);
    const favoriteIcons = this._storage.getValue<IconSnippet[]>("favoriteIcons", []).map(withCurrentFamily);
    const searchText = this._storage.getValue("searchText", this.defaultViewState.searchText);

    const storedIcon = withCurrentFamily(
      this._storage.getValue("selectedIcon", showOnlyFavoriteIcons ? favoriteIcons[0] || {} : this._icons[0] || {}) as IconSnippet
    );
    // An icon of a disabled family can't stay selected.
    const selectedIcon = isFamilyDisabled(storedIcon?.family)
      ? (showOnlyFavoriteIcons ? filterEnabledIcons(favoriteIcons)[0] : this._icons[0]) || ({} as IconSnippet)
      : storedIcon;

    return {
      showOnlyFavoriteIcons,
      showIconName,
      showCategoryBadge,
      showIconHover: Settings.showIconHover !== false,
      sortByFeature,
      copySnippetAs,
      snippetMode,
      iconFamily,
      iconCategory,
      iconSize,
      searchText,
      matchWholeWord,
      viewType,
      isInverted,
      selectedIcon,
      favoriteIcons,
    };
  }

  public setViewState(key: string, value: any) {
    this._storage.setValue(key, value)
  }

  public setContext(key: string, value: any) {
    this._storage.setValue(key, value);
    vscode.commands.executeCommand('setContext', key, value);
  }

  public async resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    this._view = webviewView;

    this._view.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri],
    };

    this._view.webview.html = getWebView(this._view.webview, this._extensionUri, this._icons, this.viewState);

    this._view.onDidDispose(() => {
      clearTimeout(this._renderTimer);
      this._view = undefined;
    });

    this._view.webview.onDidReceiveMessage(this.onDidReceiveMessage);
  }

  /**
   * Replaces the page. Building and loading the page is expensive, so quick successive requests (e.g. toggling favorites)
   * are merged into one build that uses the latest state.
   */
  private scheduleRender() {
    clearTimeout(this._renderTimer);
    this._renderTimer = setTimeout(() => {
      if (this._view) this._view.webview.html = getWebView(this._view.webview, this._extensionUri, this._icons, this.viewState);
    }, RENDER_DELAY_MS);
  }

  private getSnippet({ selectedIcon, copyType }: WebViewAPIMessagePayload) {
    const snippet = selectedIcon?.[copyType];
    if (!snippet) vscode.window.showWarningMessage(`${selectedIcon?.label ?? "Icon"} has no ${copyType} snippet`);
    return snippet as string | undefined;
  }

  private async copyIcon(payload: WebViewAPIMessagePayload) {
    const snippet = this.getSnippet(payload);
    if (!snippet) return;
    try {
      await vscode.env.clipboard.writeText(snippet);
      this.addRecentIcon(payload.selectedIcon);
      vscode.window.showInformationMessage(`${payload.selectedIcon.label} icon - ${payload.copyType} copied to clipboard 📋`);
    } catch (error) {
      vscode.window.showErrorMessage(`Could not copy the icon snippet: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async insertIcon(payload: WebViewAPIMessagePayload) {
    const snippet = this.getSnippet(payload);
    if (!snippet) return;

    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("Open a text editor to insert the icon snippet");
      return;
    }

    const inserted = await editor.edit((builder) => editor.selections.forEach((selection) => builder.replace(selection, snippet)));
    if (inserted) {
      this.addRecentIcon(payload.selectedIcon);
      vscode.window.setStatusBarMessage(`${payload.selectedIcon.label} icon - ${payload.copyType} inserted`, 3000);
      // Moves the keyboard focus from the view back to the editor so typing continues where the snippet was inserted.
      await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
    }
  }

  private get recentIcons(): IconReference[] {
    return this._storage.getValue<IconReference[]>("recentIcons", []).flatMap((icon) => toIconReference(icon) ?? []);
  }

  /** Keeps the most recently used icons first, without duplicates. */
  private addRecentIcon(icon: IconSnippet | undefined) {
    const reference = toIconReference(icon);
    if (!reference) return;
    const recent = [reference, ...this.recentIcons.filter((item) => iconReferenceKey(item) !== iconReferenceKey(reference))];
    this._storage.setValue("recentIcons", recent.slice(0, MAX_RECENT_ICONS));
  }

  public async showRecentIcons() {
    const catalog = new Map(this._allIcons.map((icon) => [iconReferenceKey(icon), icon]));
    const items = this.recentIcons.flatMap((reference) => {
      const icon = catalog.get(iconReferenceKey(reference));
      return icon ? [{ label: icon.label, description: icon.family, detail: icon.name, icon }] : [];
    });

    if (!items.length) {
      vscode.window.showInformationMessage("No recently used icons yet. Copy, insert or save an icon to see it here.");
      return;
    }

    const { snippetMode, copySnippetAs } = this.viewState;
    const picked = await vscode.window.showQuickPick(items, {
      title: "Recently used icons",
      placeHolder: `Pick an icon to ${snippetMode === "insert" ? "insert" : "copy"} as ${copySnippetAs}`,
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked) return;

    const payload = { selectedIcon: picked.icon, copyType: copySnippetAs, key: "", value: undefined };
    await (snippetMode === "insert" ? this.insertIcon(payload) : this.copyIcon(payload));
  }

  public clearRecentIcons() {
    this._storage.setValue("recentIcons", []);
    vscode.window.showInformationMessage("Recently used icons cleared.");
  }

  /** Shows a notification with an "Open File" button; the notification is not awaited so callers don't wait for it to be dismissed. */
  private offerToOpenFile(message: string, uri: vscode.Uri) {
    const openFile = "Open File";
    vscode.window.showInformationMessage(message, openFile).then((choice) => {
      if (choice === openFile) return vscode.commands.executeCommand("vscode.open", uri);
    });
  }

  public async exportFavorites() {
    const favorites = this.viewState.favoriteIcons.flatMap((icon) => toIconReference(icon) ?? []);
    if (!favorites.length) {
      vscode.window.showInformationMessage("There are no favorite icons to export.");
      return;
    }

    const savedPathUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.parse("./font-awesome-favorites.json"),
      filters: { JSON: ["json"] },
      title: "Export favorite icons",
    });
    if (!savedPathUri) return;

    try {
      await vscode.workspace.fs.writeFile(savedPathUri, new TextEncoder().encode(JSON.stringify({ version: 1, favorites }, null, 2)));
      this.offerToOpenFile(`Exported ${favorites.length} favorite icon${favorites.length > 1 ? "s" : ""}.`, savedPathUri);
    } catch (error) {
      vscode.window.showErrorMessage(`Could not export the favorite icons: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  public async importFavorites() {
    const files = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: { JSON: ["json"] },
      openLabel: "Import Favorites",
      title: "Import favorite icons",
    });
    if (!files?.length) return;

    let imported: IconReference[];
    try {
      imported = parseFavoritesFile(new TextDecoder().decode(await vscode.workspace.fs.readFile(files[0])));
    } catch (error) {
      vscode.window.showErrorMessage(`Could not import the favorite icons: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }

    // Favorites of disabled families are still imported, so they come back when the family is enabled again.
    const catalog = new Map(this._catalog.map((icon) => [iconReferenceKey(icon), icon]));
    const favorites = this.viewState.favoriteIcons;
    const known = new Set(favorites.flatMap((icon) => toIconReference(icon) ?? []).map(iconReferenceKey));
    const added: IconSnippet[] = [];
    let missing = 0;

    for (const reference of imported) {
      const key = iconReferenceKey(reference);
      const icon = catalog.get(key);
      if (!icon) {
        missing++;
      } else if (!known.has(key)) {
        known.add(key);
        added.push(icon);
      }
    }

    if (added.length) {
      this.setViewState("favoriteIcons", [...favorites, ...added]);
      await this.refreshView(this._catalog);
    }

    const notFound = missing ? `, ${missing} not found in the current icon sets` : "";
    vscode.window.showInformationMessage(`Imported ${added.length} new favorite icon${added.length === 1 ? "" : "s"}${notFound}.`);
  }

  public async saveIcon(selectedIcon: IconSnippet = this.viewState.selectedIcon) {
    const savedPathUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.parse(`./${selectedIcon.name}`),
      filters: sharp ? { Vector: ["svg"], Image: ["png"], React: ["jsx", "tsx"] } : { Vector: ["svg"], React: ["jsx", "tsx"] },
      title: `Save ${selectedIcon.label} (${selectedIcon.name}) icon`,
    });

    if (!savedPathUri) return;

    const extension = path.extname(savedPathUri.fsPath);

    // Save as .png file
    if (extension === ".png" && sharp) {
      let iconColor: string | undefined = Settings.pngIconColor;

      if (Settings.pngIconColor === "Prompt") {
        iconColor = await vscode.window.showQuickPick(["Black", "Gray", "White"], {
          title: "Icon Color",
          placeHolder: "Pick a icon color to save",
        });
      }

      if (!iconColor) return;

      const color: any = {
        Black: -100,
        White: 100,
        Gray: 50,
      };

      const png = await sharp(Buffer.from(selectedIcon.svg))
        .resize({
          width: Settings.pngDimensions.width,
          height: Settings.pngDimensions.height,
          fit: "inside",
        })
        .modulate({ lightness: color[iconColor] })
        .png()
        .toBuffer();

      await vscode.workspace.fs.writeFile(savedPathUri, png);
    }

    // Save as .svg file
    if (extension === ".svg") {
      await vscode.workspace.fs.writeFile(savedPathUri, new TextEncoder().encode(selectedIcon.svg));
    }

    // Save as .jsx file
    if (extension === ".jsx") {
      await vscode.workspace.fs.writeFile(savedPathUri, new TextEncoder().encode(getJsxComponentSnippet(selectedIcon.name, selectedIcon.svg)));
    }

    // Save as .tsx file
    if (extension === ".tsx") {
      await vscode.workspace.fs.writeFile(savedPathUri, new TextEncoder().encode(getTsxComponentSnippet(selectedIcon.name, selectedIcon.svg)));
    }

    this.addRecentIcon(selectedIcon);
    await vscode.commands.executeCommand("vscode.open", savedPathUri);
  }

  // On receive any message from webview.
  private onDidReceiveMessage = (data: WebViewAPIMessage) => {
    switch (data.type) {
      case Action.WEBVIEW_READY: {
        this.menuAction("ToggleIconHover", Settings.showIconHover !== false);
        break;
      }
      case Action.SET_VIEW_STATE: {
        this.setViewState(data.payload.key, data.payload.value);
        break;
      }
      case Action.COPY: {
        this.copyIcon(data.payload);
        break;
      }
      case Action.INSERT: {
        this.insertIcon(data.payload);
        break;
      }
      case Action.SAVE: {
        this.saveIcon(data.payload.selectedIcon);
        break;
      }
    }
  };

  public async downloadIconArchive() {
    const savedPathUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.parse(`./font-awesome-icons.json`),
      filters: { JSON: ["json"] },
      title: `Save Font Awesome Icons`,
    });

    if (!savedPathUri) return;

    const archive = this._icons
      .filter(icon => this.viewState.iconFamily === 'all' ? true : icon.family === this.viewState.iconFamily)
      .filter(icon => this.viewState.iconCategory === 'all' ? true : icon.categories.find(category => category.toLowerCase() === this.viewState.iconCategory.toLowerCase()));

    try {
      await vscode.workspace.fs.writeFile(
        savedPathUri,
        new TextEncoder().encode(JSON.stringify(archive, null, vscode.window.activeTextEditor?.options.tabSize || 2))
      );
      this.offerToOpenFile(`Saved ${archive.length} icon${archive.length === 1 ? "" : "s"} to ${path.basename(savedPathUri.fsPath)}.`, savedPathUri);
    } catch (error) {
      vscode.window.showErrorMessage(`Could not save the icon archive: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  public async refreshView(icons?: IconSnippet[]) {
    // The current page keeps its loader up while the icons are read; the new page shows its own once it replaces this one.
    this.menuAction("ShowLoader", true);
    try {
      this._catalog = icons ?? await getIcons();
    } catch (error) {
      this.menuAction("HideLoader", true);
      throw error;
    }
    this._allIcons = filterEnabledIcons(this._catalog);
    this._icons = this.shownIcons;
    this.scheduleRender();
  }

  /** Applies the enabled icon families, using the icons that are already loaded. */
  public applyIconFamilies() {
    this.menuAction("ShowLoader", true);
    this._allIcons = filterEnabledIcons(this._catalog);
    this._icons = this.shownIcons;
    this.scheduleRender();
  }

  /** Switches between all icons and the favorites using the icons that are already loaded, so nothing is read from disk again. */
  public showFavoritesFilter() {
    this.menuAction("ShowLoader", true);
    this._icons = this.shownIcons;
    this.scheduleRender();
  }

  public async resetView() {
    this.menuAction("ShowLoader", true);
    try {
      this._catalog = await getIcons();
    } catch (error) {
      this.menuAction("HideLoader", true);
      throw error;
    }
    this._allIcons = filterEnabledIcons(this._catalog);
    this._icons = this._allIcons;

    this.setContext("showOnlyFavoriteIcons", false);
    this.setContext("showIconName", true);
    this.setContext("showCategoryBadge", false);
    this.setContext("sortByFeature", true);

    Object.entries(this.defaultViewState).forEach(([key, val]) => this.setViewState(key, val));

    this.scheduleRender();
  }

  public menuAction(key: string, value: any) {
    this?._view?.webview.postMessage({ type: key, value });
  }

  public async copyContextSnippet(type: string) {
    if (!this._view || !await this._view.webview.postMessage({ type: "CopyIconSnippet", value: type })) {
      vscode.window.showErrorMessage("Could not copy the icon snippet because the icon view is unavailable.");
    }
  }
}
