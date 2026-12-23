import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { IconsView } from './IconView_Sidebar';
import IconCollectionStore from './IconCollectionStore';
import LocalStorageService from './LocalStorageService';
import { Settings } from './Settings';
import { Commands } from './enum.constants.modal';
import { getIconFamilies, getIcons, isFamilyDisabled } from './utilities';
import { getSnippet, hasSnippet } from './iconSnippets';
import { readIconSvgs, ICONS_FOLDER, META_FILE } from './iconFiles';
import { registerIconsMcpServer } from './mcp/IconsMcpServer';

// Lets deactivate() save collection changes that are still waiting for their delay.
let pendingFlush: (() => Promise<void>) | undefined;

export async function activate(context: vscode.ExtensionContext) {

    const icons = await getIcons();

    const storage = new LocalStorageService(context.workspaceState);
    const favorites = new IconCollectionStore(context.globalStorageUri, storage, "favorites");
    const recent = new IconCollectionStore(context.globalStorageUri, storage, "recentIcons", 20);
    await Promise.all([favorites.init(), recent.init()]);
    const iconsView = new IconsView(context.extensionUri, storage, favorites, recent, icons);
    pendingFlush = () => iconsView.flushCollections();

    const setContext = (key: string, value: any) => {
        storage.setValue(key, value);
        vscode.commands.executeCommand('setContext', key, value);
    };

    // The setting is the source of truth, so the checkmark also follows edits made in the Settings editor.
    const syncSnippetSuggestionContext = () => vscode.commands.executeCommand('setContext', 'showSnippetSuggestion', Settings.showSnippetSuggestion !== false);
    const syncIconHover = () => {
        const value = Settings.showIconHover !== false;
        vscode.commands.executeCommand('setContext', 'showIconHover', value);
        iconsView.menuAction("ToggleIconHover", value);
    };
    const syncAnimations = () => {
        const value = Settings.showAnimations !== false;
        vscode.commands.executeCommand('setContext', 'showAnimations', value);
        iconsView.menuAction("ToggleAnimations", value);
    };
    syncSnippetSuggestionContext();
    syncIconHover();
    syncAnimations();
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('font-awesome.settings.showSnippetSuggestion')) syncSnippetSuggestionContext();
        if (event.affectsConfiguration('font-awesome.settings.showIconHover')) syncIconHover();
        if (event.affectsConfiguration('font-awesome.settings.showAnimations')) syncAnimations();
        if (event.affectsConfiguration('font-awesome.settings.disabledIconFamilies')) iconsView.applyIconFamilies();
    }));

    setContext('showOnlyFavoriteIcons', false); // The favorites filter always starts off, because the view starts with every icon
    setContext('showOnlyRecentIcons', false);
    setContext('showIconName', storage.getValue('showIconName', true)); // Show Icon name by default, keeping the saved choice
    setContext('showCategoryBadge', storage.getValue('showCategoryBadge', false)); // Hide Category badges by default, keeping the saved choice
    setContext('sortByFeature', storage.getValue('sortByFeature', true)); // Sort by Features by default, keeping the saved choice

    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ONLY_FAVORITE_ICONS, () => {
        setContext('showOnlyRecentIcons', false);
        setContext('showOnlyFavoriteIcons', true);
        iconsView.showFavoritesFilter(true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_RECENT_ICONS, () => {
        setContext('showOnlyFavoriteIcons', false);
        setContext('showOnlyRecentIcons', true);
        iconsView.showRecentFilter(true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_RECENT_ICONS, () => {
        setContext('showOnlyRecentIcons', false);
        iconsView.showRecentFilter(false);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ALL_ICONS, () => {
        setContext('showOnlyFavoriteIcons', false);
        iconsView.showFavoritesFilter(false);
    }));

    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ICON_NAME, () => {
        setContext('showIconName', true);
        iconsView.menuAction("ToggleIconName", true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_ICON_NAME, () => {
        setContext('showIconName', false);
        iconsView.menuAction("ToggleIconName", false);
    }));

    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_CATEGORY_BADGE, () => {
        setContext('showCategoryBadge', true);
        iconsView.menuAction("ToggleCategoryBadge", true);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_CATEGORY_BADGE, () => {
        setContext('showCategoryBadge', false);
        iconsView.menuAction("ToggleCategoryBadge", false);
    }));


    const setSortByFeature = (value: boolean) => {
        setContext('sortByFeature', value);
        iconsView.menuAction("ToggleSortByFeature", value);
    };

    // The checked entries (hide*) are already active, so clicking them keeps the current sort.
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_SORT_BY_FEATURE, () => setSortByFeature(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_SORT_BY_ALPHABETICAL, () => setSortByFeature(false)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_SORT_BY_FEATURE, () => setSortByFeature(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_SORT_BY_ALPHABETICAL, () => setSortByFeature(false)));


    context.subscriptions.push(vscode.commands.registerCommand(Commands.SAVE_ICON, () => iconsView.saveIcon()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.REFRESH_VIEW, () => iconsView.refreshView()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.EDIT_ICON_META, async () => {
        type MetaItem = vscode.QuickPickItem & { metaFile?: string };
        const items: MetaItem[] = [];
        const addFamilies = async (root: string, source: string) => {
            const folders = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
            const found = folders
                .filter((folder) => folder.isDirectory() && fs.existsSync(path.join(root, folder.name, META_FILE)))
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((folder) => ({ label: folder.name, description: source, detail: path.join(root, folder.name, META_FILE), metaFile: path.join(root, folder.name, META_FILE) }));
            const rootMeta = path.join(root, META_FILE);
            if (fs.existsSync(rootMeta)) found.unshift({ label: path.basename(root) || root, description: source, detail: rootMeta, metaFile: rootMeta });
            items.push(...found);
        };
        await addFamilies(ICONS_FOLDER, "Built-in");
        for (const customFolder of Settings.customIconsFolderPaths) await addFamilies(customFolder, "Custom");

        if (!items.length) {
            vscode.window.showInformationMessage("There are no icon families with a _meta.json file. For custom icon folders, turn on font-awesome.settings.writeCustomIconMeta to have the files created.");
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
        if (![ICONS_FOLDER, ...Settings.customIconsFolderPaths].some(isInside)) return;
        try {
            await iconsView.refreshView();
        } catch (error) {
            vscode.window.showErrorMessage(`Could not reload the icons: ${error instanceof Error ? error.message : String(error)}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.DOWNLOAD_ZIP, () => iconsView.downloadZip()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.CLEAR_FAVORITES, () => iconsView.clearFavorites()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.CLEAR_RECENT_ICONS, () => iconsView.clearRecentIcons()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.ADD_CUSTOM_ICONS_FOLDER, async () => {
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
        const action = await new Promise<"browse" | "save" | "cancel">((resolve) => {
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

        const target = configuration.inspect<string[]>('customIconsFolderPaths')?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await configuration.update('customIconsFolderPaths', next, target);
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

        const configuration = Settings.iconsConfiguration;
        const target = configuration.inspect<string[]>('disabledIconFamilies')?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        // The configuration listener refreshes the view and the suggestions.
        await configuration.update('disabledIconFamilies', disabled, target);
    }));
    const setSnippetSuggestion = async (value: boolean) => {
        const configuration = Settings.iconsConfiguration;
        const target = configuration.inspect<boolean>('showSnippetSuggestion')?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await configuration.update('showSnippetSuggestion', value, target);
    };
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_SNIPPET_SUGGESTION, () => setSnippetSuggestion(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_SNIPPET_SUGGESTION, () => setSnippetSuggestion(false)));
    const setIconHover = async (value: boolean) => {
        const configuration = Settings.iconsConfiguration;
        const target = configuration.inspect<boolean>('showIconHover')?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await configuration.update('showIconHover', value, target);
    };
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ICON_HOVER, () => setIconHover(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_ICON_HOVER, () => setIconHover(false)));
    const setAnimations = async (value: boolean) => {
        const configuration = Settings.iconsConfiguration;
        const target = configuration.inspect<boolean>('showAnimations')?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await configuration.update('showAnimations', value, target);
    };
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ANIMATIONS, () => setAnimations(true)));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.HIDE_ANIMATIONS, () => setAnimations(false)));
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
        registerIconsMcpServer(context, iconsView);
    } catch (error) {
        console.error("Could not register the icon tools:", error);
    }

    const snippetTypes = ["class", "html", "react", "vue", "svg", "base64"] as const;
    // The catalog holds tens of thousands of icons, so items are only created for the icons matching what was typed after `fa:`.
    const MAX_COMPLETION_ITEMS = 300;
    // Family names such as "Font Awesome 7 - solid" are turned into a single hyphenated word, e.g. "font-awesome-7-solid".
    const slugify = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
    let completionIndex: { source: typeof icons; entries: { icon: typeof icons[0]; family: string; key: string }[] } | undefined;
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
        const candidates: { icon: typeof icons[0]; family: string; type: typeof snippetTypes[number]; rank: number }[] = [];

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
