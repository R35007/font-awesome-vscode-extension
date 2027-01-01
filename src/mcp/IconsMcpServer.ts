import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { IconsView } from "../IconView_Sidebar";
import { AnimationStore, toMcpAnimation } from "../animations";
import { Settings } from "../Settings";
import { logger } from "../logger";
import { isBuiltInIcon } from "../utilities";

const PROVIDER_ID = "font-awesome.iconsMcpServer";
const STATE_FILE_NAME = "mcp-state.json";
const SYNC_DELAY_MS = 400;
const RENAME_ATTEMPTS = 5;
const RENAME_RETRY_MS = 50;
const SNIPPET_FIELDS = ["svg", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"] as const;

/**
 * Registers the MCP server for icon and animation lookups.
 * The server is a separate process, so the effective animations, disabled icon families, and custom icons are synchronized through a state file.
 */
export function registerIconsMcpServer(context: vscode.ExtensionContext, iconsView: IconsView, animations: AnimationStore) {
  const stateFile = path.join(context.globalStorageUri.fsPath, STATE_FILE_NAME);
  const serverScript = path.join(context.extensionUri.fsPath, "out", "mcp", "server.js");
  const iconsFolder = path.join(context.extensionUri.fsPath, "icons");
  const definitionsChanged = new vscode.EventEmitter<void>();

  let lastState = "";
  let timer: NodeJS.Timeout | undefined;
  let pending = Promise.resolve();

  const writeState = async () => {
    const state = JSON.stringify({
      version: 1,
      enabledTools: { icons: Settings.enableMcpIconTools, animations: Settings.enableMcpAnimationTools },
      disabledFamilies: Settings.disabledIconFamilies,
      animations: animations.items.map(toMcpAnimation),
      customIcons: iconsView.catalog
        .filter((icon) => !isBuiltInIcon(icon))
        .map((icon) => ({
          name: icon.name,
          label: icon.label,
          family: icon.family,
          categories: icon.categories,
          keywords: icon.keywords,
          ...Object.fromEntries(SNIPPET_FIELDS.map((field) => [field, icon[field]])),
        })),
    });
    if (state === lastState) return;

    await fs.promises.mkdir(path.dirname(stateFile), { recursive: true });
    const temporaryFile = `${stateFile}.${process.pid}.tmp`;
    await fs.promises.writeFile(temporaryFile, state, "utf-8");
    // Windows can refuse to replace a file that the server is reading right now, so the rename is tried a few times.
    for (let attempt = 1; ; attempt++) {
      try {
        await fs.promises.rename(temporaryFile, stateFile);
        break;
      } catch (error) {
        if (attempt === RENAME_ATTEMPTS) {
          await fs.promises.rm(temporaryFile, { force: true }).catch(() => undefined);
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, RENAME_RETRY_MS * attempt));
      }
    }
    lastState = state;
  };

  /** Writes run one after the other; report failures and allow the next synchronization to retry. */
  const syncState = () => {
    const operation = pending.then(writeState);
    pending = operation.catch((error) => {
      logger.error("Could not write the MCP tools state", error);
      void vscode.window.showErrorMessage(`Could not update the MCP tools: ${error instanceof Error ? error.message : String(error)}`);
    });
    return operation;
  };

  const scheduleSync = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void syncState().catch(() => undefined), SYNC_DELAY_MS);
  };

  context.subscriptions.push(
    definitionsChanged,
    new vscode.Disposable(() => clearTimeout(timer)),
    iconsView.onDidChangeCatalog(scheduleSync),
    animations.onDidChange(scheduleSync),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("font-awesome.settings.disabledIconFamilies")) scheduleSync();
      if (event.affectsConfiguration("font-awesome.settings.enableMcpIconTools") || event.affectsConfiguration("font-awesome.settings.enableMcpAnimationTools")) {
        void syncState().then(() => definitionsChanged.fire(), () => undefined);
      }
    }),
    vscode.lm.registerMcpServerDefinitionProvider(PROVIDER_ID, {
      onDidChangeMcpServerDefinitions: definitionsChanged.event,
      provideMcpServerDefinitions: async () => {
        if (!Settings.enableMcpIconTools && !Settings.enableMcpAnimationTools) return [];
        await iconsView.whenLoaded;
        await syncState();
        return [
          new vscode.McpStdioServerDefinition(
            "Font Awesome Icons",
            process.execPath,
            [serverScript, "--icons-dir", iconsFolder, "--state-file", stateFile],
            // eslint-disable-next-line @typescript-eslint/naming-convention
            { ELECTRON_RUN_AS_NODE: "1" },
            String(context.extension.packageJSON.version)
          ),
        ];
      },
    })
  );

  void syncState().catch(() => undefined);
}
