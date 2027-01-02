'use strict';

import { Memento } from "vscode";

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
}