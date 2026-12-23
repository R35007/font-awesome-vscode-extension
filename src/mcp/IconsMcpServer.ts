import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { IconsView } from "../IconView_Sidebar";
import { Settings } from "../Settings";
import { logger } from "../logger";
import { isBuiltInIcon, migrateFamily } from "../utilities";

const PROVIDER_ID = "font-awesome.iconsMcpServer";
const STATE_FILE_NAME = "mcp-state.json";
const SYNC_DELAY_MS = 400;
const RENAME_ATTEMPTS = 5;
const RENAME_RETRY_MS = 50;
const SNIPPET_FIELDS = ["svg", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"] as const;

/**
 * Registers the MCP server that lets an LLM look up icon snippets.
 * The server is a separate process and cannot read the VS Code settings, so the disabled icon families and the custom icons are written to a state file that it reads on every call.
 */
export function registerIconsMcpServer(context: vscode.ExtensionContext, iconsView: IconsView) {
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
      disabledFamilies: Settings.disabledIconFamilies.map(migrateFamily),
      customIcons: iconsView.catalog
        .filter((icon) => !isBuiltInIcon(icon))
        .map((icon) => ({
          name: icon.name,
          label: icon.label,
          family: icon.family,
          categories: icon.categories,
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

  /** Writes run one after the other; a failure only affects the icon tools and is reported when the server asks for its definition. */
  const syncState = () => {
    pending = pending.then(writeState).catch((error) => logger.error("Could not write the icon tools state", error));
    return pending;
  };

  const scheduleSync = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void syncState(), SYNC_DELAY_MS);
  };

  context.subscriptions.push(
    definitionsChanged,
    new vscode.Disposable(() => clearTimeout(timer)),
    iconsView.onDidChangeCatalog(scheduleSync),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("font-awesome.settings.disabledIconFamilies")) scheduleSync();
      if (event.affectsConfiguration("font-awesome.settings.enableMcpServer")) definitionsChanged.fire();
    }),
    vscode.lm.registerMcpServerDefinitionProvider(PROVIDER_ID, {
      onDidChangeMcpServerDefinitions: definitionsChanged.event,
      provideMcpServerDefinitions: async () => {
        if (!Settings.enableMcpServer) return [];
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

  void syncState();
}
