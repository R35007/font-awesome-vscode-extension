import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { IconsView } from './IconView_Sidebar';
import { AnimationsView } from './AnimationView_Sidebar';
import { ANIMATIONS_FILE, AnimationStore } from './animations';
import IconCollectionStore, { SYNCED_FAVORITES_KEY, SYNCED_ANIMATION_FAVORITES_KEY } from './IconCollectionStore';
import LocalStorageService from './LocalStorageService';
import { DisplayControl, Settings } from './Settings';
import { Commands, IconSnippet } from './enum.constants.modal';
import { getIconFamilies, isFamilyDisabled, setCustomMetaRoot, getCustomMetaRoot, getCustomMetaFolder } from './utilities';
import { getSnippet, hasSnippet, toLabel } from './iconSnippets';
import { readIconSvgs, ICONS_FOLDER, META_FILE, parseMetaFile, setErrorReporter } from './iconFiles';
import { registerIconsMcpServer } from './mcp/IconsMcpServer';
import { logger } from './logger';
import { notifyToggle } from './viewStatus';

// Lets deactivate() save collection changes that are still waiting for their delay.
let pendingFlush: (() => Promise<void>) | undefined;

export async function activate(context: vscode.ExtensionContext) {
    setErrorReporter((message) => logger.error(message));
    setCustomMetaRoot(path.join(context.globalStorageUri.fsPath, 'custom-meta'));
    context.subscriptions.push({ dispose: () => logger.dispose() });
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_LOG, () => logger.show()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.OPEN_WALKTHROUGH, () =>
        vscode.commands.executeCommand('workbench.action.openWalkthrough', `${context.extension.id}#font-awesome.gettingStarted`, false)
    ));

    const storage = new LocalStorageService(context.workspaceState, context.globalState);
    // Only the favorites are synced between machines; view preferences and recent icons stay on this machine.
    context.globalState.setKeysForSync([SYNCED_FAVORITES_KEY, SYNCED_ANIMATION_FAVORITES_KEY]);
    const favorites = new IconCollectionStore(context.globalStorageUri, "favorites", Infinity, context.globalState);
    const recent = new IconCollectionStore(context.globalStorageUri, "recentIcons", 20);
    // The collections start empty when they cannot be read, so the commands and the view are still registered.
    await Promise.all([favorites.init(), recent.init()]).catch((error) => logger.error("Could not read the favorite and recent icons", error));
    context.subscriptions.push(favorites, recent);
    const animations = new AnimationStore(path.join(context.extensionPath, 'media', ANIMATIONS_FILE), context.globalStorageUri);
    animations.watch();
    context.subscriptions.push(animations);
    context.subscriptions.push(vscode.commands.registerCommand(Commands.EDIT_ANIMATIONS, () => animations.edit()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.RESET_ANIMATIONS, () => animations.reset()));
    const iconsView = new IconsView(context.extensionUri, storage, favorites, recent, animations);
    const animationDirectory = vscode.Uri.joinPath(context.globalStorageUri, "animations");
    const animationFavorites = new IconCollectionStore(animationDirectory, "favorites", Infinity, context.globalState, "animations");
    const animationRecents = new IconCollectionStore(animationDirectory, "recentIcons", 20, undefined, "animations");
    await Promise.all([animationFavorites.init(), animationRecents.init()]);
    iconsView.updateAnimationFavorites(animationFavorites.items.map(({ name }) => name));
    context.subscriptions.push(animationFavorites, animationRecents);
    const animationsView = new AnimationsView(context.extensionUri, storage, animations, iconsView, animationFavorites, animationRecents);
    pendingFlush = async () => { await Promise.all([iconsView.flushCollections(), animationsView.flushCollections()]); };
    // The context menu passes the data of the card that was clicked.
    type AnimationContext = { animationId?: string; webviewSection?: string } | undefined;
    context.subscriptions.push(
        animationsView,
        vscode.window.registerWebviewViewProvider(AnimationsView.viewType, animationsView, { webviewOptions: { retainContextWhenHidden: true } }),
        vscode.commands.registerCommand(Commands.COPY_ANIMATION, (card: AnimationContext) => animationsView.copy(card?.animationId)),
        ...(["className", "keyframeName", "keyframe"] as const).map((type) =>
            vscode.commands.registerCommand(`font-awesome.copyAnimationSnippet.${type}`, (card: AnimationContext) => animationsView.copy(card?.animationId, type))),
        vscode.commands.registerCommand(Commands.EDIT_ANIMATION, (card: AnimationContext) => animations.edit(card?.animationId)),
        vscode.commands.registerCommand(Commands.SELECT_FOR_COMPARE, (card: AnimationContext) =>
            card?.webviewSection === "animation" ? animationsView.compare(card.animationId) : iconsView.compareContextIcon()),
        vscode.commands.registerCommand(Commands.REVEAL, (card: AnimationContext) =>
            card?.webviewSection === "animation" ? animationsView.reveal(card.animationId) : iconsView.revealContextIcon()),
        vscode.commands.registerCommand(Commands.CLEAR_ANIMATION_FILTERS, () => animationsView.clearFilters()),
        vscode.commands.registerCommand(Commands.SHOW_ANIMATION_NAME, () => animationsView.setOption("showName", true)),
        vscode.commands.registerCommand(Commands.HIDE_ANIMATION_NAME, () => animationsView.setOption("showName", false)),
        vscode.commands.registerCommand(Commands.SHOW_ANIMATION_CATEGORY_BADGE, () => animationsView.setOption("showCategoryBadge", true)),
        vscode.commands.registerCommand(Commands.HIDE_ANIMATION_CATEGORY_BADGE, () => animationsView.setOption("showCategoryBadge", false)),
        vscode.commands.registerCommand(Commands.REFRESH_ANIMATIONS_VIEW, () => animationsView.refreshView()),
        vscode.commands.registerCommand(Commands.TOGGLE_ANIMATION_FAVORITES, () => animationsView.toggleCollection("showOnlyFavorites")),
        vscode.commands.registerCommand(Commands.HIDE_ANIMATION_FAVORITES, () => animationsView.toggleCollection("showOnlyFavorites")),
        vscode.commands.registerCommand(Commands.TOGGLE_ANIMATION_RECENTS, () => animationsView.toggleCollection("showOnlyRecents")),
        vscode.commands.registerCommand(Commands.HIDE_ANIMATION_RECENTS, () => animationsView.toggleCollection("showOnlyRecents")),
        vscode.commands.registerCommand(Commands.CLEAR_ANIMATION_FAVORITES, () => animationsView.clearCollection(true)),
        vscode.commands.registerCommand(Commands.CLEAR_ANIMATION_RECENTS, () => animationsView.clearCollection(false)),
        vscode.commands.registerCommand(Commands.SORT_ANIMATIONS_BY_FEATURE, () => animationsView.setOption("sortByFeature", true)),
        vscode.commands.registerCommand(Commands.SORT_ANIMATIONS_BY_FEATURE_CHECKED, () => animationsView.setOption("sortByFeature", true)),
        vscode.commands.registerCommand(Commands.SORT_ANIMATIONS_ALPHABETICALLY, () => animationsView.setOption("sortByFeature", false)),
        vscode.commands.registerCommand(Commands.SORT_ANIMATIONS_ALPHABETICALLY_CHECKED, () => animationsView.setOption("sortByFeature", false)),
        vscode.commands.registerCommand(Commands.SORT_ANIMATIONS_RANDOMLY, () => animationsView.setOption("sortByRandom", true)),
        vscode.commands.registerCommand(Commands.SORT_ANIMATIONS_RANDOMLY_CHECKED, () => animationsView.setOption("sortByRandom", true)),
        vscode.commands.registerCommand(Commands.SHUFFLE_ANIMATIONS, () => animationsView.shuffle()),
        vscode.commands.registerCommand(Commands.TOGGLE_PLAY_ALL_ANIMATIONS, () => animationsView.togglePlayback("playAll")),
        vscode.commands.registerCommand(Commands.TOGGLE_PAUSE_ANIMATIONS_ON_HOVER, () => animationsView.togglePlayback("pauseOnHover")),
        vscode.commands.registerCommand(Commands.DISABLE_PLAY_ALL_ANIMATIONS, () => animationsView.setOption("playAll", false)),
        vscode.commands.registerCommand(Commands.DISABLE_PAUSE_ANIMATIONS_ON_HOVER, () => animationsView.setOption("pauseOnHover", false)),
        vscode.commands.registerCommand(Commands.ENABLE_ANIMATION_REDUCED_MOTION, () => animationsView.setOption("showTransitions", false)),
        vscode.commands.registerCommand(Commands.DISABLE_ANIMATION_REDUCED_MOTION, () => animationsView.setOption("showTransitions", true)),
        vscode.commands.registerCommand(Commands.SHOW_ANIMATION_HOVER, () => animationsView.setOption("showHover", true)),
        vscode.commands.registerCommand(Commands.HIDE_ANIMATION_HOVER, () => animationsView.setOption("showHover", false)),
    );

    const setContext = async (key: string, value: any) => {
        await storage.setValue(key, value);
        await vscode.commands.executeCommand('setContext', key, value);
    };

    // The setting is the source of truth, so the checkmark also follows edits made in the Settings editor.
    const syncSnippetSuggestionContext = () => vscode.commands.executeCommand('setContext', 'showSnippetSuggestion', Settings.showSnippetSuggestion !== false);
    const syncMcpToolContexts = () => {
        vscode.commands.executeCommand('setContext', 'mcpIconToolsEnabled', Settings.enableMcpIconTools);
        vscode.commands.executeCommand('setContext', 'mcpAnimationToolsEnabled', Settings.enableMcpAnimationTools);
    };
    const syncIconHover = () => {
        const value = Settings.showIconHover !== false;
        vscode.commands.executeCommand('setContext', 'showIconHover', value);
        iconsView.menuAction("ToggleIconHover", value);
    };
    const syncReducedMotion = () => {
        const value = Settings.preferReducedMotion;
        vscode.commands.executeCommand('setContext', 'preferReducedMotion', value);
        iconsView.menuAction("ToggleAnimations", !value);
    };
    const syncComparison = () => {
        const value = Settings.syncComparison;
        vscode.commands.executeCommand('setContext', 'syncComparison', value);
        iconsView.menuAction("ToggleSyncComparison", value);
        animationsView.setSyncComparison(value);
    };
    const displayOptions: { key: DisplayControl; label: string }[] = [
        { key: "showIconViewLayout", label: "Icon view layout" },
        { key: "showIconInvertButton", label: "Icon invert button" },
        { key: "showIconAnimationDropdown", label: "Icon animation dropdown" },
        { key: "showIconWholeWordButton", label: "Icon match whole word button" },
        { key: "showAnimationViewLayout", label: "Animation view layout" },
        { key: "showAnimationInvertButton", label: "Animation invert button" },
        { key: "showAnimationPreviewButton", label: "Animation selected icon preview button" },
        { key: "showAnimationWholeWordButton", label: "Animation match whole word button" },
        { key: "showIconModeToggle", label: "Icon copy/insert toggle" },
        { key: "showIconSnippetDropdown", label: "Icon snippet dropdown" },
        { key: "showIconSizeControls", label: "Icon size controls" },
        { key: "showAnimationModeToggle", label: "Animation copy/insert toggle" },
        { key: "showAnimationSnippetDropdown", label: "Animation snippet dropdown" },
        { key: "showAnimationSizeControls", label: "Animation size controls" },
    ];
    const allControls = [
        { context: "showAllIconControls", view: "icons", prefix: "showIcon", label: "All icon view controls" },
        { context: "showAllAnimationControls", view: "animations", prefix: "showAnimation", label: "All animation view controls" },
    ] as const;
    const syncDisplayControls = () => {
        for (const { key } of displayOptions) vscode.commands.executeCommand('setContext', key, Settings.controlVisible(key));
        for (const { context, view } of allControls) vscode.commands.executeCommand('setContext', context, Object.values(Settings.displayControls(view)).every(Boolean));
        iconsView.menuAction("SetDisplayControls", Settings.displayControls("icons"));
        animationsView.setDisplayControls(Settings.displayControls("animations"));
    };
    syncSnippetSuggestionContext();
    syncMcpToolContexts();
    syncIconHover();
    syncReducedMotion();
    syncComparison();
    syncDisplayControls();
    await setContext('iconPauseOnHover', storage.getValue('iconPauseOnHover', false));
    await setContext('favoriteAnimationsOnly', storage.getValue('favoriteAnimationsOnly', false));
    const setIconPauseOnHover = async (value: boolean) => {
        await setContext('iconPauseOnHover', value);
        iconsView.menuAction("TogglePauseOnHover", value);
        notifyToggle("Pause icons on hover", value);
    };
    const setSettingToggle = async (key: string, value: boolean, label: string) => {
        if (await Settings.setSettings(key, value)) notifyToggle(label, value);
    };
    const setFavoriteAnimationsOnly = async (value: boolean) => {
        await iconsView.setFavoriteAnimationsOnly(value);
        notifyToggle("Favorite animations in icon dropdown", value);
    };
    context.subscriptions.push(
        ...displayOptions.flatMap(({ key, label }) => [true, false].map((visible) =>
            vscode.commands.registerCommand(`font-awesome.${key}.${visible ? "hide" : "show"}`, async () => {
                if (await Settings.setControlVisible(key, !visible)) notifyToggle(label, !visible);
            }))),
        ...allControls.flatMap(({ context: command, prefix, label }) => [true, false].map((visible) =>
            vscode.commands.registerCommand(`font-awesome.${command}.${visible ? "hide" : "show"}`, async () => {
                for (const { key } of displayOptions.filter(({ key }) => key.startsWith(prefix))) {
                    // The first failure has been reported; the other writes would fail the same way.
                    if (!await Settings.setControlVisible(key, !visible)) return;
                }
                notifyToggle(label, !visible);
            }))),
        vscode.commands.registerCommand("font-awesome.iconView.insertMode", () => iconsView.toggleInsertMode()),
        vscode.commands.registerCommand("font-awesome.iconView.insertModeChecked", () => iconsView.toggleInsertMode()),
        vscode.commands.registerCommand("font-awesome.animationView.insertMode", () => animationsView.toggleInsertMode()),
        vscode.commands.registerCommand("font-awesome.animationView.insertModeChecked", () => animationsView.toggleInsertMode()),
        vscode.commands.registerCommand("font-awesome.iconView.chooseIconSize", () => iconsView.chooseIconSize()),
        vscode.commands.registerCommand("font-awesome.animationView.chooseIconSize", () => animationsView.chooseIconSize()),
        ...["name", "svg", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"].flatMap((type) => [
            vscode.commands.registerCommand(`font-awesome.iconView.snippet.${type}`, () => iconsView.setDisplayOption("copySnippetAs", type)),
            vscode.commands.registerCommand(`font-awesome.iconView.snippet.${type}Checked`, () => iconsView.setDisplayOption("copySnippetAs", type)),
        ]),
        ...["animation", "className", "keyframeName", "keyframe"].flatMap((type) => [
            vscode.commands.registerCommand(`font-awesome.animationView.snippet.${type}`, () => animationsView.setDisplayOption("snippetType", type)),
            vscode.commands.registerCommand(`font-awesome.animationView.snippet.${type}Checked`, () => animationsView.setDisplayOption("snippetType", type)),
        ]),
        ...(["roomy", "compact", "cheatsheet", "staggered"] as const).flatMap((view) => [
            vscode.commands.registerCommand(`font-awesome.iconView.${view}`, () => iconsView.setDisplayOption("viewType", view)),
            vscode.commands.registerCommand(`font-awesome.iconView.${view}Checked`, () => iconsView.setDisplayOption("viewType", view)),
            vscode.commands.registerCommand(`font-awesome.animationView.${view}`, () => animationsView.setDisplayOption("viewType", view)),
            vscode.commands.registerCommand(`font-awesome.animationView.${view}Checked`, () => animationsView.setDisplayOption("viewType", view)),
        ]),
        vscode.commands.registerCommand("font-awesome.iconView.invert", () => iconsView.setDisplayOption("isInverted", !iconsView.viewState.isInverted)),
        vscode.commands.registerCommand("font-awesome.iconView.invertChecked", () => iconsView.setDisplayOption("isInverted", !iconsView.viewState.isInverted)),
        vscode.commands.registerCommand("font-awesome.animationView.invert", () => animationsView.toggleInverted()),
        vscode.commands.registerCommand("font-awesome.animationView.invertChecked", () => animationsView.toggleInverted()),
        vscode.commands.registerCommand("font-awesome.iconView.wholeWord", () => iconsView.toggleWholeWord()),
        vscode.commands.registerCommand("font-awesome.iconView.wholeWordChecked", () => iconsView.toggleWholeWord()),
        vscode.commands.registerCommand("font-awesome.animationView.wholeWord", () => animationsView.toggleWholeWord()),
        vscode.commands.registerCommand("font-awesome.animationView.wholeWordChecked", () => animationsView.toggleWholeWord()),
        vscode.commands.registerCommand("font-awesome.animationView.preview", () => animationsView.toggleSelectedIcon()),
        vscode.commands.registerCommand("font-awesome.animationView.previewChecked", () => animationsView.toggleSelectedIcon()),
        vscode.commands.registerCommand("font-awesome.iconView.chooseAnimation", () => iconsView.chooseAnimation()),
        vscode.commands.registerCommand(Commands.ENABLE_ICON_PAUSE_ON_HOVER, () => setIconPauseOnHover(true)),
        vscode.commands.registerCommand(Commands.DISABLE_ICON_PAUSE_ON_HOVER, () => setIconPauseOnHover(false)),
        vscode.commands.registerCommand(Commands.SHOW_FAVORITE_ANIMATIONS_ONLY, () => setFavoriteAnimationsOnly(true)),
        vscode.commands.registerCommand(Commands.SHOW_ALL_DROPDOWN_ANIMATIONS, () => setFavoriteAnimationsOnly(false)),
        vscode.commands.registerCommand(Commands.TOGGLE_SYNC_COMPARISON, () => setSettingToggle('syncComparison', !Settings.syncComparison, "Sync comparison")),
        vscode.commands.registerCommand(Commands.DISABLE_SYNC_COMPARISON, () => setSettingToggle('syncComparison', false, "Sync comparison")),
        vscode.commands.registerCommand(Commands.ENABLE_MCP_ICON_TOOLS, () => setSettingToggle('enableMcpIconTools', true, "MCP icon tools")),
        vscode.commands.registerCommand(Commands.DISABLE_MCP_ICON_TOOLS, () => setSettingToggle('enableMcpIconTools', false, "MCP icon tools")),
        vscode.commands.registerCommand(Commands.ENABLE_MCP_ANIMATION_TOOLS, () => setSettingToggle('enableMcpAnimationTools', true, "MCP animation tools")),
        vscode.commands.registerCommand(Commands.DISABLE_MCP_ANIMATION_TOOLS, () => setSettingToggle('enableMcpAnimationTools', false, "MCP animation tools")),
    );
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('font-awesome.settings.showSnippetSuggestion')) syncSnippetSuggestionContext();
        if (event.affectsConfiguration('font-awesome.settings.showIconHover')) syncIconHover();
        if (event.affectsConfiguration('font-awesome.settings.preferReducedMotion')) syncReducedMotion();
        if (event.affectsConfiguration('font-awesome.settings.syncComparison')) syncComparison();
        if (event.affectsConfiguration('font-awesome.settings.displayControlsInTitle') || displayOptions.some(({ key }) => event.affectsConfiguration(`font-awesome.settings.${key}`))) syncDisplayControls();
        if (event.affectsConfiguration('font-awesome.settings.enableMcpIconTools') || event.affectsConfiguration('font-awesome.settings.enableMcpAnimationTools')) syncMcpToolContexts();
        if (event.affectsConfiguration('font-awesome.settings.disabledIconFamilies')) iconsView.applyIconFamilies();
        if (event.affectsConfiguration('font-awesome.settings.randomizeShuffle')) {
            iconsView.syncSort();
            animationsView.syncSort();
        }
    }));

    await setContext('showOnlyFavoriteIcons', false); // The favorites filter always starts off, because the view starts with every icon
    await setContext('showOnlyRecentIcons', false);
    await setContext('showIconName', storage.getValue('showIconName', true)); // Show Icon name by default, keeping the saved choice
    await setContext('showCategoryBadge', storage.getValue('showCategoryBadge', false)); // Hide Category badges by default, keeping the saved choice
    await setContext('sortByFeature', storage.getValue('sortByFeature', true)); // Sort by Features by default, keeping the saved choice
    await setContext('sortByRandom', storage.getValue('sortByRandom', false));

    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ONLY_FAVORITE_ICONS, async () => {
        await setContext('showOnlyRecentIcons', false);
        await setContext('showOnlyFavoriteIcons', true);
        iconsView.showFavoritesFilter(true);
        notifyToggle("Favorite icons filter", true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_RECENT_ICONS, async () => {
        await setContext('showOnlyFavoriteIcons', false);
        await setContext('showOnlyRecentIcons', true);
        iconsView.showRecentFilter(true);
        notifyToggle("Recent icons filter", true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_RECENT_ICONS, async () => {
        await setContext('showOnlyRecentIcons', false);
        iconsView.showRecentFilter(false);
        notifyToggle("Recent icons filter", false);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ALL_ICONS, async () => {
        await setContext('showOnlyFavoriteIcons', false);
        iconsView.showFavoritesFilter(false);
        notifyToggle("Favorite icons filter", false);
    }));

    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ICON_NAME, async () => {
        await setContext('showIconName', true);
        iconsView.menuAction("ToggleIconName", true);
        notifyToggle("Icon names", true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_ICON_NAME, async () => {
        await setContext('showIconName', false);
        iconsView.menuAction("ToggleIconName", false);
        notifyToggle("Icon names", false);
    }));

    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_CATEGORY_BADGE, async () => {
        await setContext('showCategoryBadge', true);
        iconsView.menuAction("ToggleCategoryBadge", true);
        notifyToggle("Icon category badges", true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_CATEGORY_BADGE, async () => {
        await setContext('showCategoryBadge', false);
        iconsView.menuAction("ToggleCategoryBadge", false);
        notifyToggle("Icon category badges", false);
    }));


    const setSortByFeature = async (value: boolean) => {
        await setContext('sortByRandom', false);
        await setContext('sortByFeature', value);
        iconsView.syncSort();
        void vscode.window.showInformationMessage(`Icons sorted ${value ? "by feature" : "alphabetically"}.`);
    };

    // The checked entries (hide*) are already active, so clicking them keeps the current sort.
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_SORT_BY_FEATURE, () => setSortByFeature(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_SORT_BY_ALPHABETICAL, () => setSortByFeature(false)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_SORT_BY_FEATURE, () => setSortByFeature(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_SORT_BY_ALPHABETICAL, () => setSortByFeature(false)));
    const setSortByRandom = async () => {
        await setContext('sortByRandom', true);
        iconsView.syncSort();
        void vscode.window.showInformationMessage("Icons sorted randomly.");
    };
    context.subscriptions.push(
        vscode.commands.registerCommand(Commands.SHOW_SORT_BY_RANDOM, setSortByRandom),
        vscode.commands.registerCommand(Commands.HIDE_SORT_BY_RANDOM, setSortByRandom),
        vscode.commands.registerCommand(Commands.SHUFFLE_ICONS, () => iconsView.shuffleIcons()),
    );


    context.subscriptions.push(vscode.commands.registerCommand(Commands.SAVE_ICON, (context?: { webviewSection?: string }) =>
        context?.webviewSection === "icon" ? iconsView.saveContextIcon() : iconsView.saveIcon()
    ));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.REFRESH_VIEW, () => {
        animations.reload();
        return iconsView.refreshView();
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.EDIT_ICON_META, async () => {
        type MetaItem = vscode.QuickPickItem & { metaFile?: string };
        const items: MetaItem[] = [];
        const addBuiltInFamilies = async (root: string) => {
            const folders = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
            items.push(...folders
                .filter((folder) => folder.isDirectory() && fs.existsSync(path.join(root, folder.name, META_FILE)))
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((folder) => ({ label: toLabel(folder.name), description: "Built-in", detail: path.join(root, folder.name, META_FILE), metaFile: path.join(root, folder.name, META_FILE) })));
        };
        // The custom meta files are written while the icons load, so wait for the first load.
        await iconsView.whenLoaded;
        await addBuiltInFamilies(ICONS_FOLDER);
        for (const customFolder of Settings.customIconsFolderPaths) {
            const metaFile = path.join(getCustomMetaFolder(customFolder), META_FILE);
            if (fs.existsSync(metaFile)) {
                const fallback = path.basename(customFolder) || customFolder;
                const family = await fs.promises.readFile(metaFile, 'utf8').then((text) => parseMetaFile(JSON.parse(text), fallback).family).catch(() => fallback);
                items.push({ label: family, description: "Custom", detail: metaFile, metaFile });
            }
        }

        if (!items.length) {
            vscode.window.showInformationMessage("There are no icon families with a _meta.json file.");
            return;
        }

        const picked = await vscode.window.showQuickPick(items, {
            title: "Edit Icons Meta Details",
            placeHolder: "Select the icon family whose _meta.json you want to edit",
            matchOnDescription: true,
        });
        if (!picked?.metaFile) return;

        await vscode.window.showTextDocument(vscode.Uri.file(picked.metaFile));
    }));
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(async (document) => {
        const file = path.resolve(document.uri.fsPath);
        if (path.basename(file).toLowerCase() !== META_FILE) return;
        const isInside = (folder: string) => {
            const relative = path.relative(path.resolve(folder), file);
            return !!relative && !relative.startsWith("..") && !path.isAbsolute(relative);
        };
        if (![ICONS_FOLDER, getCustomMetaRoot(), ...Settings.customIconsFolderPaths].some((folder) => !!folder && isInside(folder))) return;
        try {
            await iconsView.refreshView();
        } catch (error) {
            logger.error('Could not reload the icons', error);
            vscode.window.showErrorMessage(`Could not reload the icons: ${error instanceof Error ? error.message : String(error)}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.DOWNLOAD_ZIP, () => iconsView.downloadZip()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.CLEAR_FAVORITES, () => iconsView.clearFavorites()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.CLEAR_FILTERS, () => iconsView.clearFilters()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.CLEAR_RECENT_ICONS, () => iconsView.clearRecentIcons()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.ADD_CUSTOM_ICONS_FOLDER, async (options?: { browse?: boolean }) => {
        const configuration = Settings.iconsConfiguration;
        const paths = configuration.get<string[]>('customIconsFolderPaths', []);
        const normalize = (value: string) => {
            const resolved = path.resolve(value);
            return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        };

        type FolderItem = vscode.QuickPickItem & { folderPath?: string };
        const browseItem: FolderItem = { label: "$(folder-opened) Browse for a folder to add...", alwaysShow: true };
        const saveItem: FolderItem = { label: "$(check) Save the removals", description: "Apply the folders removed from the list", alwaysShow: true };
        const removeButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon("trash"), tooltip: "Remove from the list" };
        let next = [...paths];
        const toItems = (): FolderItem[] => {
            const folderItems: FolderItem[] = next.map((folderPath) => ({
                label: path.basename(folderPath) || folderPath,
                description: folderPath,
                folderPath,
                buttons: [removeButton],
            }));
            const changed = next.length !== paths.length;
            const actions = changed ? [saveItem, browseItem] : [browseItem];
            return folderItems.length ? [...folderItems, { label: "", kind: vscode.QuickPickItemKind.Separator }, ...actions] : actions;
        };

        const quickPick = vscode.window.createQuickPick<FolderItem>();
        quickPick.title = "Custom Icons Folders";
        quickPick.placeholder = "Select a folder to show it in the file explorer, use the trash icon to remove it, or browse to add a new one";
        quickPick.matchOnDescription = true;
        quickPick.items = toItems();

        // Closing the picker (Escape) cancels, so the removals made with the trash icon are only applied when confirmed.
        const action = options?.browse ? "browse" : await new Promise<"browse" | "save" | "cancel">((resolve) => {
            quickPick.onDidTriggerItemButton(({ item }) => {
                next = next.filter((value) => value !== item.folderPath);
                quickPick.items = toItems();
            });
            quickPick.onDidAccept(() => {
                const selected = quickPick.selectedItems[0];
                if (selected === browseItem) resolve("browse");
                else if (selected === saveItem) resolve("save");
                else if (selected?.folderPath) vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(selected.folderPath));
            });
            quickPick.onDidHide(() => resolve("cancel"));
            quickPick.show();
        });
        quickPick.dispose();
        if (action === "cancel") return;

        if (action === "browse") {
            const folders = await vscode.window.showOpenDialog({
                canSelectFiles: false,
                canSelectFolders: true,
                canSelectMany: true,
                openLabel: "Add Icon Folder",
                title: "Select custom icons folders"
            });
            for (const folder of folders ?? []) {
                if (next.some((value) => normalize(value) === normalize(folder.fsPath))) {
                    vscode.window.showInformationMessage(`"${folder.fsPath}" is already configured.`);
                } else {
                    next.push(folder.fsPath);
                }
            }
            // A cancelled dialog cancels the whole command, including the removals made before.
            if (!folders?.length) return;
        }

        if (next.length === paths.length && next.every((value, index) => value === paths[index])) return;

        await Settings.setSettings('customIconsFolderPaths', next);
        await iconsView.refreshView();
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.MANAGE_ICON_FAMILIES, async () => {
        const families = getIconFamilies(iconsView.catalog);
        if (!families.length) {
            vscode.window.showInformationMessage("There are no icon families to manage.");
            return;
        }

        type FamilyItem = vscode.QuickPickItem & { family: string };
        const items: FamilyItem[] = families.map(({ family, count }) => ({
            label: family,
            description: `${count} icon${count === 1 ? "" : "s"}`,
            family,
        }));

        const quickPick = vscode.window.createQuickPick<FamilyItem>();
        quickPick.title = "Icon Families";
        quickPick.placeholder = "Uncheck the icon families to hide from the view and the `fa:` suggestions";
        quickPick.canSelectMany = true;
        quickPick.items = items;
        quickPick.selectedItems = items.filter((item) => !isFamilyDisabled(item.family));

        const selection = await new Promise<readonly FamilyItem[] | undefined>((resolve) => {
            quickPick.onDidAccept(() => resolve(quickPick.selectedItems));
            quickPick.onDidHide(() => resolve(undefined));
            quickPick.show();
        });
        quickPick.dispose();
        if (!selection) return;

        if (!selection.length) {
            vscode.window.showWarningMessage("Keep at least one icon family enabled.");
            return;
        }

        const enabled = new Set(selection.map((item) => item.family));
        // Disabled families that are not loaded right now (e.g. a removed custom folder) stay in the setting.
        const known = new Set(families.map(({ family }) => family));
        const disabled = [
            ...Settings.disabledIconFamilies.filter((family) => !known.has(family)),
            ...families.map(({ family }) => family).filter((family) => !enabled.has(family)),
        ];

        // The configuration listener refreshes the view and the suggestions.
        await Settings.setSettings('disabledIconFamilies', disabled);
    }));
    const setSnippetSuggestion = async (value: boolean) => {
        await setSettingToggle('showSnippetSuggestion', value, "Icon suggestions");
    };
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_SNIPPET_SUGGESTION, () => setSnippetSuggestion(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_SNIPPET_SUGGESTION, () => setSnippetSuggestion(false)));
    const setIconHover = async (value: boolean) => {
        await setSettingToggle('showIconHover', value, "Icon tooltip");
    };
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ICON_HOVER, () => setIconHover(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_ICON_HOVER, () => setIconHover(false)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.ENABLE_ICON_REDUCED_MOTION, () => setSettingToggle('preferReducedMotion', true, "Icon reduced motion")));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.DISABLE_ICON_REDUCED_MOTION, () => setSettingToggle('preferReducedMotion', false, "Icon reduced motion")));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.OPEN_SETTINGS, () =>
        vscode.commands.executeCommand('workbench.action.openSettings', '@ext:Thinker.font-awesome')
    ));
    for (const type of ["name", "svg", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"]) {
        context.subscriptions.push(vscode.commands.registerCommand(`font-awesome.copyIconSnippet.${type}`, () =>
            iconsView.copyContextSnippet(type)
        ));
    }
    context.subscriptions.push(vscode.commands.registerCommand('font-awesome.editIcon', () => iconsView.editContextIcon()));
    // Keeping the page alive while hidden avoids rebuilding and reloading the whole icon set every time the view is shown again.
    context.subscriptions.push(vscode.window.registerWebviewViewProvider(IconsView.viewType, iconsView, { webviewOptions: { retainContextWhenHidden: true } }));

    // The icon tools for AI chat are optional, so a problem there must never stop the extension from starting.
    try {
        registerIconsMcpServer(context, iconsView, animations);
    } catch (error) {
        logger.error("Could not register the icon tools", error);
    }

    // Reading thousands of icon files takes a while, so it runs after everything above is registered.
    void iconsView.load();

    const snippetTypes = ["class", "html", "react", "vue", "svg", "base64"] as const;
    // The catalog holds tens of thousands of icons, so items are only created for the icons matching what was typed after `fa:`.
    const MAX_COMPLETION_ITEMS = 300;
    // Family names such as "Font Awesome 7 - solid" are turned into a single hyphenated word, e.g. "font-awesome-7-solid".
    const slugify = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
    let completionIndex: { source: IconSnippet[]; entries: { icon: IconSnippet; family: string; key: string }[] } | undefined;
    const getCompletionEntries = () => {
        const enabledIcons = iconsView.allIcons;
        if (completionIndex?.source !== enabledIcons) {
            completionIndex = {
                source: enabledIcons,
                entries: enabledIcons.map(icon => {
                    const family = slugify(icon.family ?? "");
                    return { icon, family, key: `${icon.name}:${family}`.toLowerCase() };
                })
            };
        }
        return completionIndex.entries;
    };

    /** `typed` is everything the user typed from the `fa:` prefix on. */
    const getIconSnippets = async (position: vscode.Position, typed: string): Promise<vscode.CompletionList> => {
        const text = typed.slice(3).toLowerCase();
        const range = new vscode.Range(position.line, position.character - typed.length, position.line, position.character);
        const candidates: { icon: IconSnippet; family: string; type: typeof snippetTypes[number]; rank: number }[] = [];

        for (const { icon, family, key } of getCompletionEntries()) {
            // Exact names come first, then names that start with the text, then the rest.
            const rank = key.startsWith(`${text}:`) ? 0 : key.startsWith(text) ? 1 : 2;
            // A query with a colon already names the snippet type, so it is matched against the full suggestion.
            const types = text.includes(":")
                ? snippetTypes.filter(type => `${key}:${type}`.includes(text) && hasSnippet(icon, type))
                : key.includes(text) ? snippetTypes.filter(type => hasSnippet(icon, type)) : [];
            for (const type of types) candidates.push({ icon, family, type, rank: text.includes(":") ? (`${key}:${type}`.startsWith(text) ? 0 : 2) : rank });
        }
        // The sort is stable, so the icons of one rank keep the order of the catalog.
        const matches = candidates.sort((a, b) => a.rank - b.rank).slice(0, MAX_COMPLETION_ITEMS);

        // The svg of the built-in icons is only read for the icons that are suggested.
        const needsSvg = [...new Set(matches.filter(({ type }) => type !== "class").map(({ icon }) => icon))];
        const svgs = new Map(needsSvg.map((icon, index) => [icon, index]));
        const loaded = await readIconSvgs(needsSvg);

        const items = matches.map(({ icon, family, type }, index) => {
            const label = `fa:${icon.name}:${family}:${type}`;
            const completionItem = new vscode.CompletionItem(label, vscode.CompletionItemKind.Property);
            const svgIndex = svgs.get(icon);
            completionItem.insertText = getSnippet(svgIndex === undefined ? icon : { ...icon, svg: loaded[svgIndex] }, type);
            completionItem.filterText = label.toLowerCase();
            completionItem.sortText = String(index).padStart(5, "0");
            completionItem.range = range;
            return completionItem;
        });

        // The list is incomplete, so VS Code asks again while the user keeps typing.
        return new vscode.CompletionList(items, true);
    };

    // The provider is registered for every language, so the languages of the setting apply without a restart.
    context.subscriptions.push(vscode.languages.registerCompletionItemProvider({ language: '*' }, {
        provideCompletionItems: async (document, position) => {
            if (!Settings.showSnippetSuggestion || !Settings.snippetSuggestionLanguages.includes(document.languageId)) return [];
            // get all text until the `position` and check if it ends with `fa:` followed by the text typed so far
            const linePrefix = document.lineAt(position).text.slice(0, position.character);
            const match = /(?<![\w-])fa:[\w:.-]*$/.exec(linePrefix);
            return match ? getIconSnippets(position, match[0]) : [];
        }
    }, ":"));
}

// this method is called when your extension is deactivated
export function deactivate() {
    return pendingFlush?.();
}
