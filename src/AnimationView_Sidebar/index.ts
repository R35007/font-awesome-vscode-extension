/**
 * The Animations view: every animation as a card, to try out and to copy. Its controls change the previews and the CSS
 * copied from this view only.
 */
import * as vscode from "vscode";
import type { IconsView } from "../IconView_Sidebar";
import LocalStorageService from "../LocalStorageService";
import IconCollectionStore from "../IconCollectionStore";
import { Animation, AnimationControls, AnimationSnippetType, AnimationStore, animationSnippetDescription, controlledCss, copyAnimationSnippet, getAnimationSnippet, hasAnimationKeyframes, isAnimationSnippetType, toControls, toCss, toPreviewAnimation, toPreviewCss } from "../animations";
import { ComparisonSnapshot, makeComparison, readComparisonInput } from "../comparison";
import { Settings } from "../Settings";
import { ANIMATIONS_VIEW, Action, WebViewAPIMessage } from "../enum.constants.modal";
import { insertIntoEditor } from "../editor";
import { readIconSvgSync } from "../iconFiles";
import { getLabel } from "../iconSnippets";
import { logger } from "../logger";
import { getAnimationsView } from "./WebView";
import { DEFAULT_VIEW, normalizeViewType } from "../viewType";
import { enterIconSize, notifyToggle, updateCollectionTitle } from "../viewStatus";

const DEFAULT_STATE = {
  searchText: "",
  selectedId: "",
  viewType: DEFAULT_VIEW,
  matchWholeWord: false,
  isInverted: false,
  useSelectedIcon: false,
  collapsed: false,
  showName: true,
  showCategoryBadge: true,
  category: "all",
  sortByFeature: true,
  sortByRandom: false,
  playAll: true,
  pauseOnHover: true,
  showTransitions: true,
  showHover: true,
  showOnlyFavorites: false,
  showOnlyRecents: false,
  iconSize: 32,
  snippetMode: "copy",
  snippetType: "animation" as AnimationSnippetType,
  controls: {} as AnimationControls,
};

type State = typeof DEFAULT_STATE;

/** A card animates while it is selected or hovered, or all of them do when the preview is set to all cards. */
const cardTarget = (id: string) => `:is(${[
  `html .animation-card[data-animation="${id}"].selected .icon > svg`,
  `html:not(.reduce-motion) .animation-card[data-animation="${id}"]:hover .icon > svg`,
  `html.animate-all:not(.reduce-motion) .animation-card[data-animation="${id}"] .icon > svg`,
  `html .selected-icon-image[data-animation="${id}"] > svg`,
].join(", ")})`;

