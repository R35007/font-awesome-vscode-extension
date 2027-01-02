import * as vscode from 'vscode';

/** Settings can hold anything the user typed, so lists are filtered to the expected item type. */
const toStringArray = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string' && item.trim().length > 0);

const DEFAULT_PNG_SIZE = 200;
const MIN_PNG_SIZE = 200;
const MAX_PNG_SIZE = 1000;

export type DisplayControl = "showIconViewLayout" | "showIconInvertButton" | "showIconAnimationDropdown" | "showIconWholeWordButton" |
  "showAnimationViewLayout" | "showAnimationInvertButton" | "showAnimationPreviewButton" | "showAnimationWholeWordButton" |
  "showIconModeToggle" | "showIconSnippetDropdown" | "showIconSizeControls" |
  "showAnimationModeToggle" | "showAnimationSnippetDropdown" | "showAnimationSizeControls";

const usesLegacyVisibility = (key: DisplayControl) =>
  ["showIconViewLayout", "showIconInvertButton", "showAnimationViewLayout", "showAnimationInvertButton"].includes(key);

let pendingWrite: Promise<unknown> = Promise.resolve();

/**
 * Writes one at a time, as every write saves settings.json. VS Code refuses a write while that file has unsaved
 * changes, so a failure is explained here and reported as `false` instead of being thrown at the command.
 */
function writeSetting(key: string, value: unknown, target: vscode.ConfigurationTarget): Promise<boolean> {
  const result = pendingWrite.then(async () => {
    try {
      await Settings.iconsConfiguration.update(key, value, target);
      return true;
    } catch (error) {
      const open = "Open Settings File";
      const retry = "Retry";
      const reason = error instanceof Error ? error.message : String(error);
      // Not awaited, so that an unanswered message does not hold back the next write.
      vscode.window.showErrorMessage(`Could not change font-awesome.settings.${key}. ${reason}`, open, retry).then((action) => {
        if (action === retry) void writeSetting(key, value, target);
        else if (action === open) {
          void vscode.commands.executeCommand(target === vscode.ConfigurationTarget.Workspace
            ? "workbench.action.openWorkspaceSettingsFile" : "workbench.action.openSettingsJson");
        }
      });
      return false;
    }
  });
  pendingWrite = result;
  return result;
}

export class Settings {
  static get iconsConfiguration() {
    return vscode.workspace.getConfiguration('font-awesome.settings');
  }
  static getSettings(key: string) {
    return Settings.iconsConfiguration.get(key);
  }
  /** Writes the setting where the user has it: the workspace when it is set there, the user settings otherwise. */
  static setSettings(key: string, val: any) {
    const target = Settings.iconsConfiguration.inspect(key)?.workspaceValue !== undefined
      ? vscode.ConfigurationTarget.Workspace
      : vscode.ConfigurationTarget.Global;
    return writeSetting(key, val, target);
  }
  /** The size of a saved png; a missing, invalid or out of range value (the settings schema allows 200 to 1000) falls back to the default or the nearest limit. */
  static get pngDimensions() {
    const stored = Settings.getSettings('pngDimensions') as { width?: unknown; height?: unknown } | undefined;
    const toSize = (value: unknown) => {
      const size = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_PNG_SIZE;
      return Math.min(MAX_PNG_SIZE, Math.max(MIN_PNG_SIZE, size));
    };
    return { width: toSize(stored?.width), height: toSize(stored?.height) };
  }
  static get fillColor() {
    return Settings.getSettings('fillColor') as string;
  }
  static get pngIconColor() {
    return Settings.getSettings('pngIconColor') as string;
  }
  static get customIconsFolderPaths() {
    return toStringArray(Settings.getSettings('customIconsFolderPaths'));
  }
  static get writeCustomIconMeta() {
    return Settings.getSettings('writeCustomIconMeta') === true;
  }
  static get disabledIconFamilies() {
    return toStringArray(Settings.getSettings('disabledIconFamilies'));
  }
  static get showSnippetSuggestion() {
    return Settings.getSettings('showSnippetSuggestion') as boolean;
  }
  static get snippetSuggestionLanguages() {
    return toStringArray(Settings.getSettings('snippetSuggestionLanguages'));
  }
  static get showIconHover() {
    return Settings.getSettings('showIconHover') as boolean;
  }
  static get preferReducedMotion() {
    return Settings.getSettings('preferReducedMotion') === true;
  }
  static setPreferReducedMotion(value: boolean) {
    return Settings.setSettings('preferReducedMotion', value);
  }
  static get syncComparison() {
    return Settings.getSettings('syncComparison') === true;
  }
  static controlVisible(key: DisplayControl) {
    const config = Settings.iconsConfiguration;
    const current = config.inspect<boolean>(key);
    const legacy = config.inspect<boolean>('displayControlsInTitle');
    const usesLegacy = usesLegacyVisibility(key);
    return current?.workspaceValue ??
      (usesLegacy && legacy?.workspaceValue !== undefined ? !legacy.workspaceValue : undefined) ??
      current?.globalValue ??
      (usesLegacy && legacy?.globalValue !== undefined ? !legacy.globalValue : undefined) ??
      true;
  }
  static setControlVisible(key: DisplayControl, value: boolean) {
    if (Settings.controlVisible(key) === value) return Promise.resolve(true);
    const config = Settings.iconsConfiguration;
    const current = config.inspect<boolean>(key);
    const legacy = config.inspect<boolean>('displayControlsInTitle');
    const usesLegacy = usesLegacyVisibility(key);
    const target = current?.workspaceValue !== undefined || (usesLegacy && legacy?.workspaceValue !== undefined)
      ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    return writeSetting(key, value, target);
  }
  static displayControls(view: "icons" | "animations") {
    return view === "icons" ? {
      layout: Settings.controlVisible("showIconViewLayout"),
      invert: Settings.controlVisible("showIconInvertButton"),
      wholeWord: Settings.controlVisible("showIconWholeWordButton"),
      extra: Settings.controlVisible("showIconAnimationDropdown"),
      mode: Settings.controlVisible("showIconModeToggle"),
      snippet: Settings.controlVisible("showIconSnippetDropdown"),
      size: Settings.controlVisible("showIconSizeControls"),
    } : {
      layout: Settings.controlVisible("showAnimationViewLayout"),
      invert: Settings.controlVisible("showAnimationInvertButton"),
      wholeWord: Settings.controlVisible("showAnimationWholeWordButton"),
      extra: Settings.controlVisible("showAnimationPreviewButton"),
      mode: Settings.controlVisible("showAnimationModeToggle"),
      snippet: Settings.controlVisible("showAnimationSnippetDropdown"),
      size: Settings.controlVisible("showAnimationSizeControls"),
    };
  }
  static get randomizeShuffle(): "all" | "family" | "category" {
    const value = Settings.getSettings('randomizeShuffle');
    return value === 'family' || value === 'category' ? value : 'all';
  }
  static get enableMcpIconTools() {
    return Settings.getSettings('enableMcpIconTools') === true;
  }
  static get enableMcpAnimationTools() {
    return Settings.getSettings('enableMcpAnimationTools') === true;
  }
}
