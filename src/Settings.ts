import * as vscode from 'vscode';

/** Settings can hold anything the user typed, so lists are filtered to the expected item type. */
const toStringArray = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string' && item.trim().length > 0);

const DEFAULT_PNG_SIZE = 200;
const MIN_PNG_SIZE = 200;
const MAX_PNG_SIZE = 1000;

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
    return Settings.iconsConfiguration.update(key, val, target);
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
