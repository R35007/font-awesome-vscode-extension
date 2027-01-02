/* eslint-disable @typescript-eslint/naming-convention */
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { TextEncoder } from "util";
import * as vscode from "vscode";
import LocalStorageService from "../LocalStorageService";
import { Settings } from "../Settings";
import { Action, Commands, ICONS_VIEW, IconSnippet, WebViewAPIMessage, WebViewAPIMessagePayload } from "../enum.constants.modal";
import IconCollectionStore from "../IconCollectionStore";
import { IconReference, filterEnabledIcons, getIconFile, getIcons, iconReferenceKey, isFamilyDisabled, toIconReference } from "../utilities";

import { ZipEntry, ZipLayout, countZipTargets, formatZipSummary, getZipEntries, summarizeZipEntries, toSafeFileName, writeIconsZip, createIconsZip } from "../iconZip";
import { SNIPPET_TYPES, SnippetType, getLabel as labelOf, getSnippet } from "../iconSnippets";
import { readIconSvgs, withSvg } from "../iconFiles";
import { logger } from "../logger";
import { AnimationStore, copyAnimationCss, SYNCED_ANIMATION, toPreviewAnimation } from "../animations";
import { insertIntoEditor } from "../editor";
import { ComparisonSnapshot, makeComparison, readComparisonInput, syncComparison } from "../comparison";
import { DEFAULT_VIEW, normalizeViewType } from "../viewType";
import { enterIconSize, updateCollectionTitle } from "../viewStatus";
import getWebView, { getAnimationData, getLoadingView, getStatusView } from "./WebView";

const RENDER_DELAY_MS = 150;
// Icons are sent to a page that is already open in messages of this size, so the page can handle them one after the other.
const CATALOG_MESSAGE_SIZE = 250;
const CATALOG_YIELD_MS = 0;
const yieldToExtensionHost = () => new Promise((resolve) => setTimeout(resolve, CATALOG_YIELD_MS));

/** A fingerprint of the icons of each family, to find out which families a page has to be updated with. */
const digestFamilies = (icons: IconSnippet[]) => {
  const hashes = new Map<string, ReturnType<typeof crypto.createHash>>();
  for (const icon of icons) {
    let hash = hashes.get(icon.family);
    if (!hash) hashes.set(icon.family, hash = crypto.createHash("sha1"));
    hash.update(JSON.stringify(icon));
    hash.update("\n");
  }
  return new Map([...hashes].map(([family, hash]) => [family, hash.digest("hex")]));
};

/** The buttons of the status page can only run these commands. */
const STATUS_ACTION_COMMANDS: Record<string, string> = {
  manageFamilies: Commands.MANAGE_ICON_FAMILIES,
  openSettings: Commands.OPEN_SETTINGS,
  reload: Commands.REFRESH_VIEW,
  showLog: Commands.SHOW_LOG,
  addCustomIconsFolder: Commands.ADD_CUSTOM_ICONS_FOLDER,
};
const FILTERED_ICONS_TIMEOUT_MS = 3000;

/** The renderer is a webassembly module, so it is loaded the first time a png is saved and not while the extension starts. */
let resvgLoaded: Promise<typeof import("@resvg/resvg-wasm")> | undefined;
const loadResvg = (extensionPath: string) => (resvgLoaded ??= (async () => {
  const resvg = await import("@resvg/resvg-wasm");
  await resvg.initWasm(await fs.promises.readFile(path.join(extensionPath, "out", "resvg.wasm")));
  return resvg;
})().catch((err) => {
  resvgLoaded = undefined;
  throw err;
}));

const PNG_COLORS = { Black: "#000000", Gray: "#808080", White: "#ffffff" };

/** The folder the save dialogs open in: the first workspace folder, otherwise the home folder. */
const getDefaultSaveFolder = () => vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir());

/**
 * Renders the svg as a png that fits in the given size. The svg is rasterized straight at the target size
 * (instead of its own size, which is blurry once enlarged) and the icon is colored through the `fill` of the svg.
 */
