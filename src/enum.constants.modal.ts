/* eslint-disable @typescript-eslint/naming-convention */
export const ICONS_VIEW = "font-awesome.icons-view";
export const ANIMATIONS_VIEW = "font-awesome.animations-view";

export enum Commands {
    SAVE_ICON = "font-awesome.saveIcon",
    SELECT_FOR_COMPARE = "font-awesome.selectForCompare",
    REVEAL = "font-awesome.reveal",
    TOGGLE_SYNC_COMPARISON = "font-awesome.toggleSyncComparison",
    DISABLE_SYNC_COMPARISON = "font-awesome.disableSyncComparison",
    ENABLE_MCP_ICON_TOOLS = "font-awesome.enableMcpIconTools",
    DISABLE_MCP_ICON_TOOLS = "font-awesome.disableMcpIconTools",
    ENABLE_MCP_ANIMATION_TOOLS = "font-awesome.enableMcpAnimationTools",
    DISABLE_MCP_ANIMATION_TOOLS = "font-awesome.disableMcpAnimationTools",
    EDIT_ICON_META = "font-awesome.editIconMeta",
    REFRESH_VIEW = "font-awesome.refreshView",
    SHOW_ICON_NAME = 'font-awesome.showIconName',
    HIDE_ICON_NAME = 'font-awesome.hideIconName',
    SHOW_CATEGORY_BADGE = 'font-awesome.showCategoryBadge',
    HIDE_CATEGORY_BADGE = 'font-awesome.hideCategoryBadge',
    SHOW_SORT_BY_FEATURE = 'font-awesome.showSortByFeature',
    HIDE_SORT_BY_FEATURE = 'font-awesome.hideSortByFeature',
    SHOW_SORT_BY_ALPHABETICAL = 'font-awesome.showSortByAlphabetical',
    HIDE_SORT_BY_ALPHABETICAL = 'font-awesome.hideSortByAlphabetical',
    SHOW_SORT_BY_RANDOM = 'font-awesome.showSortByRandom',
    HIDE_SORT_BY_RANDOM = 'font-awesome.hideSortByRandom',
    SHUFFLE_ICONS = 'font-awesome.shuffleIcons',
    SHOW_ONLY_FAVORITE_ICONS = 'font-awesome.showOnlyFavoriteIcons',
    SHOW_ALL_ICONS = 'font-awesome.showAllIcons',
    ADD_CUSTOM_ICONS_FOLDER = 'font-awesome.addCustomIconsFolder',
    MANAGE_ICON_FAMILIES = 'font-awesome.manageIconFamilies',
    SHOW_SNIPPET_SUGGESTION = 'font-awesome.showSnippetSuggestion',
    HIDE_SNIPPET_SUGGESTION = 'font-awesome.hideSnippetSuggestion',
    SHOW_ICON_HOVER = 'font-awesome.showIconHover',
    HIDE_ICON_HOVER = 'font-awesome.hideIconHover',
    ENABLE_ICON_REDUCED_MOTION = 'font-awesome.enableIconReducedMotion',
    DISABLE_ICON_REDUCED_MOTION = 'font-awesome.disableIconReducedMotion',
    ENABLE_ICON_PAUSE_ON_HOVER = 'font-awesome.enableIconPauseOnHover',
    DISABLE_ICON_PAUSE_ON_HOVER = 'font-awesome.disableIconPauseOnHover',
    SHOW_FAVORITE_ANIMATIONS_ONLY = 'font-awesome.showFavoriteAnimationsOnly',
    SHOW_ALL_DROPDOWN_ANIMATIONS = 'font-awesome.showAllDropdownAnimations',
    ENABLE_ANIMATION_REDUCED_MOTION = 'font-awesome.enableAnimationReducedMotion',
    DISABLE_ANIMATION_REDUCED_MOTION = 'font-awesome.disableAnimationReducedMotion',
    SHOW_ANIMATION_HOVER = 'font-awesome.showAnimationHover',
    HIDE_ANIMATION_HOVER = 'font-awesome.hideAnimationHover',
    EDIT_ANIMATIONS = 'font-awesome.editAnimations',
    RESET_ANIMATIONS = 'font-awesome.resetAnimations',
    COPY_ANIMATION = 'font-awesome.copyAnimation',
    EDIT_ANIMATION = 'font-awesome.editAnimation',
    CLEAR_ANIMATION_FILTERS = 'font-awesome.clearAnimationFilters',
    SHOW_ANIMATION_NAME = 'font-awesome.showAnimationName',
    HIDE_ANIMATION_NAME = 'font-awesome.hideAnimationName',
    SHOW_ANIMATION_CATEGORY_BADGE = 'font-awesome.showAnimationCategoryBadge',
    HIDE_ANIMATION_CATEGORY_BADGE = 'font-awesome.hideAnimationCategoryBadge',
    REFRESH_ANIMATIONS_VIEW = 'font-awesome.refreshAnimationsView',
    TOGGLE_ANIMATION_FAVORITES = 'font-awesome.toggleAnimationFavorites',
    HIDE_ANIMATION_FAVORITES = 'font-awesome.hideAnimationFavorites',
    TOGGLE_ANIMATION_RECENTS = 'font-awesome.toggleAnimationRecents',
    HIDE_ANIMATION_RECENTS = 'font-awesome.hideAnimationRecents',
    CLEAR_ANIMATION_FAVORITES = 'font-awesome.clearAnimationFavorites',
    CLEAR_ANIMATION_RECENTS = 'font-awesome.clearAnimationRecents',
    SORT_ANIMATIONS_BY_FEATURE = 'font-awesome.sortAnimationsByFeature',
    SORT_ANIMATIONS_BY_FEATURE_CHECKED = 'font-awesome.sortAnimationsByFeatureChecked',
    SORT_ANIMATIONS_ALPHABETICALLY = 'font-awesome.sortAnimationsAlphabetically',
    SORT_ANIMATIONS_ALPHABETICALLY_CHECKED = 'font-awesome.sortAnimationsAlphabeticallyChecked',
    SORT_ANIMATIONS_RANDOMLY = 'font-awesome.sortAnimationsRandomly',
    SORT_ANIMATIONS_RANDOMLY_CHECKED = 'font-awesome.sortAnimationsRandomlyChecked',
    SHUFFLE_ANIMATIONS = 'font-awesome.shuffleAnimations',
    TOGGLE_PLAY_ALL_ANIMATIONS = 'font-awesome.togglePlayAllAnimations',
    TOGGLE_PAUSE_ANIMATIONS_ON_HOVER = 'font-awesome.togglePauseAnimationsOnHover',
    DISABLE_PLAY_ALL_ANIMATIONS = 'font-awesome.disablePlayAllAnimations',
    DISABLE_PAUSE_ANIMATIONS_ON_HOVER = 'font-awesome.disablePauseAnimationsOnHover',
    OPEN_SETTINGS = 'font-awesome.openSettings',
    SHOW_LOG = 'font-awesome.showLog',
    OPEN_WALKTHROUGH = 'font-awesome.openWalkthrough',
    SHOW_RECENT_ICONS = 'font-awesome.showRecentIcons',
    HIDE_RECENT_ICONS = 'font-awesome.hideRecentIcons',
    CLEAR_RECENT_ICONS = 'font-awesome.clearRecentIcons',
    CLEAR_FAVORITES = 'font-awesome.clearFavorites',
    CLEAR_FILTERS = 'font-awesome.clearFilters',
    DOWNLOAD_ZIP = 'font-awesome.downloadZip',
}

