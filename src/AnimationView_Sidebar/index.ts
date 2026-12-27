/**
 * The Animations view: every animation as a card, to try out and to copy. Its controls change the previews and the CSS
 * copied from this view only.
 */
import * as vscode from "vscode";
import type { IconsView } from "../IconView_Sidebar";
import LocalStorageService from "../LocalStorageService";
import { Settings } from "../Settings";
import { Animation, AnimationControls, AnimationStore, PREVIEW_MODES, PreviewMode, applyControls, controlledCss, copyAnimationCss, toControls, toCss, toPreviewCss } from "../animations";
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
  preview: "hover" as PreviewMode,
  controls: {} as AnimationControls,
};

type State = typeof DEFAULT_STATE;

/** A card animates while it is selected or hovered, or all of them do when the preview is set to all cards. */
const cardTarget = (id: string) => `:is(${[
  `html .animation-card[data-animation="${id}"].selected .icon > svg`,
  `html:not(.reduce-motion) .animation-card[data-animation="${id}"]:hover .icon > svg`,
  `html.animate-all:not(.reduce-motion) .animation-card[data-animation="${id}"] .icon > svg`,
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
    private readonly _icons: IconsView
  ) {
    this._subscriptions = [
      _animations.onDidChange(() => this.post("UpdateAnimations", this.getCards())),
      _icons.onDidChangeViewState((key) => key === "iconSize" ? this.post("UpdateIconSize", _icons.viewState.iconSize) : this.syncSelectedIcon()),
    ];
    this.syncContext();
  }

  public resolveWebviewView(webviewView: vscode.WebviewView) {
    this._view = webviewView;
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [this._extensionUri] };
    webviewView.webview.html = getAnimationsView(webviewView.webview, this._extensionUri);
    webviewView.webview.onDidReceiveMessage(this.onDidReceiveMessage);
    webviewView.onDidDispose(() => { this._view = undefined; });
  }

  public copy(id: string | undefined) {
    return copyAnimationCss(id ? this._animations.get(id) : undefined, this.cssControls);
  }

  /** The controls of the view, with what the playback mode adds to the copied CSS. */
  private get cssControls(): AnimationControls {
    const { controls, preview } = this.state;
    return { ...controls, pauseOnHover: preview === "pauseOnHover" };
  }

  /** Resets the search text, the category and the controls. */
  public async clearFilters() {
    await Promise.all(["searchText", "category", "controls"].map((key) => this._storage.setValue(`animationsView.${key}`, DEFAULT_STATE[key as keyof State])));
    this.syncContext();
    this.post("ClearFilters", this.getCards());
  }

  public async setOption(key: "showName" | "showCategoryBadge", value: boolean) {
    await this._storage.setValue(`animationsView.${key}`, value);
    this.syncContext();
    this.post(key === "showName" ? "ToggleName" : "ToggleCategoryBadge", value);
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
    return { ...state, controls: toControls(state.controls), preview: PREVIEW_MODES.includes(state.preview) ? state.preview : DEFAULT_STATE.preview };
  }

  /** Drives the buttons and checkmarks of the view title. */
  private syncContext() {
    const { searchText, category, controls, showName, showCategoryBadge } = this.state;
    vscode.commands.executeCommand("setContext", "hasActiveAnimationFilters", !!searchText.trim() || category !== "all" || Object.keys(controls).length > 0);
    vscode.commands.executeCommand("setContext", "showAnimationName", showName);
    vscode.commands.executeCommand("setContext", "showAnimationCategoryBadge", showCategoryBadge);
  }

  private getCards() {
    const { controls } = this.state;
    const fallbackIcon = readIconSvgSync({ family: "phosphor", name: "pulse-bold" });
    return this._animations.items.map((animation: Animation) => {
      const { id, label, icon, className, faClass, categories } = animation;
      const preview = applyControls(animation.css, previewControls(animation, controls));
      return {
        id,
        label,
        categories: categories ?? [],
        className: className || `animate-${id}`,
        faClass,
        icon: icon || fallbackIcon,
        css: toCss(controlledCss(animation, this.cssControls)),
        previewCss: toPreviewCss({ ...animation, css: preview }, { target: cardTarget(id), keyframePrefix: `preview-${id}_`, reserveSpace: false }),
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
            iconSize: this._icons.viewState.iconSize,
          });
          await this.syncSelectedIcon();
          break;
        }
        case Action.SET_VIEW_STATE: {
          await this.setState(data.payload.key, data.payload.value);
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
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_STATE, key) || typeof value !== typeof DEFAULT_STATE[key as keyof State]) return;
    const pausedOnHover = this.cssControls.pauseOnHover;
    await this._storage.setValue(`animationsView.${key}`, key === "controls" ? toControls(value) : value);
    if (key === "searchText" || key === "category" || key === "controls") this.syncContext();
    // The previews and the CSS are built here, so they are sent again with the new values.
    if (key === "controls" || this.cssControls.pauseOnHover !== pausedOnHover) this.post("UpdateAnimations", this.getCards());
  }
}
