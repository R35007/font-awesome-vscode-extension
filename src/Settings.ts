import * as vscode from 'vscode';

/** Settings can hold anything the user typed, so lists are filtered to the expected item type. */
const toStringArray = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string' && item.trim().length > 0);

const toObjectArray = (value: unknown): Record<string, any>[] =>
  (Array.isArray(value) ? value : []).filter((item): item is Record<string, any> => !!item && typeof item === 'object' && !Array.isArray(item));

export class Settings {
  static get iconsConfiguration() {
    return vscode.workspace.getConfiguration('font-awesome.settings');
  }
  static getSettings(key: string) {
    return Settings.iconsConfiguration.get(key);
  }
  static setSettings(key: string, val: any, isUser = true) {
    return Settings.iconsConfiguration.update(key, val, isUser);
  }
  static get pngDimensions() {
    return Settings.getSettings('pngDimensions') as { width: number, height: number };
  }
  static get fillColor() {
    return Settings.getSettings('fillColor') as string;
  }
  static get pngIconColor() {
    return Settings.getSettings('pngIconColor') as string;
  }
  static get customIconsArchivePaths() {
    return toStringArray(Settings.getSettings('customIconsArchivePaths'));
  }
  static get customIconsFolderPaths() {
    return toStringArray(Settings.getSettings('customIconsFolderPaths'));
  }
  static get writeCustomIconMeta() {
    return Settings.getSettings('writeCustomIconMeta') === true;
  }
  static get customIcons() {
    return toObjectArray(Settings.getSettings('customIcons'));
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
  static get showAnimations() {
    return Settings.getSettings('showAnimations') as boolean;
  }
  static get enableMcpServer() {
    return Settings.getSettings('enableMcpServer') !== false;
  }

  static get showIconName() {
    return Settings.getSettings('showIconName') as boolean;
  }
  static set showIconName(value: boolean) {
    Settings.setSettings('showIconName', value);
  }
  static get showCategoryBadge() {
    return Settings.getSettings('showCategoryBadge') as boolean;
  }
  static set showCategoryBadge(value: boolean) {
    Settings.setSettings('showCategoryBadge', value);
  }
  static get sortIconBy() {
    return Settings.getSettings('sortIconBy') as string;
  }
  static set sortIconBy(value: string) {
    Settings.setSettings('sortIconBy', value);
  }
}