export class AnimationsView implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = ANIMATIONS_VIEW;

  private _view?: vscode.WebviewView;
  private _comparison?: ComparisonSnapshot;
  private _iconRequest = 0;
  private _pageReady = false;
  private readonly _subscriptions: vscode.Disposable[];

  constructor(
    private readonly _extensionUri: vscode.Uri,
    private readonly _storage: LocalStorageService,
    private readonly _animations: AnimationStore,
    private readonly _icons: IconsView,
    private readonly _favorites: IconCollectionStore,
    private readonly _recent: IconCollectionStore
  ) {
    this._subscriptions = [
      _animations.onDidChange(() => this.post("UpdateAnimations", this.getCards())),
      _icons.onDidChangeViewState((key) => { if (key !== "iconSize") void this.syncSelectedIcon(); }),
    ];
    this.syncContext();
  }

  public resolveWebviewView(webviewView: vscode.WebviewView) {
    this._view = webviewView;
    this.syncTitle();
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [this._extensionUri] };
    this._pageReady = false;
    webviewView.webview.html = getAnimationsView(webviewView.webview, this._extensionUri);
    webviewView.webview.onDidReceiveMessage(this.onDidReceiveMessage);
    webviewView.onDidDispose(() => { this._view = undefined; });
    webviewView.onDidChangeVisibility(() => { if (webviewView.visible) this.shuffle(); });
  }

  public shuffle() {
    if (this._pageReady && this.state.sortByRandom) this.post("ShuffleAnimations", true);
  }

  public syncSort() {
    this.post("UpdateState", { randomizeShuffle: Settings.randomizeShuffle });
  }

  public async copy(id: string | undefined, type: AnimationSnippetType = "animation") {
    const animation = this._animations.get(id || this.state.selectedId);
    if (!await copyAnimationSnippet(animation, type, this.cssControls) || !animation) return;
    this.addRecent(animation.id);
  }

  public async insert(id: string | undefined, type: AnimationSnippetType = "animation") {
    const animation = this._animations.get(id || this.state.selectedId);
    if (!animation) {
      vscode.window.showWarningMessage("This animation is no longer available.");
      return;
    }
    const snippet = getAnimationSnippet(animation, type, this.cssControls);
    if (snippet === undefined) {
      vscode.window.showWarningMessage(`${animation.label} has no keyframes.`);
      return;
    }
    const description = animationSnippetDescription(type);
    try {
      await insertIntoEditor(snippet, description, () => {
        this.addRecent(animation.id);
        vscode.window.setStatusBarMessage(`${animation.label} ${description} inserted`, 3000);
      });
    } catch (error) {
      logger.error(`Could not insert the ${description}`, error);
      vscode.window.showErrorMessage(`Could not insert the ${description}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private addRecent(id: string) {
    this._recent.set([{ name: id, family: "animations" }, ...this._recent.items.filter(({ name }) => name !== id)]);
    this.post("UpdateRecents", this._recent.items.map(({ name }) => name));
  }

  public async compare(id: string | undefined) {
    if (!id || !this._view || !await this._view.webview.postMessage({ type: "SelectForCompare", value: id })) {
      vscode.window.showErrorMessage("Could not compare the animation because its card is unavailable.");
    }
  }

  public setSyncComparison(value: boolean) {
    this.post("ToggleSyncComparison", value);
  }

  public async chooseIconSize() {
    const size = await enterIconSize(this.state.iconSize);
    if (size !== undefined) await this.setDisplayOption("iconSize", size);
  }

  public async setDisplayOption(...[key, value]: ["viewType" | "snippetMode" | "snippetType", string] | ["isInverted", boolean] | ["iconSize", number]) {
    await this.setState(key, value);
    this.post("SetDisplayOption", { key, value });
  }

  public toggleInsertMode() {
    return this.setDisplayOption("snippetMode", this.state.snippetMode === "insert" ? "copy" : "insert");
  }

  public toggleInverted() {
    return this.setDisplayOption("isInverted", !this.state.isInverted);
  }

  public setDisplayControls(value: ReturnType<LocalStorageService["displayControls"]>) {
    this.post("SetDisplayControls", value);
  }

  public async toggleWholeWord() {
    const value = !this.state.matchWholeWord;
    await this.setState("matchWholeWord", value);
    this.post("SetWholeWord", value);
  }

  public async toggleSelectedIcon() {
    const value = !this.state.useSelectedIcon;
    await this.setState("useSelectedIcon", value);
    this.post("SetSelectedIconPreview", value);
  }

  public async reveal(id: string | undefined) {
    if (!id || !this._view || !await this._view.webview.postMessage({ type: "Reveal", value: id })) {
      vscode.window.showErrorMessage("Could not reveal the animation because its preview is unavailable.");
    }
  }

  /** The controls of the view, with what the playback mode adds to the copied CSS. */
  private get cssControls(): AnimationControls {
    const { controls, pauseOnHover } = this.state;
    return { ...controls, pauseOnHover };
  }

  /** Resets the search text, the category and the controls. */
  public async clearFilters() {
    await Promise.all(["searchText", "category", "controls"].map((key) => this._storage.setValue(`animationsView.${key}`, DEFAULT_STATE[key as keyof State])));
    this.syncContext();
    this.post("ClearFilters", this.getCards());
  }

  public async setOption(key: "showName" | "showCategoryBadge" | "sortByFeature" | "sortByRandom" | "playAll" | "pauseOnHover" | "showTransitions" | "showHover", value: boolean) {
    // Choosing another sort turns the random one off.
    if (key === "sortByFeature") await this.setState("sortByRandom", false);
    await this.setState(key, value);
    this.post("UpdateState", key === "sortByFeature" ? { sortByRandom: false, sortByFeature: value } : { [key]: value });
    if (key === "sortByFeature") {
      void vscode.window.showInformationMessage(`Animations sorted ${value ? "by feature" : "alphabetically"}.`);
    } else if (key === "sortByRandom") {
      void vscode.window.showInformationMessage("Animations sorted randomly.");
    } else {
      const labels = {
        showName: "Animation names",
        showCategoryBadge: "Animation category badges",
        playAll: "Play all animations",
        pauseOnHover: "Pause animations on hover",
        showTransitions: "Animation reduced motion",
        showHover: "Animation hover",
      };
      notifyToggle(labels[key], key === "showTransitions" ? !value : value);
    }
  }

  public togglePlayback(key: "playAll" | "pauseOnHover") {
    return this.setOption(key, !this.state[key]);
  }

  public async toggleCollection(key: "showOnlyFavorites" | "showOnlyRecents") {
    const value = !this.state[key];
    const other = key === "showOnlyFavorites" ? "showOnlyRecents" : "showOnlyFavorites";
    await this.setState(key, value);
    await this.setState(other, false);
    this.post("UpdateState", { [key]: value, [other]: false });
    notifyToggle(key === "showOnlyFavorites" ? "Favorite animations filter" : "Recent animations filter", value);
  }

  public async clearCollection(favorites: boolean) {
    const store = favorites ? this._favorites : this._recent;
    const label = favorites ? "favorite" : "recently used";
    if (!store.items.length) {
      vscode.window.showInformationMessage(`There are no ${label} animations to clear.`);
      return;
    }
    const clear = "Clear All";
    if (await vscode.window.showWarningMessage(`Clear all ${store.items.length} ${label} animations? This cannot be undone.`, { modal: true }, clear) !== clear) return;
    store.set([]);
    if (favorites) this._icons.updateAnimationFavorites([]);
    const saved = await store.flush();
    this.post(favorites ? "UpdateFavorites" : "UpdateRecents", []);
    if (saved) vscode.window.showInformationMessage(`${favorites ? "Favorite" : "Recently used"} animations cleared.`);
  }

  public refreshView() {
    this._animations.reload();
    this._pageReady = false;
    if (this._view) this._view.webview.html = getAnimationsView(this._view.webview, this._extensionUri);
  }

  public async flushCollections() {
    await Promise.all([this._favorites.flush(), this._recent.flush()]);
  }

  public dispose() {
    for (const subscription of this._subscriptions) subscription.dispose();
  }

  private get state(): State {
    const state = Object.fromEntries(Object.entries(DEFAULT_STATE).map(([key, value]) => [key, this._storage.getValue<unknown>(`animationsView.${key}`, value)])) as State;
    return { ...state, viewType: normalizeViewType(state.viewType), snippetType: isAnimationSnippetType(state.snippetType) ? state.snippetType : "animation", controls: toControls(state.controls) };
  }

  /** Drives the buttons and checkmarks of the view title. */
  private syncContext() {
    const { searchText, category, controls, showName, showCategoryBadge, sortByFeature, sortByRandom, playAll, pauseOnHover, showOnlyFavorites, showOnlyRecents, showTransitions, showHover, viewType, isInverted, matchWholeWord, useSelectedIcon, snippetMode } = this.state;
    vscode.commands.executeCommand("setContext", "animationViewInsertMode", snippetMode === "insert");
    vscode.commands.executeCommand("setContext", "animationViewSnippetType", this.state.snippetType);
    vscode.commands.executeCommand("setContext", "hasActiveAnimationFilters", !!searchText.trim() || category !== "all" || Object.keys(controls).length > 0);
    vscode.commands.executeCommand("setContext", "showAnimationName", showName);
    vscode.commands.executeCommand("setContext", "showAnimationCategoryBadge", showCategoryBadge);
    vscode.commands.executeCommand("setContext", "animationViewType", viewType);
    vscode.commands.executeCommand("setContext", "animationViewInverted", isInverted);
    vscode.commands.executeCommand("setContext", "animationViewWholeWord", matchWholeWord);
    vscode.commands.executeCommand("setContext", "animationViewPreview", useSelectedIcon);
    for (const [key, value] of Object.entries({ animationSortByFeature: sortByFeature, animationSortByRandom: sortByRandom, animationPlayAll: playAll, animationPauseOnHover: pauseOnHover, animationPreferReducedMotion: !showTransitions, animationShowHover: showHover, showOnlyFavoriteAnimations: showOnlyFavorites, showOnlyRecentAnimations: showOnlyRecents })) {
      vscode.commands.executeCommand("setContext", key, value);
    }
    this.syncTitle();
  }

  private syncTitle() {
    const { showOnlyFavorites, showOnlyRecents } = this.state;
    updateCollectionTitle(this._view, "Animate", showOnlyFavorites, showOnlyRecents);
  }

  private getCards() {
    const { controls } = this.state;
    const fallbackIcon = readIconSvgSync({ family: "phosphor", name: "pulse-bold" });
    return this._animations.items.map((animation: Animation) => {
      const { id, label, icon, className, faClass, categories, keywords } = animation;
      return {
        id,
        label,
        categories: categories ?? [],
        keywords: keywords ?? [],
        className: className || `animate-${id}`,
        faClass,
        hasKeyframes: hasAnimationKeyframes(animation),
        icon: icon || fallbackIcon,
        css: toCss(controlledCss(animation, this.cssControls)),
        previewCss: toPreviewCss(toPreviewAnimation(animation, controls), { target: cardTarget(id), keyframePrefix: `preview-${id}_`, reserveSpace: false }),
        previewSpace: animation.previewSpace,
      };
    });
  }

  private async syncSelectedIcon() {
    if (!this._view) return;
    // Reading an svg takes a moment, so only the icon that was selected last is sent.
    const request = ++this._iconRequest;
    try {
      const icon = await this._icons.getSelectedIcon();
      if (request === this._iconRequest) this.post("UpdateSelectedIcon", icon ? { svg: icon.svg, label: getLabel(icon) } : undefined);
    } catch (error) {
      logger.error("Could not read the selected icon", error);
    }
  }

  private post(type: string, value: unknown) {
    this._view?.webview.postMessage({ type, value });
  }

  private onDidReceiveMessage = async (data: WebViewAPIMessage) => {
    try {
      switch (data?.type) {
        case Action.WEBVIEW_READY: {
          this._pageReady = true;
          this.post("Init", {
            state: { ...this.state, randomizeShuffle: Settings.randomizeShuffle },
            animations: this.getCards(),
            animationsEnabled: this.state.showTransitions,
            iconHover: this.state.showHover,
            favorites: this._favorites.items.map(({ name }) => name),
            recents: this._recent.items.map(({ name }) => name),
            comparison: this._comparison,
            syncComparison: this._storage.preference("syncComparison"),
            displayControls: this._storage.displayControls("animations"),
          });
          await this.syncSelectedIcon();
          break;
        }
        case Action.SET_VIEW_STATE: {
          await this.setState(data.payload.key, data.payload.value);
          break;
        }
        case Action.COMPARISON_ERROR:
          throw new Error("The context animation is no longer available");
        case Action.REVEAL_ERROR:
          vscode.window.showErrorMessage("Could not reveal the animation because it is no longer available.");
          break;
        case Action.SYNC_COMPARISON: {
          if (!this._storage.preference("syncComparison") || !this._comparison) break;
          const input = readComparisonInput({ ...data.payload.value, svg: this._comparison.svg, label: this._comparison.label, pauseOnHover: this._comparison.pauseOnHover, animationId: "none" });
          this._comparison = { ...this._comparison, size: input.size, inverted: input.inverted };
          break;
        }
        case Action.SET_COMPARISON: {
          if (data.payload.value === null || data.payload.value === undefined) this._comparison = undefined;
          else {
            const input = readComparisonInput(data.payload.value);
            const animation = this._animations.get(input.animationId);
            if (!animation) throw new Error("The comparison animation is no longer available");
            const controls = toControls(input.controls);
            this._comparison = {
              ...makeComparison(input, toPreviewAnimation(animation, controls)),
              animationDetails: {
                id: animation.id,
                label: animation.label,
                className: animation.className || `animate-${animation.id}`,
                faClass: animation.faClass,
                categories: animation.categories ?? [],
                css: toCss(controlledCss(animation, { ...controls, pauseOnHover: input.pauseOnHover })),
              },
            };
          }
          this.post("SetComparison", this._comparison);
          break;
        }
        case Action.SET_FAVORITES: {
          const ids: unknown = data.payload.value;
          if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string" && /^[a-z0-9][a-z0-9-]*$/.test(id))) throw new Error("Invalid favorite animation IDs");
          this._favorites.set(ids.map((name: string) => ({ name, family: "animations" })));
          this._icons.updateAnimationFavorites(this._favorites.items.map(({ name }) => name));
          this.post("UpdateFavorites", this._favorites.items.map(({ name }) => name));
          break;
        }
        case Action.REMOVE_RECENT: {
          const id: unknown = data.payload.id;
          if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error("Invalid recent animation ID");
          this._recent.set(this._recent.items.filter((item) => item.name !== id));
          this.post("UpdateRecents", this._recent.items.map(({ name }) => name));
          break;
        }
        case Action.COPY_ANIMATION: {
          const type = data.payload.copyType ?? "animation";
          if (!isAnimationSnippetType(type)) throw new Error("Invalid animation snippet type");
          await this.copy(data.payload.id, type);
          break;
        }
        case Action.INSERT: {
          const type = data.payload.copyType ?? "animation";
          if (!isAnimationSnippetType(type)) throw new Error("Invalid animation snippet type");
          await this.insert(data.payload.id, type);
          break;
        }
        case Action.STATUS_ACTION: {
          if (data.payload.key === "editAnimations") await this._animations.edit();
          break;
        }
      }
    } catch (error) {
      logger.error(`Could not handle the "${data?.type}" message of the animations view`, error);
      if (data?.type === Action.SET_COMPARISON || data?.type === Action.COMPARISON_ERROR) vscode.window.showErrorMessage("Could not select the animation for comparison.");
      if (data?.type === Action.SYNC_COMPARISON) vscode.window.showErrorMessage("Could not sync the animation comparison.");
      if (data?.type === Action.COPY_ANIMATION || data?.type === Action.INSERT) vscode.window.showErrorMessage("Could not use the animation snippet.");
      if (data?.type === Action.SET_VIEW_STATE && data.payload?.key === "snippetType") vscode.window.showErrorMessage("Could not save the animation snippet selection.");
    }
  };

  private async setState(key: string, value: unknown) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_STATE, key) || typeof value !== typeof DEFAULT_STATE[key as keyof State]) throw new Error(`Invalid animation view state: ${key}`);
    if (key === "snippetType" && !isAnimationSnippetType(value)) throw new Error("Invalid animation snippet type");
    if (key === "iconSize" && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 150 || !Number.isInteger(value))) throw new Error("Invalid animation icon size");
    const pausedOnHover = this.cssControls.pauseOnHover;
    await this._storage.setValue(`animationsView.${key}`, key === "controls" ? toControls(value) : value);
    this.syncContext();
    if (key === "selectedId") this._icons.syncSelectedAnimation();
    // The previews and the CSS are built here, so they are sent again with the new values.
    if (key === "controls" || this.cssControls.pauseOnHover !== pausedOnHover) this.post("UpdateAnimations", this.getCards());
  }
}
