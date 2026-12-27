/**
 * The Animations view: every animation as a card, to try out and to copy. Its controls change the previews and the CSS
 * copied from this view only.
 */
import * as vscode from "vscode";
import type { IconsView } from "../IconView_Sidebar";
import LocalStorageService from "../LocalStorageService";
import IconCollectionStore from "../IconCollectionStore";
import { Settings } from "../Settings";
import { Animation, AnimationControls, AnimationStore, applyControls, controlledCss, copyAnimationCss, toControls, toCss, toPreviewCss } from "../animations";
import { ANIMATIONS_VIEW, Action, WebViewAPIMessage } from "../enum.constants.modal";
import { readIconSvgSync } from "../iconFiles";
import { getLabel } from "../iconSnippets";
import { logger } from "../logger";
import { getAnimationsView } from "./WebView";

const DEFAULT_STATE = {
  searchText: "",
  selectedId: "",
  viewType: "grid",
  matchWholeWord: false,
  isInverted: false,
  useSelectedIcon: false,
  collapsed: false,
  showName: true,
  showCategoryBadge: true,
  category: "all",
  sortByFeature: true,
  playAll: false,
  pauseOnHover: false,
  showOnlyFavorites: false,
  showOnlyRecents: false,
  iconSize: 32,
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

/** Entrances and exits play once. Their preview repeats, so a card is not left empty, unless the iterations are chosen. */
const previewControls = ({ categories, css }: Animation, controls: AnimationControls): AnimationControls => {
  const once = categories?.some((category) => category === "entrance" || category === "exit");
  // Repeating a scroll driven animation would leave it without a length.
  return once && !controls.iterations && !JSON.stringify(css).includes("animation-timeline") ? { ...controls, iterations: "infinite" } : controls;
};

export class AnimationsView implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = ANIMATIONS_VIEW;

  private _view?: vscode.WebviewView;
  private _iconRequest = 0;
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

  public async init() {
    const legacy = this._storage.getValue<string>("animationsView.preview", "hover");
    for (const [key, value] of [["playAll", legacy === "all" || legacy === "pauseOnHover"], ["pauseOnHover", legacy === "pauseOnHover"]] as const) {
      if (this._storage.getValue<boolean | undefined>(`animationsView.${key}`, undefined) === undefined) await this._storage.setValue(`animationsView.${key}`, value);
    }
    this.syncContext();
  }

  public resolveWebviewView(webviewView: vscode.WebviewView) {
    this._view = webviewView;
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [this._extensionUri] };
    webviewView.webview.html = getAnimationsView(webviewView.webview, this._extensionUri);
    webviewView.webview.onDidReceiveMessage(this.onDidReceiveMessage);
    webviewView.onDidDispose(() => { this._view = undefined; });
  }

  public async copy(id: string | undefined) {
    const animation = this._animations.get(id || this.state.selectedId);
    if (!await copyAnimationCss(animation, this.cssControls) || !animation) return;
    this._recent.set([{ name: animation.id, family: "animations" }, ...this._recent.items.filter(({ name }) => name !== animation.id)]);
    this.post("UpdateRecents", this._recent.items.map(({ name }) => name));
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

  public async setOption(key: "showName" | "showCategoryBadge" | "sortByFeature" | "playAll" | "pauseOnHover", value: boolean) {
    await this.setState(key, value);
    this.post("UpdateState", { [key]: value });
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
    const saved = await store.flush();
    this.post(favorites ? "UpdateFavorites" : "UpdateRecents", []);
    if (saved) vscode.window.showInformationMessage(`${favorites ? "Favorite" : "Recently used"} animations cleared.`);
  }

  public refreshView() {
    this._animations.reload();
    if (this._view) this._view.webview.html = getAnimationsView(this._view.webview, this._extensionUri);
  }

  public async flushCollections() {
    await Promise.all([this._favorites.flush(), this._recent.flush()]);
  }

  public toggleAnimations(value: boolean) {
    this.post("ToggleAnimations", value);
  }

  public toggleIconHover(value: boolean) {
    this.post("ToggleIconHover", value);
  }

  public dispose() {
    for (const subscription of this._subscriptions) subscription.dispose();
  }

  private get state(): State {
    const state = Object.fromEntries(Object.entries(DEFAULT_STATE).map(([key, value]) => [key, this._storage.getValue<unknown>(`animationsView.${key}`, value)])) as State;
    return { ...state, controls: toControls(state.controls) };
  }

  /** Drives the buttons and checkmarks of the view title. */
  private syncContext() {
    const { searchText, category, controls, showName, showCategoryBadge, sortByFeature, playAll, pauseOnHover, showOnlyFavorites, showOnlyRecents } = this.state;
    vscode.commands.executeCommand("setContext", "hasActiveAnimationFilters", !!searchText.trim() || category !== "all" || Object.keys(controls).length > 0);
    vscode.commands.executeCommand("setContext", "showAnimationName", showName);
    vscode.commands.executeCommand("setContext", "showAnimationCategoryBadge", showCategoryBadge);
    for (const [key, value] of Object.entries({ animationSortByFeature: sortByFeature, animationPlayAll: playAll, animationPauseOnHover: pauseOnHover, showOnlyFavoriteAnimations: showOnlyFavorites, showOnlyRecentAnimations: showOnlyRecents })) {
      vscode.commands.executeCommand("setContext", key, value);
    }
  }

  private getCards() {
    const { controls } = this.state;
    const fallbackIcon = readIconSvgSync({ family: "phosphor", name: "pulse-bold" });
    return this._animations.items.map((animation: Animation) => {
      const { id, label, icon, className, faClass, categories, keywords } = animation;
      const preview = applyControls(animation.css, previewControls(animation, controls));
      return {
        id,
        label,
        categories: categories ?? [],
        keywords: keywords ?? [],
        className: className || `animate-${id}`,
        faClass,
        icon: icon || fallbackIcon,
        css: toCss(controlledCss(animation, this.cssControls)),
        previewCss: toPreviewCss({ ...animation, css: preview }, { target: cardTarget(id), keyframePrefix: `preview-${id}_`, reserveSpace: false }),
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
          this.post("Init", {
            state: this.state,
            animations: this.getCards(),
            animationsEnabled: Settings.showAnimations !== false,
            iconHover: Settings.showIconHover !== false,
            favorites: this._favorites.items.map(({ name }) => name),
            recents: this._recent.items.map(({ name }) => name),
          });
          await this.syncSelectedIcon();
          break;
        }
        case Action.SET_VIEW_STATE: {
          await this.setState(data.payload.key, data.payload.value);
          break;
        }
        case Action.SET_FAVORITES: {
          const ids: unknown = data.payload.value;
          if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string" && /^[a-z0-9][a-z0-9-]*$/.test(id))) throw new Error("Invalid favorite animation IDs");
          this._favorites.set(ids.map((name: string) => ({ name, family: "animations" })));
          this.post("UpdateFavorites", this._favorites.items.map(({ name }) => name));
          break;
        }
        case Action.COPY_ANIMATION: {
          await this.copy(data.payload.id);
          break;
        }
        case Action.STATUS_ACTION: {
          if (data.payload.key === "editAnimations") await this._animations.edit();
          break;
        }
      }
    } catch (error) {
      logger.error(`Could not handle the "${data?.type}" message of the animations view`, error);
    }
  };

  private async setState(key: string, value: unknown) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_STATE, key) || typeof value !== typeof DEFAULT_STATE[key as keyof State]) throw new Error(`Invalid animation view state: ${key}`);
    if (key === "iconSize" && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 150 || !Number.isInteger(value))) throw new Error("Invalid animation icon size");
    const pausedOnHover = this.cssControls.pauseOnHover;
    await this._storage.setValue(`animationsView.${key}`, key === "controls" ? toControls(value) : value);
    this.syncContext();
    // The previews and the CSS are built here, so they are sent again with the new values.
    if (key === "controls" || this.cssControls.pauseOnHover !== pausedOnHover) this.post("UpdateAnimations", this.getCards());
  }
}
