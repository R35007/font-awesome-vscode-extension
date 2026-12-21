/* eslint-disable @typescript-eslint/naming-convention */
export const ICONS_VIEW = "font-awesome.icons-view";

export enum Commands {
    SAVE_ICON = "font-awesome.saveIcon",
    DOWNLOAD_ARCHIVE = "font-awesome.download",
    REFRESH_VIEW = "font-awesome.refreshView",
    RESET_VIEW = "font-awesome.resetView",
    SHOW_ICON_NAME = 'font-awesome.showIconName',
    HIDE_ICON_NAME = 'font-awesome.hideIconName',
    SHOW_CATEGORY_BADGE = 'font-awesome.showCategoryBadge',
    HIDE_CATEGORY_BADGE = 'font-awesome.hideCategoryBadge',
    SHOW_SORT_BY_FEATURE = 'font-awesome.showSortByFeature',
    HIDE_SORT_BY_FEATURE = 'font-awesome.hideSortByFeature',
    SHOW_SORT_BY_ALPHABETICAL = 'font-awesome.showSortByAlphabetical',
    HIDE_SORT_BY_ALPHABETICAL = 'font-awesome.hideSortByAlphabetical',
    SHOW_ONLY_FAVORITE_ICONS = 'font-awesome.showOnlyFavoriteIcons',
    SHOW_ALL_ICONS = 'font-awesome.showAllIcons',
    ADD_CUSTOM_ICONS_FOLDER = 'font-awesome.addCustomIconsFolder',
    TOGGLE_SNIPPET_SUGGESTION = 'font-awesome.toggleSnippetSuggestion',
    OPEN_SETTINGS = 'font-awesome.openSettings',
}

export interface PathDetails {
    family?: string;
    category?: string;
    iconName?: string;
    extension?: string;
    filePath: string;
    isFile: boolean;
}

export enum Action {
    COPY = "COPY",
    INSERT = "INSERT",
    SAVE = "SAVE",
    SET_VIEW_STATE = "SET_VIEW_STATE",
    SET_FAVORITES = "SET_FAVORITES",
}

export interface WebViewAPIMessagePayload {
    selectedIcon: any,
    copyType: string;
    key: string;
    value: any;
}

export interface WebViewAPIMessage {
    type: Action,
    payload: WebViewAPIMessagePayload;
}

export interface IconSnippet {
    name: string,
    label: string,
    family: string,
    svg: string,
    categories: string[],
    keywords: string[],
    class?: string,
    objectID?: string,
    unicode?: string,
    html?: string,
    react?: string,
    tsx?: string,
    jsx?: string,
    vue?: string,
    base64?: string
}
