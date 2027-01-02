'use strict';

import { Memento } from "vscode";

export type DisplayControl = "showIconViewLayout" | "showIconInvertButton" | "showIconAnimationDropdown" | "showIconWholeWordButton" |
  "showAnimationViewLayout" | "showAnimationInvertButton" | "showAnimationPreviewButton" | "showAnimationWholeWordButton" |
  "showIconModeToggle" | "showIconSnippetDropdown" | "showIconSizeControls" |
  "showAnimationModeToggle" | "showAnimationSnippetDropdown" | "showAnimationSizeControls";

export type MenuPreference = "showSnippetSuggestion" | "showIconHover" | "preferReducedMotion" | "syncComparison" |
  "enableMcpIconTools" | "enableMcpAnimationTools";

const PREFERENCE_DEFAULTS: Record<MenuPreference, boolean> = {
  showSnippetSuggestion: true,
  showIconHover: true,
  preferReducedMotion: false,
  syncComparison: false,
  enableMcpIconTools: true,
  enableMcpAnimationTools: true,
};

/** View preferences that follow the user into every workspace. The other keys describe the current session and stay per workspace. */
const GLOBAL_KEYS = new Set([
  "showIconName", "showCategoryBadge", "sortByFeature", "sortByRandom", "copySnippetAs", "snippetMode",
  "viewType", "matchWholeWord", "iconSize", "isInverted", "iconAnimation",
  "favoriteAnimationsOnly",
  "animationsView.viewType", "animationsView.matchWholeWord", "animationsView.isInverted",
  "animationsView.useSelectedIcon", "animationsView.collapsed", "animationsView.controls",
  "animationsView.showName", "animationsView.showCategoryBadge",
  "animationsView.sortByFeature", "animationsView.sortByRandom", "animationsView.playAll", "animationsView.pauseOnHover",
  "animationsView.iconSize", "animationsView.snippetMode", "animationsView.snippetType",
  ...Object.keys(PREFERENCE_DEFAULTS),
  "showIconViewLayout", "showIconInvertButton", "showIconAnimationDropdown", "showIconWholeWordButton",
  "showAnimationViewLayout", "showAnimationInvertButton", "showAnimationPreviewButton", "showAnimationWholeWordButton",
  "showIconModeToggle", "showIconSnippetDropdown", "showIconSizeControls",
  "showAnimationModeToggle", "showAnimationSnippetDropdown", "showAnimationSizeControls",
]);

export default class LocalStorageService {
  constructor(private workspace: Memento, private global?: Memento) { }

  public getValue<T>(key: string, defaultValue: T): T {
    if (this.global && GLOBAL_KEYS.has(key)) {
      return this.global.get<T>(key, defaultValue);
    }
    return this.workspace.get<T>(key, defaultValue);
  }

  /** Resolves when the value is stored. */
  public setValue<T>(key: string, value: T): Thenable<void> {
    return (this.global && GLOBAL_KEYS.has(key) ? this.global : this.workspace).update(key, value);
  }

  public preference(key: MenuPreference): boolean {
    return this.getValue(key, PREFERENCE_DEFAULTS[key]);
  }

  public controlVisible(key: DisplayControl): boolean {
    return this.getValue(key, true);
  }

  public displayControls(view: "icons" | "animations") {
    return view === "icons" ? {
      layout: this.controlVisible("showIconViewLayout"),
      invert: this.controlVisible("showIconInvertButton"),
      wholeWord: this.controlVisible("showIconWholeWordButton"),
      extra: this.controlVisible("showIconAnimationDropdown"),
      mode: this.controlVisible("showIconModeToggle"),
      snippet: this.controlVisible("showIconSnippetDropdown"),
      size: this.controlVisible("showIconSizeControls"),
    } : {
      layout: this.controlVisible("showAnimationViewLayout"),
      invert: this.controlVisible("showAnimationInvertButton"),
      wholeWord: this.controlVisible("showAnimationWholeWordButton"),
      extra: this.controlVisible("showAnimationPreviewButton"),
      mode: this.controlVisible("showAnimationModeToggle"),
      snippet: this.controlVisible("showAnimationSnippetDropdown"),
      size: this.controlVisible("showAnimationSizeControls"),
    };
  }
}