export interface PathDetails {
    family: string;
    /** The folders between the custom icons folder and the file, outermost first. */
    categories: string[];
    iconName: string;
    extension: string;
    filePath: string;
}

export enum Action {
    COPY = "COPY",
    COPY_ANIMATION = "COPY_ANIMATION",
    EDIT = "EDIT",
    INSERT = "INSERT",
    SAVE = "SAVE",
    SET_VIEW_STATE = "SET_VIEW_STATE",
    SET_FAVORITES = "SET_FAVORITES",
    REMOVE_RECENT = "REMOVE_RECENT",
    WEBVIEW_READY = "WEBVIEW_READY",
    FILTERED_ICONS = "FILTERED_ICONS",
    GET_ICON_SVGS = "GET_ICON_SVGS",
    SET_COMPARISON = "SET_COMPARISON",
    SYNC_COMPARISON = "SYNC_COMPARISON",
    COMPARISON_ERROR = "COMPARISON_ERROR",
    REVEAL_ERROR = "REVEAL_ERROR",
    STATUS_ACTION = "STATUS_ACTION",
}

export interface WebViewAPIMessagePayload {
    selectedIcon: any,
    copyType: string;
    key: string;
    value: any;
    /** The id of an animation. */
    id: string;
}

export interface WebViewAPIMessage {
    type: Action,
    payload: WebViewAPIMessagePayload;
}

export interface IconSnippet {
    name: string,
    family: string,
    /** Built-in icons keep their svg in `icons/<family>/<name>.svg` and only carry it once it was read; custom icons always carry it. */
    svg?: string,
    /** Where the svg file is inside the family folder, when it is not `<name>.svg` (for example in a category folder). */
    svgPath?: string,
    categories: string[],
    keywords: string[],
    class?: string,
    objectID?: string,
    unicode?: string,
    ranking?: string,
    /** Generated from the name when missing. */
    label?: string,
    /** The snippets below are generated from the svg when missing; a given value is used as it is. */
    html?: string,
    react?: string,
    tsx?: string,
    jsx?: string,
    vue?: string,
    base64?: string
}
