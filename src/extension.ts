import * as vscode from 'vscode';
import * as path from 'path';
import { IconsView } from './IconView_Sidebar';
import LocalStorageService from './LocalStorageService';
import { Settings } from './Settings';
import { Commands } from './enum.constants.modal';
import { getIcons } from './utilities';

export async function activate(context: vscode.ExtensionContext) {

    let icons = await getIcons();

    const storage = new LocalStorageService(context.workspaceState);
    const iconsView = new IconsView(context.extensionUri, storage, icons);

    const setContext = (key: string, value: any) => {
        storage.setValue(key, value);
        vscode.commands.executeCommand('setContext', key, value);
    };

    setContext('showOnlyFavoriteIcons', false); // Show all icons by default
    setContext('showIconName', true); // Show Icon name by default
    setContext('showCategoryBadge', false); // Hide Category badges by default
    setContext('sortByFeature', storage.getValue('sortByFeature', true)); // Sort by Features by default, keeping the saved choice

    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ONLY_FAVORITE_ICONS, () => {
        setContext('showOnlyFavoriteIcons', true);
        iconsView.refreshView();
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.SHOW_ALL_ICONS, () => {
        setContext('showOnlyFavoriteIcons', false);
        iconsView.refreshView();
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
    context.subscriptions.push(vscode.commands.registerCommand(Commands.RESET_VIEW, () => iconsView.resetView()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.DOWNLOAD_ARCHIVE, () => iconsView.downloadIconArchive()));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.ADD_CUSTOM_ICONS_FOLDER, async () => {
        const folders = await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            openLabel: "Add Icon Folder",
            title: "Select a custom icons folder"
        });
        if (!folders?.length) return;

        const folderPath = folders[0].fsPath;
        const configuration = Settings.iconsConfiguration;
        const paths = configuration.get<string[]>('customIconsFolderPaths', []);
        const normalize = (value: string) => {
            const resolved = path.resolve(value);
            return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        };
        if (paths.some(value => normalize(value) === normalize(folderPath))) {
            vscode.window.showInformationMessage("This custom icons folder is already configured.");
            return;
        }

        const target = configuration.inspect<string[]>('customIconsFolderPaths')?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await configuration.update('customIconsFolderPaths', [...paths, folderPath], target);
        icons = await getIcons();
        await iconsView.refreshView(icons);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.TOGGLE_SNIPPET_SUGGESTION, async () => {
        const configuration = Settings.iconsConfiguration;
        const target = configuration.inspect<boolean>('showSnippetSuggestion')?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await configuration.update('showSnippetSuggestion', !Settings.showSnippetSuggestion, target);
    }));
    context.subscriptions.push(vscode.commands.registerCommand(Commands.OPEN_SETTINGS, () =>
        vscode.commands.executeCommand('workbench.action.openSettings', '@ext:Thinker.font-awesome')
    ));
    for (const type of ["name", "svg", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"]) {
        context.subscriptions.push(vscode.commands.registerCommand(`font-awesome.copyIconSnippet.${type}`, () =>
            iconsView.copyContextSnippet(type)
        ));
    }
    context.subscriptions.push(vscode.window.registerWebviewViewProvider(IconsView.viewType, iconsView));

    const snippetTypes: Array<keyof typeof icons[0]> = ["class", "html", "react", "vue", "svg", "base64"];
    const getIconSnippets = (position: vscode.Position, linePrefix: string): vscode.CompletionItem[] => icons.map(icon => snippetTypes.map((type) => {
        const completionItem = new vscode.CompletionItem(`fa:${icon.name}:${icon.family}:${type}`, vscode.CompletionItemKind.Property);
        completionItem.insertText = icon[type] as string;
        completionItem.range = new vscode.Range(
            position.line,
            linePrefix.length - 3,
            position.line,
            position.character
        );
        return completionItem;
    })).flat();

    const snipperLangs = ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'svg', 'xml', 'html', 'less', 'scss', 'sass', 'css'];
    context.subscriptions.push(...snipperLangs.map(lang => vscode.languages.registerCompletionItemProvider(lang, {
        provideCompletionItems: (document, position) => {
            // get all text until the `position` and check if it reads `fa:`
            const linePrefix = document.lineAt(position).text.slice(0, position.character);
            const completionItems: vscode.CompletionItem[] = [];
            // return if snippet suggestion is set to false or if linePrefix is not fa:
            if (!linePrefix.endsWith("fa:") || !Settings.showSnippetSuggestion) return completionItems;

            return getIconSnippets(position, linePrefix);
        }
    })));
}

// this method is called when your extension is deactivated
export function deactivate() { }