const renderPng = async (extensionPath: string, svg: string, color: string, { width, height }: { width: number; height: number }): Promise<Uint8Array> => {
  const { Resvg } = await loadResvg(extensionPath);
  const colored = svg.replace(/<svg\b[^>]*>/i, (root) => root.replace(/\sfill\s*=\s*("[^"]*"|'[^']*')/i, "").replace(/<svg\b/i, `<svg fill="${color}"`));
  const { width: svgWidth, height: svgHeight } = new Resvg(colored);
  const fitWidth = (width || Infinity) / svgWidth <= (height || Infinity) / svgHeight;
  const value = Math.max(1, Math.round(fitWidth ? width || height : height || width));
  return new Resvg(colored, { fitTo: { mode: fitWidth ? "width" : "height", value } }).render().asPng();
};


export class IconsView implements vscode.WebviewViewProvider {
  public static readonly viewType = ICONS_VIEW;

  private _view?: vscode.WebviewView;
  private _comparison?: ComparisonSnapshot;
  private _animationFavorites: string[] = [];
  private _refreshAnimationPicker?: () => void;
  private _comparisonRevision = 0;
  private _renderTimer?: NodeJS.Timeout;
  private readonly _onDidChangeCatalog = new vscode.EventEmitter<void>();
  /** Fires after the icons were loaded again, e.g. when custom icon sources changed. */
  public readonly onDidChangeCatalog = this._onDidChangeCatalog.event;
  private readonly _onDidChangeViewState = new vscode.EventEmitter<"selectedIcon" | "iconSize">();
  /** Fires when the icon size, or the selected icon and its svg, may have changed. */
  public readonly onDidChangeViewState = this._onDidChangeViewState.event;
  defaultViewState = {
    showOnlyFavoriteIcons: false,
    showOnlyRecentIcons: false,
    showIconName: true,
    showCategoryBadge: false,
    sortByFeature: true,
    sortByRandom: false,
    copySnippetAs: "name",
    snippetMode: "copy",
    iconFamily: "all",
    iconCategory: "all",
    iconSize: 25,
    searchText: "",
    matchWholeWord: false,
    viewType: DEFAULT_VIEW,
    isInverted: false,
    iconAnimation: "none",
    pauseOnHover: false,
  };

  private _loaded = false;
  // The page that is showing, so a later change can be sent to it instead of replacing it (see renderPage).
  private _pageReady = false;
  private _pageDigests = new Map<string, string>();
  private _catalogTransferPending = false;
  private _catalogRevision = 0;
  private _resolveLoaded!: () => void;
  /** Settles once the first attempt to read the icons is over, so other features can wait for the catalog without failing. */
  public readonly whenLoaded = new Promise<void>((resolve) => { this._resolveLoaded = resolve; });

  private _allIcons: IconSnippet[];
  private _catalog: IconSnippet[];
  private _filterRequests = new Map<number, (icons: IconReference[]) => void>();
  private _lastRequestId = 0;

  constructor(
    private readonly _extensionUri: vscode.Uri,
    private readonly _storage: LocalStorageService,
    private readonly _favorites: IconCollectionStore,
    private readonly _recent: IconCollectionStore,
    private readonly _animations: AnimationStore,
    private _icons: IconSnippet[] = []
  ) {
    this._catalog = _icons;
    this._allIcons = this._icons = filterEnabledIcons(_icons);
    _animations.onDidChange(() => this.syncAnimationList());
    vscode.commands.executeCommand("setContext", "iconViewType", this.viewState.viewType);
    vscode.commands.executeCommand("setContext", "iconViewInverted", this.viewState.isInverted);
    vscode.commands.executeCommand("setContext", "iconViewWholeWord", this.viewState.matchWholeWord);
    vscode.commands.executeCommand("setContext", "iconViewInsertMode", this.viewState.snippetMode === "insert");
    vscode.commands.executeCommand("setContext", "iconViewSnippetType", this.viewState.copySnippetAs);
  }

  private syncAnimationList() {
    this.menuAction("UpdateAnimations", getAnimationData(this._animations.items));
  }

  public updateAnimationFavorites(ids: string[]) {
    this._animationFavorites = ids;
    this._refreshAnimationPicker?.();
    this.menuAction("UpdateAnimationFavorites", { ids, only: this._storage.getValue("favoriteAnimationsOnly", false) });
  }

  public async setFavoriteAnimationsOnly(value: boolean) {
    await this._storage.setValue("favoriteAnimationsOnly", value);
    await vscode.commands.executeCommand("setContext", "favoriteAnimationsOnly", value);
    this._refreshAnimationPicker?.();
    this.menuAction("UpdateAnimationFavorites", { ids: this._animationFavorites, only: value });
  }

  private get selectedAnimation() {
    const id = this._storage.getValue("iconAnimation", this.defaultViewState.iconAnimation);
    if (id !== SYNCED_ANIMATION) return this._animations.get(id);
    return this._animations.get(this.syncedAnimationId) ?? this._animations.items[0];
  }

  private get syncedAnimationId() {
    return this._storage.getValue<string>("animationsView.selectedId", "");
  }

  public syncSelectedAnimation() {
    this.menuAction("UpdateSyncedAnimation", this.syncedAnimationId);
  }

  /** Every loaded icon, including the ones of disabled families. */
  public get catalog() {
    return this._catalog;
  }

  /** The icons of the enabled families. */
  public get allIcons() {
    return this._allIcons;
  }

  public get viewState() {
    const showOnlyFavoriteIcons = this._storage.getValue("showOnlyFavoriteIcons", this.defaultViewState.showOnlyFavoriteIcons);
    const showOnlyRecentIcons = this._storage.getValue("showOnlyRecentIcons", this.defaultViewState.showOnlyRecentIcons);
    const showIconName = this._storage.getValue("showIconName", this.defaultViewState.showIconName);
    const showCategoryBadge = this._storage.getValue("showCategoryBadge", this.defaultViewState.showCategoryBadge);
    const sortByFeature = this._storage.getValue("sortByFeature", this.defaultViewState.sortByFeature);


    const copySnippetAs = this._storage.getValue("copySnippetAs", this.defaultViewState.copySnippetAs);
    const snippetMode = this._storage.getValue("snippetMode", this.defaultViewState.snippetMode);
    const viewType = normalizeViewType(this._storage.getValue("viewType", this.defaultViewState.viewType));
    const matchWholeWord = this._storage.getValue("matchWholeWord", this.defaultViewState.matchWholeWord);

    const iconFamily = this._storage.getValue("iconFamily", this.defaultViewState.iconFamily);
    const iconCategory = this._storage.getValue("iconCategory", this.defaultViewState.iconCategory);

    const iconSize = Math.min(150, Math.max(0, this._storage.getValue("iconSize", this.defaultViewState.iconSize)));
    const isInverted = this._storage.getValue("isInverted", this.defaultViewState.isInverted);
    const iconAnimation = this._storage.getValue("iconAnimation", this.defaultViewState.iconAnimation);


    // The favorites are only references; the webview looks them up in the icons it already has.
    const favoriteIcons = this._favorites.items;
    const searchText = this._storage.getValue("searchText", this.defaultViewState.searchText);

    // Only the name and family are stored; the icon itself comes from the loaded icons, so it is never out of date.
    const stored = this._storage.getValue("selectedIcon", undefined) as IconReference | undefined;
    const storedIcon = stored?.family ? this.findIcon(stored) : undefined;
    // An icon that is gone, or of a disabled family, can't stay selected.
    const selectedIcon = storedIcon && !isFamilyDisabled(storedIcon.family) ? storedIcon : this._icons[0] || ({} as IconSnippet);

    return {
      showOnlyFavoriteIcons,
      showOnlyRecentIcons,
      showIconName,
      showCategoryBadge,
      showIconHover: this._storage.preference("showIconHover"),
      showAnimations: !this._storage.preference("preferReducedMotion"),
      sortByFeature,
      sortByRandom: this._storage.getValue("sortByRandom", this.defaultViewState.sortByRandom),
      randomizeShuffle: Settings.randomizeShuffle,
      copySnippetAs,
      snippetMode,
      iconFamily,
      iconCategory,
      iconSize,
      searchText,
      matchWholeWord,
      displayControls: this._storage.displayControls("icons"),
      viewType,
      isInverted,
      iconAnimation,
      syncedAnimation: this.syncedAnimationId,
      pauseOnHover: this._storage.getValue("iconPauseOnHover", false),
      favoriteAnimationsOnly: this._storage.getValue("favoriteAnimationsOnly", false),
      favoriteAnimations: this._animationFavorites,
      selectedIcon,
      favoriteIcons,
      recentIcons: this._recent.items,
    };
  }

  public setViewState(key: string, value: any) {
    if (key === "favoriteIcons") this._favorites.set(value);
    else this._storage.setValue(key, key === "selectedIcon" ? toIconReference(value) : value);
    if (key === "iconFamily" || key === "iconCategory" || key === "searchText") this.syncFiltersContext();
    if (key === "viewType" || key === "isInverted" || key === "matchWholeWord") {
      vscode.commands.executeCommand("setContext", key === "viewType" ? "iconViewType" : key === "isInverted" ? "iconViewInverted" : "iconViewWholeWord", value);
    }
    if (key === "snippetMode") vscode.commands.executeCommand("setContext", "iconViewInsertMode", value === "insert");
    if (key === "copySnippetAs") vscode.commands.executeCommand("setContext", "iconViewSnippetType", value);
    if (key === "showOnlyFavoriteIcons" || key === "showOnlyRecentIcons") {
      vscode.commands.executeCommand("setContext", key, value);
      this.syncTitle(key === "showOnlyFavoriteIcons" ? value : undefined, key === "showOnlyRecentIcons" ? value : undefined);
    }
    if (key === "selectedIcon" || key === "iconSize") this._onDidChangeViewState.fire(key);
  }

  public async chooseIconSize() {
    const size = await enterIconSize(this.viewState.iconSize);
    if (size !== undefined) await this.setDisplayOption("iconSize", size);
  }

  public async setDisplayOption(...[key, value]: ["viewType" | "snippetMode" | "copySnippetAs", string] | ["isInverted", boolean] | ["iconSize", number]) {
    await this._storage.setValue(key, value);
    if (key === "iconSize") this._onDidChangeViewState.fire(key);
    if (key === "viewType") await vscode.commands.executeCommand("setContext", "iconViewType", value);
    else if (key === "isInverted") await vscode.commands.executeCommand("setContext", "iconViewInverted", value);
    else if (key === "snippetMode") await vscode.commands.executeCommand("setContext", "iconViewInsertMode", value === "insert");
    else if (key === "copySnippetAs") await vscode.commands.executeCommand("setContext", "iconViewSnippetType", value);
    this.menuAction("SetDisplayOption", { key, value });
  }

  public toggleInsertMode() {
    return this.setDisplayOption("snippetMode", this.viewState.snippetMode === "insert" ? "copy" : "insert");
  }

  public async toggleWholeWord() {
    const value = !this.viewState.matchWholeWord;
    await this._storage.setValue("matchWholeWord", value);
    await vscode.commands.executeCommand("setContext", "iconViewWholeWord", value);
    this.menuAction("SetWholeWord", value);
  }

  public async chooseAnimation() {
    type AnimationItem = vscode.QuickPickItem & { id: string };
    const picker = vscode.window.createQuickPick<AnimationItem>();
    const copyButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon("copy"), tooltip: "Copy animation CSS" };
    picker.title = "Icon Animation";
    picker.placeholder = "Choose an animation";
    const update = () => {
      const current = this.viewState.iconAnimation;
      const onlyFavorites = this._storage.getValue("favoriteAnimationsOnly", false);
      const entries: AnimationItem[] = [
        { id: "none", label: "No Animation" },
        { id: SYNCED_ANIMATION, label: "Sync with Animate View" },
        ...this._animations.items.filter(({ id }) => !onlyFavorites || this._animationFavorites.includes(id) || id === current)
          .map(({ id, label }) => ({ id, label, buttons: [copyButton] })),
      ];
      picker.items = entries;
      const active = entries.find(({ id }) => id === current);
      if (active) picker.activeItems = [active];
    };
    update();
    this._refreshAnimationPicker = update;
    const subscription = this._animations.onDidChange(update);
    picker.onDidTriggerItemButton(({ item }) => { void copyAnimationCss(this._animations.get(item.id)); });
    picker.onDidAccept(async () => {
      const item = picker.selectedItems[0];
      if (!item) return;
      if (item.id !== "none" && item.id !== SYNCED_ANIMATION && !this._animations.get(item.id)) {
        vscode.window.showWarningMessage("This animation is no longer available.");
        update();
        return;
      }
      try {
        await this._storage.setValue("iconAnimation", item.id);
        this.menuAction("SetIconAnimation", item.id);
        picker.hide();
      } catch (error) {
        logger.error("Could not save the icon animation", error);
        vscode.window.showErrorMessage("Could not save the icon animation.");
      }
    });
    picker.onDidHide(() => {
      if (this._refreshAnimationPicker === update) this._refreshAnimationPicker = undefined;
      subscription.dispose();
      picker.dispose();
    });
    picker.show();
  }

  /** The selected icon with its svg; undefined while the icons are still being read. */
  public async getSelectedIcon() {
    const { selectedIcon } = this.viewState;
    return selectedIcon?.name ? withSvg(selectedIcon) : undefined;
  }

  /** Drives the visibility of the clear button in the view title. */
  private syncFiltersContext() {
    const { iconFamily, iconCategory, searchText } = this.defaultViewState;
    const active =
      this._storage.getValue("iconFamily", iconFamily) !== iconFamily ||
      this._storage.getValue("iconCategory", iconCategory) !== iconCategory ||
      String(this._storage.getValue("searchText", searchText)).trim() !== searchText;
    vscode.commands.executeCommand("setContext", "hasActiveFilters", active);
  }

  /** Resets the family, category and search text inside the page, so nothing is reloaded. */
  public clearFilters() {
    this.menuAction("ClearFilters", true);
  }

  public syncSort() {
    const { sortByFeature, sortByRandom, randomizeShuffle } = this.viewState;
    this.menuAction("SetIconSort", { sortByFeature, sortByRandom, randomizeShuffle });
  }

  public shuffleIcons() {
    if (this.viewState.sortByRandom) this.menuAction("ShuffleIcons", true);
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
    this.syncTitle();

    this._view.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri],
    };

    this.showPage(this._view.webview);

    this._view.onDidDispose(() => {
      clearTimeout(this._renderTimer);
      this._view = undefined;
    });

    this._view.webview.onDidReceiveMessage(this.onDidReceiveMessage);
    this._view.onDidChangeVisibility(() => {
      if (webviewView.visible && this._pageReady) {
        this.syncSort();
        this.shuffleIcons();
      }
    });
  }

  /**
   * Updates the page. Quick successive requests (e.g. toggling favorites) are merged into one update that uses the latest state.
   */
  private scheduleRender() {
    clearTimeout(this._renderTimer);
    this._renderTimer = setTimeout(() => this.renderPage(), RENDER_DELAY_MS);
  }

  /** Replaces the page. The whole catalog is part of the new page, so this is the expensive way to update the view. */
  private showPage(webview: vscode.Webview) {
    this._catalogRevision++;
    this._catalogTransferPending = false;
    this._pageReady = false;
    this._pageDigests = digestFamilies(this._icons);
    webview.html = this.buildHtml(webview);
  }

  /**
   * A page that already shows the icons only receives what changed, so the search text, the focus and the filters stay as they are.
   * The page is replaced when it is not ready for messages yet, or when it has to change from or to a status page.
   * The page has to keep running while hidden (`retainContextWhenHidden`); a hidden page that was dropped would miss these messages.
   */
  private renderPage() {
    const webview = this._view?.webview;
    if (!webview) return;
    if (!(this._pageReady && this._loaded && this._icons.length)) return this.showPage(webview);
    if (this._catalogTransferPending) return;

    // Only the families that were turned on, turned off or changed (e.g. a custom icon folder) are sent.
    const digests = digestFamilies(this._icons);
    const changed = new Set([...digests].filter(([family, digest]) => this._pageDigests.get(family) !== digest).map(([family]) => family));
    const removeFamilies = [...this._pageDigests.keys()].filter((family) => !digests.has(family) || changed.has(family));
    const added = this._icons.filter((icon) => changed.has(icon.family));
    this._pageDigests = digests;
    if (!removeFamilies.length && !added.length) return this.menuAction("HideLoader", true);

    const revision = ++this._catalogRevision;
    void this.sendCatalog(revision, removeFamilies, added);
  }

  /** Sends a catalog in bounded messages, yielding so a large custom catalog cannot monopolize the extension host. */
  private async sendCatalog(revision: number, removeFamilies: string[], added: IconSnippet[]) {
    const webview = this._view?.webview;
    if (!webview) return;
    this._catalogTransferPending = true;
    try {
      this.menuAction("ShowLoader", true);
      const current = () => revision === this._catalogRevision && this._pageReady && this._view?.webview === webview;
      if (!current() || !await webview.postMessage({ type: "IconsBegin", value: { revision, removeFamilies } })) return;
      for (let index = 0; index < added.length; index += CATALOG_MESSAGE_SIZE) {
        if (!current() || !await webview.postMessage({ type: "IconsChunk", value: { revision, icons: added.slice(index, index + CATALOG_MESSAGE_SIZE) } })) return;
        await yieldToExtensionHost();
      }
      if (current()) await webview.postMessage({ type: "IconsEnd", value: { revision } });
    } catch (error) {
      logger.error("Could not send the icon catalog to the view", error);
      vscode.window.showErrorMessage(`Could not load the icon catalog: ${error instanceof Error ? error.message : String(error)}`);
      this.menuAction("HideLoader", true);
    } finally {
      if (revision === this._catalogRevision) {
        this._catalogTransferPending = false;
        if (this._pageReady) this.renderPage();
      }
    }
  }

  private startInitialCatalogTransfer() {
    if (!this._loaded || !this._icons.length || this._catalogTransferPending) return;
    const revision = ++this._catalogRevision;
    void this.sendCatalog(revision, [], this._icons);
  }

  private buildHtml(webview: vscode.Webview) {
    if (!this._loaded) return getLoadingView(webview, this._extensionUri, "Loading icons...");
    if (this._icons.length) return getWebView(webview, this._extensionUri, this._icons, this.viewState, this._animations.items);
    // A page without any icon is of no use, so it explains why and offers what can fix it.
    return this._catalog.length
      ? getStatusView(webview, this._extensionUri, "Every icon family is turned off, so there are no icons to show.", [
        { id: "manageFamilies", label: "Manage icon families" },
        { id: "openSettings", label: "Open settings" },
      ])
      : getStatusView(webview, this._extensionUri, "No icons were found. They could not be read, or the icons folder is empty.", [
        { id: "reload", label: "Reload icons" },
        { id: "showLog", label: "Show log" },
        { id: "addCustomIconsFolder", label: "Add custom icons folder" },
      ]);
  }

  /** Reads the icons in the background after the extension started. The view shows a loading message until they are ready. */
  public async load() {
    const problemsBefore = logger.problemCount;
    try {
      // Nothing was asked for yet, so problems are logged and summarized in one message below.
      await this.refreshView(undefined, false);
    } catch (error) {
      logger.error("Could not load the icons", error);
      this._loaded = true;
      this.scheduleRender();
    } finally {
      this._resolveLoaded();
    }
    if (logger.problemCount > problemsBefore) {
      vscode.window.showWarningMessage("Some icons could not be loaded.", "Show Log").then((choice) => choice && logger.show());
    }
  }

  private async getSnippet({ selectedIcon, copyType }: WebViewAPIMessagePayload) {
    const snippet = selectedIcon && SNIPPET_TYPES.includes(copyType as SnippetType) ? getSnippet(await withSvg(selectedIcon), copyType as SnippetType, this.selectedAnimation) : undefined;
    if (!snippet) vscode.window.showWarningMessage(`${selectedIcon ? labelOf(selectedIcon) : "Icon"} has no ${copyType} snippet`);
    return snippet;
  }

  private async copyIcon(payload: WebViewAPIMessagePayload) {
    const snippet = await this.getSnippet(payload);
    if (!snippet) return;
    try {
      await vscode.env.clipboard.writeText(snippet);
      this.addRecentIcon(payload.selectedIcon);
      vscode.window.showInformationMessage(`${labelOf(payload.selectedIcon)} icon - ${payload.copyType} copied to clipboard 📋`);
    } catch (error) {
      logger.error("Could not copy the icon snippet", error);
      vscode.window.showErrorMessage(`Could not copy the icon snippet: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async insertIcon(payload: WebViewAPIMessagePayload) {
    const snippet = await this.getSnippet(payload);
    if (!snippet) return;

    await insertIntoEditor(snippet, "icon snippet", () => {
      this.addRecentIcon(payload.selectedIcon);
      vscode.window.setStatusBarMessage(`${labelOf(payload.selectedIcon)} icon - ${payload.copyType} inserted`, 3000);
    });
  }

  /** Keeps the most recently used icons first, without duplicates. */
  private addRecentIcon(icon: IconSnippet | undefined) {
    const reference = toIconReference(icon);
    if (!reference) return;
    const recent = [reference, ...this._recent.items.filter((item) => iconReferenceKey(item) !== iconReferenceKey(reference))];
    this._recent.set(recent);
    this.menuAction("UpdateRecentIcons", this._recent.items);
  }

  public async clearRecentIcons() {
    const count = this._recent.items.length;
    if (!count) {
      vscode.window.showInformationMessage("There are no recently used icons to clear.");
      return;
    }

    const clear = "Clear All";
    const choice = await vscode.window.showWarningMessage(`Clear all ${count} recently used icon${count === 1 ? "" : "s"}? This cannot be undone.`, { modal: true }, clear);
    if (choice !== clear) return;

    this._recent.set([]);
    this.menuAction("UpdateRecentIcons", this._recent.items);
    await this._recent.flush();
    vscode.window.showInformationMessage("Recently used icons cleared.");
  }

  public async saveIcon(icon: IconSnippet = this.viewState.selectedIcon) {
    if (!icon?.name) {
      vscode.window.showWarningMessage("Select an icon to save first.");
      return;
    }

    try {
      const selectedIcon = await withSvg(icon);
      const savedPathUri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.joinPath(getDefaultSaveFolder(), toSafeFileName(selectedIcon.name)),
        filters: { Vector: ["svg"], Image: ["png"], React: ["jsx", "tsx"] },
        title: `Save ${labelOf(selectedIcon)} (${selectedIcon.name}) icon`,
      });

      if (!savedPathUri) return;

      const extension = path.extname(savedPathUri.fsPath).toLowerCase();
      let content: Uint8Array;

      if (extension === ".png") {
        const iconColor = await this.pickPngColor();
        if (!iconColor) return;
        content = await renderPng(this._extensionUri.fsPath, selectedIcon.svg, PNG_COLORS[iconColor], Settings.pngDimensions);
      } else if (extension === ".svg") {
        content = new TextEncoder().encode(selectedIcon.svg);
      } else if (extension === ".jsx" || extension === ".tsx") {
        content = new TextEncoder().encode(getSnippet(selectedIcon, extension.slice(1) as SnippetType));
      } else {
        vscode.window.showWarningMessage(`Nothing was saved: "${extension || savedPathUri.fsPath}" is not supported. Save the icon as .svg, .png, .jsx or .tsx.`);
        return;
      }

      await vscode.workspace.fs.writeFile(savedPathUri, content);
      this.addRecentIcon(selectedIcon);
      await vscode.commands.executeCommand("vscode.open", savedPathUri);
    } catch (error) {
      logger.error("Could not save the icon", error);
      vscode.window.showErrorMessage(`Could not save the icon: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** The color of a saved png: the `pngIconColor` setting, or the choice of the user when it is "Prompt". */
  private async pickPngColor(): Promise<keyof typeof PNG_COLORS | undefined> {
    const setting = Settings.pngIconColor;
    if (setting in PNG_COLORS) return setting as keyof typeof PNG_COLORS;
    return (await vscode.window.showQuickPick(Object.keys(PNG_COLORS), { title: "Icon Color", placeHolder: "Pick a icon color to save" })) as
      | keyof typeof PNG_COLORS
      | undefined;
  }

  // On receive any message from webview. A failing message is logged and never affects the next ones.
  private onDidReceiveMessage = async (data: WebViewAPIMessage) => {
    try {
      await this.handleMessage(data);
    } catch (error) {
      logger.error(`Could not handle the "${data?.type}" message of the view`, error);
      if (data?.type === Action.SET_COMPARISON || data?.type === Action.COMPARISON_ERROR) vscode.window.showErrorMessage("Could not select the icon for comparison.");
      if (data?.type === Action.SYNC_COMPARISON) vscode.window.showErrorMessage("Could not sync the icon comparison.");
    }
  };

  private async handleMessage(data: WebViewAPIMessage) {
    switch (data?.type) {
      case Action.WEBVIEW_READY: {
        this._pageReady = true;
        this.syncSort();
        this.menuAction("SetComparison", this._comparison);
        this.menuAction("ToggleSyncComparison", this._storage.preference("syncComparison"));
        this.menuAction("SetDisplayControls", this._storage.displayControls("icons"));
        this.menuAction("SetWholeWord", this.viewState.matchWholeWord);
        this.menuAction("SetIconAnimation", this.viewState.iconAnimation);
        this.syncFiltersContext();
        this.menuAction("ToggleIconHover", this._storage.preference("showIconHover"));
        this.menuAction("ToggleAnimations", !this._storage.preference("preferReducedMotion"));
        this.menuAction("TogglePauseOnHover", this._storage.getValue("iconPauseOnHover", false));
        this.updateAnimationFavorites(this._animationFavorites);
        // The file may have changed while the page was loading.
        this.syncAnimationList();
        this.menuAction("SyncCollections", {
          showOnlyFavoriteIcons: this.viewState.showOnlyFavoriteIcons,
          showOnlyRecentIcons: this.viewState.showOnlyRecentIcons,
          favoriteIcons: this._favorites.items,
          recentIcons: this._recent.items,
        });
        this.startInitialCatalogTransfer();
        break;
      }
      case Action.SET_VIEW_STATE: {
        this.setViewState(data.payload.key, data.payload.value);
        break;
      }
      case Action.REMOVE_RECENT: {
        const reference = toIconReference(data.payload.value);
        if (!reference) throw new Error("Invalid recent icon");
        this._recent.set(this._recent.items.filter((item) => iconReferenceKey(item) !== iconReferenceKey(reference)));
        this.menuAction("UpdateRecentIcons", this._recent.items);
        break;
      }
      case Action.COMPARISON_ERROR:
        throw new Error("The context icon is no longer available");
      case Action.REVEAL_ERROR:
        vscode.window.showErrorMessage("Could not reveal the icon because it is no longer available.");
        break;
      case Action.SYNC_COMPARISON: {
        if (!this._storage.preference("syncComparison") || !this._comparison) break;
        const input = readComparisonInput({ ...data.payload.value, svg: this._comparison.svg, label: this._comparison.label, pauseOnHover: this._comparison.pauseOnHover });
        const animation = input.animationId === "none" ? undefined : this._animations.get(input.animationId);
        if (input.animationId !== "none" && !animation) throw new Error("The current animation is no longer available");
        this._comparison = {
          ...syncComparison(this._comparison, input, animation && toPreviewAnimation(animation)),
          snippetAnimation: animation && { className: animation.className, faClass: animation.faClass },
        };
        break;
      }
      case Action.SET_COMPARISON: {
        const revision = ++this._comparisonRevision;
        if (data.payload.value === null || data.payload.value === undefined) this._comparison = undefined;
        else {
          const input = readComparisonInput({ ...data.payload.value, svg: "pending" });
          const reference = toIconReference(data.payload.value.icon);
          const icon = reference && this._allIcons.find((item) => item.name === reference.name && item.family === reference.family);
          if (!icon) throw new Error("The comparison icon is no longer available");
          const animation = input.animationId === "none" ? undefined : this._animations.get(input.animationId);
          if (input.animationId !== "none" && !animation) throw new Error("The comparison animation is no longer available");
          const snapshot = makeComparison(input, animation && toPreviewAnimation(animation));
          const { svg } = await withSvg(icon);
          if (revision !== this._comparisonRevision) break;
          if (!svg) throw new Error("The comparison icon could not be read");
          this._comparison = {
            ...snapshot,
            svg,
            icon: { ...icon, label: labelOf(icon), svg },
            snippetAnimation: animation && { className: animation.className, faClass: animation.faClass },
          };
        }
        this.menuAction("SetComparison", this._comparison);
        break;
      }
      case Action.COPY: {
        await this.copyIcon(data.payload);
        break;
      }
      case Action.COPY_ANIMATION: {
        await copyAnimationCss(this._animations.get(data.payload?.id));
        break;
      }
      case Action.INSERT: {
        await this.insertIcon(data.payload);
        break;
      }
      case Action.EDIT: {
        await this.editIcon(data.payload.selectedIcon);
        break;
      }
      case Action.SAVE: {
        await this.saveIcon(data.payload.selectedIcon);
        break;
      }
      case Action.FILTERED_ICONS: {
        const { requestId, icons } = data.payload as unknown as { requestId: number; icons: IconReference[] };
        this._filterRequests.get(requestId)?.(icons);
        break;
      }
      case Action.STATUS_ACTION: {
        const key = data.payload?.key;
        if (key === "browseCustomIconsFolder") await vscode.commands.executeCommand(Commands.ADD_CUSTOM_ICONS_FOLDER, { browse: true });
        else if (STATUS_ACTION_COMMANDS[key]) await vscode.commands.executeCommand(STATUS_ACTION_COMMANDS[key]);
        break;
      }
      case Action.GET_ICON_SVGS: {
        await this.sendIconSvgs(data.payload as unknown as { icons: IconReference[] });
        break;
      }
    }
  }

  /** Opens the svg file of the icon in an editor. The page only sends the name and family; the file comes from the icons of the host. */
  private async editIcon(reference: IconReference) {
    const icon = typeof reference?.name === "string" && typeof reference?.family === "string" ? this.findIcon(reference) : undefined;
    const file = icon && getIconFile(icon);
    if (!icon) {
      vscode.window.showWarningMessage("This icon has no svg to edit.");
      return;
    }
    try {
      // A built-in icon is packed in the package and has no file on disk: its svg opens as a new document.
      if (!file || !fs.existsSync(file)) {
        const { svg } = await withSvg(icon);
        const document = await vscode.workspace.openTextDocument({ language: "xml", content: svg });
        await vscode.window.showTextDocument(document, { preview: false });
        return;
      }
      await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
    } catch (error) {
      logger.error(`Could not open the svg of ${labelOf(icon)}`, error);
      vscode.window.showErrorMessage(`Could not open the svg of ${labelOf(icon)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private _svgLookup?: { source: IconSnippet[]; icons: Map<string, IconSnippet> };

  /** The page only sends names; where an svg file lives comes from the icons of the host, never from the page. */
  private findIcon({ name, family }: IconReference): IconSnippet | undefined {
    if (this._svgLookup?.source !== this._icons) {
      this._svgLookup = { source: this._icons, icons: new Map(this._icons.map((icon) => [`${icon.family}\u0000${icon.name}`, icon])) };
    }
    return this._svgLookup.icons.get(`${family}\u0000${name}`);
  }

  /** The page only holds the names of the built-in icons; it asks for the svg of the icons it is about to show. */
  private async sendIconSvgs({ icons }: { icons: IconReference[] }) {
    const requested = (Array.isArray(icons) ? icons : []).filter((icon) => typeof icon?.name === "string" && typeof icon?.family === "string");
    // Every requested icon is answered, even when its file cannot be read, so the page never waits for it.
    const svgs = await readIconSvgs(requested.map((reference) => this.findIcon(reference) ?? reference)).catch((error) => {
      logger.error("Could not read the svg of the requested icons", error);
      return requested.map(() => "");
    });
    this.menuAction("IconSvgs", requested.map(({ name, family }, index) => ({ name, family, svg: svgs[index] })));
  }

  /** Asks the page for the icons it shows right now. Resolves to undefined when the page is not available or does not answer. */
  private requestFilteredIcons(): Promise<IconReference[] | undefined> {
    const webview = this._view?.webview;
    if (!webview) return Promise.resolve(undefined);

    const requestId = ++this._lastRequestId;
    return new Promise((resolve) => {
      const finish = (icons?: IconReference[]) => {
        clearTimeout(timer);
        this._filterRequests.delete(requestId);
        resolve(icons);
      };
      const timer = setTimeout(finish, FILTERED_ICONS_TIMEOUT_MS);
      this._filterRequests.set(requestId, finish);
      webview.postMessage({ type: "GetFilteredIcons", value: requestId }).then((delivered) => delivered || finish(), () => finish());
    });
  }

  /** The icons shown in the view: the page's answer, or the stored family, category and favorites filters when the page can't answer (`fromStoredFilters`). */
  private async getVisibleIcons(): Promise<{ icons: IconSnippet[]; fromStoredFilters: boolean }> {
    const { iconFamily, iconCategory, favoriteIcons, showOnlyRecentIcons, recentIcons } = this.viewState;
    const favorites = this.favoritesOnly ? new Set(favoriteIcons.map(iconReferenceKey)) : undefined;
    const recent = showOnlyRecentIcons ? new Set(recentIcons.map(iconReferenceKey)) : undefined;

    const shown = await this.requestFilteredIcons();
    if (shown) {
      const catalog = new Map(this._allIcons.map((icon) => [iconReferenceKey(icon), icon]));
      const icons = shown.flatMap((reference) => ((!favorites || favorites.has(iconReferenceKey(reference))) && (!recent || recent.has(iconReferenceKey(reference))) ? catalog.get(iconReferenceKey(reference)) : undefined) ?? []);
      return { icons, fromStoredFilters: false };
    }

    const catalog = new Map(this._allIcons.map((icon) => [iconReferenceKey(icon), icon]));
    const source = recent ? recentIcons.flatMap((reference) => catalog.get(iconReferenceKey(reference)) ?? []) : this._allIcons;
    const icons = source.filter((icon) =>
      (iconFamily === "all" || icon.family === iconFamily) &&
      (iconCategory === "all" || icon.categories.some((category) => category.toLowerCase() === iconCategory.toLowerCase())) &&
      (!favorites || favorites.has(iconReferenceKey(icon)))
    );
    return { icons, fromStoredFilters: true };
  }

  private get favoritesOnly() {
    return this._storage.getValue("showOnlyFavoriteIcons", false);
  }

  /** Asks for the ZIP layout in a modal; native dialogs have no checkboxes, so each layout is a button. Returns undefined when cancelled. */
  private async askZipLayout(icons: IconSnippet[], onlyCategory?: string): Promise<{ layout: ZipLayout; entries: ZipEntry[] } | undefined> {
    const nested = getZipEntries(icons, { onlyCategory, layout: "nested" });
    if (!nested.length) return undefined;
    const unique = getZipEntries(icons, { onlyCategory, layout: "unique" });
    const flat = getZipEntries(icons, { onlyCategory, layout: "flat" });
    const totals = countZipTargets(nested);
    const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

    // Without icons in several categories "Unique Only" would give the same files as "All Categories".
    const hasCopies = nested.length > unique.length;
    const labels = { nested: "All Categories", unique: "Unique Only", flat: "Flat" };
    const detail = [
      `${plural(totals.icons, "icon")} in ${plural(totals.categories, "category", "categories")} and ${plural(totals.families, "family", "families")}.`,
      "",
      `${labels.nested} - ${plural(nested.length, "file")}: ${hasCopies ? "an icon is copied into every category folder." : "icons are saved in their category folder."}`,
      ...(hasCopies ? [`${labels.unique} - ${plural(unique.length, "file")}: each icon is saved once, in its first category.`] : []),
      `${labels.flat} - ${plural(flat.length, "file")}: icons go straight into the family folder, with no category folders.`,
    ].join("\n");

    const choice = await vscode.window.showInformationMessage(
      `Download ${plural(totals.icons, "icon")} as a ZIP?`,
      { modal: true, detail },
      labels.nested,
      ...(hasCopies ? [labels.unique] : []),
      labels.flat
    );
    if (choice === labels.nested) return { layout: "nested", entries: nested };
    if (choice === labels.unique) return { layout: "unique", entries: unique };
    if (choice === labels.flat) return { layout: "flat", entries: flat };
    return undefined;
  }

  public async downloadZip() {
    const { icons, fromStoredFilters } = await this.getVisibleIcons();
    if (!icons.length) {
      vscode.window.showInformationMessage("There are no icons to download for the current filters.");
      return;
    }

    if (fromStoredFilters) {
      vscode.window.showWarningMessage("The icon view did not answer, so the ZIP uses the saved family, category and favorites filters. The search text is not applied.");
    }

    const { iconFamily, iconCategory } = this.viewState;
    const chosen = await this.askZipLayout(icons, iconCategory === "all" ? undefined : iconCategory);
    if (!chosen) return;
    const { layout, entries } = chosen;

    const fileName = [this.favoritesOnly ? "favorites" : this.viewState.showOnlyRecentIcons ? "recent" : "all", iconFamily, iconCategory, layout === "flat" ? "flat" : "all"].filter((value) => value !== "all").map((value) => toSafeFileName(value)).join("-") || "font-awesome-icons";
    const savedPathUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(getDefaultSaveFolder(), `${fileName}.zip`),
      filters: { ZIP: ["zip"] },
      title: `Save ${icons.length} icon${icons.length === 1 ? "" : "s"} as ZIP`,
    });
    if (!savedPathUri) return;

    const iconCount = new Set(entries.map(({ icon }) => icon)).size;
    const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Creating ZIP with ${plural(iconCount, "icon")}...` },
        // A local file is written as a stream; other locations (for example a virtual file system) need the whole archive.
        async () => (savedPathUri.scheme === "file" ? writeIconsZip(entries, savedPathUri.fsPath) : vscode.workspace.fs.writeFile(savedPathUri, await createIconsZip(entries)))
      );
    } catch (error) {
      vscode.window.showErrorMessage(`Could not save the icons ZIP: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }

    const showInExplorer = "Show in File Explorer";
    // An icon is saved once in each of its categories, so the file count can be higher than the icon count.
    const copies = entries.length > iconCount ? ` (${plural(entries.length, "file")}, one per category)` : "";
    const choice = await vscode.window.showInformationMessage(
      `Saved ${plural(iconCount, "SVG icon")}${copies} to ${path.basename(savedPathUri.fsPath)}.`,
      { modal: true, detail: formatZipSummary(summarizeZipEntries(entries)) },
      showInExplorer
    );
    if (choice === showInExplorer) await vscode.commands.executeCommand("revealFileInOS", savedPathUri);
  }

  public async clearFavorites() {
    const count = this._favorites.items.length;
    if (!count) {
      vscode.window.showInformationMessage("There are no favorite icons to remove.");
      return;
    }

    const remove = "Remove All";
    const choice = await vscode.window.showWarningMessage(`Remove all ${count} favorite icon${count === 1 ? "" : "s"}? This cannot be undone.`, { modal: true }, remove);
    if (choice !== remove) return;

    this.setViewState("favoriteIcons", []);
    this.menuAction("UpdateFavoriteIcons", this._favorites.items);
    await this._favorites.flush();
    vscode.window.showInformationMessage("All favorite icons removed.");
  }

  public async refreshView(icons?: IconSnippet[], notify = true) {
    // The current page keeps its loader up while the icons are read; the new page shows its own once it replaces this one.
    this.menuAction("ShowLoader", true);
    try {
      this._catalog = icons ?? await getIcons(notify);
    } catch (error) {
      this.menuAction("HideLoader", true);
      throw error;
    }
    this._icons = this._allIcons = filterEnabledIcons(this._catalog);
    this._loaded = true;
    this.shuffleIcons();
    this.scheduleRender();
    this._onDidChangeCatalog.fire();
    this._onDidChangeViewState.fire("selectedIcon");
  }

  /** Applies the enabled icon families, using the icons that are already loaded. */
  public applyIconFamilies() {
    this.menuAction("ShowLoader", true);
    this._icons = this._allIcons = filterEnabledIcons(this._catalog);
    this.scheduleRender();
    this._onDidChangeViewState.fire("selectedIcon");
  }

  /** Writes collection changes that are still waiting to be saved. */
  public async flushCollections() {
    await Promise.all([this._favorites.flush(), this._recent.flush()]);
  }

  public menuAction(key: string, value: any) {
    this?._view?.webview.postMessage({ type: key, value });
  }

  /** Switches between all icons and the favorites inside the page, which already holds every icon, so nothing is rebuilt or reloaded. */
  public showFavoritesFilter(value: boolean) {
    this.syncTitle(value, value ? false : undefined);
    this.menuAction("ToggleFavorites", value);
  }

  public showRecentFilter(value: boolean) {
    this.syncTitle(value ? false : undefined, value);
    this.menuAction("ToggleRecentIcons", value);
  }

  private syncTitle(favorites = this._storage.getValue("showOnlyFavoriteIcons", false), recent = this._storage.getValue("showOnlyRecentIcons", false)) {
    updateCollectionTitle(this._view, "Icon", favorites, recent);
  }

  public async copyContextSnippet(type: string) {
    if (!this._view || !await this._view.webview.postMessage({ type: "CopyIconSnippet", value: type })) {
      vscode.window.showErrorMessage("Could not copy the icon snippet because the icon view is unavailable.");
    }
  }

  public async revealContextIcon() {
    if (!this._view || !await this._view.webview.postMessage({ type: "Reveal" })) {
      vscode.window.showErrorMessage("Could not reveal the icon because the icon view is unavailable.");
    }
  }

  public async editContextIcon() {
    if (!this._view || !await this._view.webview.postMessage({ type: "EditIcon" })) {
      vscode.window.showErrorMessage("Could not edit the icon because the icon view is unavailable.");
    }

  }

  public async saveContextIcon() {
    if (!this._view || !await this._view.webview.postMessage({ type: "SaveIcon" })) {
      vscode.window.showErrorMessage("Could not save the icon because the icon view is unavailable.");
    }
  }

  public async compareContextIcon() {
    if (!this._view || !await this._view.webview.postMessage({ type: "SelectForCompare" })) {
      vscode.window.showErrorMessage("Could not compare the icon because the icon view is unavailable.");
    }
  }
}
