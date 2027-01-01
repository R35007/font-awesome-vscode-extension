/**
 * MCP server (stdio) that lets an LLM look up icon and animation snippets. It is started by VS Code through the extension's MCP server definition.
 * Usage: node server.js --icons-dir <icons folder> --state-file <mcp-state.json>
 */
import * as fs from "fs";
import * as path from "path";
import { ALL, IconCatalog, PAGE_SIZE, SNIPPET_TYPES, SnippetType } from "./catalog";
import { GALLERY_HTML, GALLERY_MIME_TYPE, GALLERY_URI } from "./gallery";
import { readAnimations } from "./animations";

// The icon is the extension logo (`images/logo.png`) embedded as a data URI, so clients need no file access.
function loadServerIcons(): { src: string; mimeType: string; sizes: string[] }[] {
  try {
    const logo = fs.readFileSync(path.join(__dirname, "..", "..", "images", "logo.png"));
    return [{ src: `data:image/png;base64,${logo.toString("base64")}`, mimeType: "image/png", sizes: ["any"] }];
  } catch {
    return [];
  }
}

// The version of the server is the version of the extension, which ships `package.json` next to `out/`.
function loadServerVersion(): string {
  try {
    return String(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf-8")).version);
  } catch {
    return "0.0.0";
  }
}

const SERVER_ICONS = loadServerIcons();
const SERVER_INFO = {
  name: "font-awesome-icons",
  title: "Font Awesome Icons",
  version: loadServerVersion(),
  ...(SERVER_ICONS.length ? { icons: SERVER_ICONS } : {}),
};
const SUPPORTED_VERSIONS = ["2026-07-28"];
const META_PROTOCOL_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";
const META_SUBSCRIPTION_ID = "io.modelcontextprotocol/subscriptionId";
const UNSUPPORTED_PROTOCOL_VERSION = -32022;
const STATE_POLL_MS = 1000;
const STATE_CHANGE_DELAY_MS = 150;
const TOOL_SEARCH = "fa_search_icons";
const TOOL_LIST = "fa_list_icon_families_and_categories";
const TOOL_SHOW = "fa_show_icons";
const TOOL_ANIMATIONS = "fa_search_animations";
const TOOL_GET_ICONS = "fa_get_icons";
const TOOL_GET_ANIMATIONS = "fa_get_animations";
const PROMPT_FIND = "fa_find_icon";
interface EnabledTools {
  icons: boolean;
  animations: boolean;
}

const instructionsFor = (enabled: EnabledTools) => [
  ...(enabled.icons ? [
    "Font Awesome Icons gives you the real icons of the user's Font Awesome extension catalog (Font Awesome plus Ant Design, Bootstrap, Lucide, Material, Heroicons, Tabler and many more icon sets) as ready-to-use code.",
    "",
    "WHEN: Whenever the user asks for an icon, or when you build or edit a page, component or UI that needs icons (buttons, navigation, cards, empty states, status indicators and so on), get the icon from these tools. Do not invent icon names, hand-write SVG paths or guess the component name of an icon library.",
    "",
    "HOW:",
    `1. ALWAYS discover available icon names with ${TOOL_SEARCH} using the user's query or keywords before retrieving or displaying icons, unless the same discovery results are already available in this conversation. It returns names, families and metadata, not snippets. Leave family and category as all unless explicitly requested. If no matches, try a synonym or shorter query.`,
    `2. Select exact names and families from discovery, then call ${TOOL_GET_ICONS} with those names and the required snippetType. Batch selections in items. Never pass a guessed name, partial query, or keyword to a get tool or the app.`,
    `3. For a visual request, after discovery and snippet retrieval, call ${TOOL_SHOW} exactly ONCE per user request with all selected exact names and families in items, plus the verified animation ids if explicitly requested. There is no icon-count cap. Do not make separate app calls for different icon types or animations; do not paste SVG code.`,
    "4. Pick the best match and use its snippet exactly as returned; never write an icon yourself. If the tools return nothing after several tries, say so instead of making one up.",
    "",
    "SNIPPET TYPE: svg (default) for inline markup; react, tsx or jsx in React projects; vue in Vue projects; html for plain HTML; class for icon-font class names; unicode for the glyph code point; base64 for an SVG data URI (CSS or img src); name for the icon name only. Match the project you are working in.",
    "",
    "TIPS:",
    "- Reuse already fetched discovery and snippet results for the same icon name, family and snippet type. Do not repeat an identical tool call; results are static for the current catalog. Fetch again only if the user changes the catalog or asks for a different snippet type.",
    `- ${TOOL_SEARCH} returns at most 5 icons; ${TOOL_SHOW} can display any requested number in one gallery.`,
    "- Icon families the user has disabled are never returned; do not use icons from anywhere else.",
    `- The ${PROMPT_FIND} prompt and the fontawesome-icons:// resources are for the user to browse icons; use the tools yourself.`,
  ] : []),
  ...(enabled.animations ? [
    `ALWAYS discover available animations with ${TOOL_ANIMATIONS} by query or keywords first, unless results already exist in this conversation. Search returns exact ids, labels and metadata, not CSS. Then call ${TOOL_GET_ANIMATIONS} with exact ids from discovery to get CSS and class names. Use the returned CSS and class together; never guess an animation id.`,
    "Reuse existing results for the same animation id or search query. Do not make another identical tool call when those results are already fetched; results are static for the current catalog, unless the user changes it.",
    ...(enabled.icons ? [`Only animate previews when explicitly requested. After icon and animation discovery and snippet retrieval, call ${TOOL_SHOW} once with all exact icon names, families and animation ids in items; do not make separate gallery calls.`] : []),
  ] : []),
].join("\n");
const CAPABILITIES = { tools: { listChanged: true }, resources: {}, prompts: {}, completions: {} };

const SNIPPET_DESCRIPTIONS: Record<SnippetType, string> = {
  svg: "inline <svg> markup (default)",
  name: "the icon name only",
  base64: "an SVG data URI",
  react: "a React component usage such as <FaHome />, when the icon set provides one",
  tsx: "a self-contained TypeScript React component",
  jsx: "a self-contained JavaScript React component",
  class: "the CSS class names of the icon font",
  html: "an HTML element for the icon",
  vue: "a Vue component usage",
  unicode: "the unicode code point of the icon font glyph",
};

const getArgument = (flag: string) => {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
};

const iconsFolder = getArgument("--icons-dir") ?? path.join(__dirname, "..", "..", "icons");
const stateFile = getArgument("--state-file") ?? path.join(__dirname, "mcp-state.json");
const readEnabledTools = async (): Promise<EnabledTools> => {
  const state: { enabledTools?: unknown } = JSON.parse(await fs.promises.readFile(stateFile, "utf8"));
  if (!state || typeof state !== "object") throw new Error("The MCP state is invalid.");
  const enabled = state.enabledTools;
  if (!enabled || typeof enabled !== "object" || !("icons" in enabled) || !("animations" in enabled) || typeof enabled.icons !== "boolean" || typeof enabled.animations !== "boolean") {
    throw new Error("The MCP tool settings are invalid.");
  }
  return { icons: enabled.icons, animations: enabled.animations };
};
const catalog = new IconCatalog(iconsFolder, stateFile, path.join(path.dirname(stateFile), "mcp-icons-index.json"));
// Start building the index right away, so the first request does not have to wait for it.
void catalog.getEnabledView().catch((error) => console.error(error));

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: any;
}

const send = (message: object): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
};
const reply = (id: JsonRpcRequest["id"], result: object) => send({ id, result });
const fail = (id: JsonRpcRequest["id"], code: number, message: string, data?: object) => send({ id, error: { code, message, ...(data ? { data } : {}) } });

/** Ids of the open `subscriptions/listen` requests that asked for tool list changes. */
const toolSubscriptions = new Set<string | number>();

const textResult = (text: string, isError = false) => ({ content: [{ type: "text", text }], ...(isError ? { isError } : {}) });

const FAMILY_PROPERTY = {
  type: "string",
  default: ALL,
  description: `Optional, \`${ALL}\` by default: search every enabled icon set, which is almost always what you want. Only set it when the user asked for a specific icon set; the name must come from the list tool. A wrong value is ignored.`,
};
const CATEGORY_PROPERTY = {
  type: "string",
  default: ALL,
  description: `Optional, \`${ALL}\` by default: search every category of the chosen families. Only set a real category when the user asked for that specific category. Never guess a category from the icon's meaning: categories are the groups of the icon sets (for example \`arrows\`), not topics like \`love\`. A wrong value is ignored.`,
};
const NAME_PROPERTY = {
  type: "string",
  minLength: 1,
  description: "Search query: icon name, label, category or keywords, for example home or user circle. Case, dashes and spaces are ignored.",
};
const EXACT_NAME_PROPERTY = { type: "string", minLength: 1, description: `Exact icon name returned by ${TOOL_SEARCH}, not a query or keyword.` };
const EXACT_FAMILY_PROPERTY = { type: "string", minLength: 1, description: `Exact icon family returned by ${TOOL_SEARCH}. Required to distinguish names shared by different sets.` };
const ANIMATION_PROPERTY = { type: ["string", "null"], description: `Exact animation id returned by ${TOOL_ANIMATIONS}. Omit, null or empty for a static preview.` };
const SNIPPET_PROPERTY = { type: "string", enum: [...SNIPPET_TYPES], default: "svg", description: SNIPPET_TYPES.map((type) => `${type}: ${SNIPPET_DESCRIPTIONS[type]}`).join("; ") };

const toolDefinitions = (enabled: EnabledTools) => [
  {
    name: TOOL_SEARCH,
    title: "Search icons",
    description: [
      "Discovers available icons by query, name, label, category or keywords. Returns exact names, metadata and suggested get-tool calls; no snippets or SVG loading.",
      "Use it when building pages or components that need icons, so the code uses icons that really exist in the chosen set.",
      `Returns ${PAGE_SIZE} names by default; set limit for more, or offset for the next page.`,
      `Pass name as query. Select exact returned names and families, then use ${TOOL_GET_ICONS} for snippets before ${TOOL_SHOW} for rendering. Reuse existing results for the same query.`,
      `Icon families the user has disabled are never searched or returned.`,
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        name: NAME_PROPERTY,
        family: FAMILY_PROPERTY,
        category: CATEGORY_PROPERTY,
        snippetType: {
          type: "string",
          enum: [...SNIPPET_TYPES],
          default: "name",
          description: "Only discover icons supporting this snippet type; snippets are not returned.",
        },
        offset: {
          type: "integer",
          minimum: 0,
          default: 0,
          description: `How many matches to skip, to read the next page. Use the \`nextOffset\` of the previous result (a multiple of ${PAGE_SIZE}).`,
        },
        limit: { type: "integer", minimum: 1, description: `Number of names to discover; defaults to ${PAGE_SIZE}. Set to the user's requested number to avoid extra calls.` },
      },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { title: "Search icons", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: TOOL_GET_ICONS, title: "Get icons",
    description: `Retrieves snippets by exact icon name and family from ${TOOL_SEARCH}. No fuzzy search or fallback. Batch names in items. Reuse snippets already fetched for the same name, family and snippetType.`,
    inputSchema: {
      type: "object",
      properties: {
        name: EXACT_NAME_PROPERTY, family: EXACT_FAMILY_PROPERTY, snippetType: SNIPPET_PROPERTY,
        items: { type: "array", minItems: 1, items: { type: "object", properties: { name: EXACT_NAME_PROPERTY, family: EXACT_FAMILY_PROPERTY, snippetType: SNIPPET_PROPERTY }, required: ["name", "family"], additionalProperties: false } },
      },
      anyOf: [{ required: ["name", "family"] }, { required: ["items"] }], additionalProperties: false,
    },
    annotations: { title: "Get icons", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: TOOL_SHOW,
    title: "Show icons",
    description: [
      `Renders verified selections in one chat gallery. First discover with ${TOOL_SEARCH}, then retrieve snippets with ${TOOL_GET_ICONS}; reuse previously fetched results.`,
      enabled.animations ? `For animations, first discover with ${TOOL_ANIMATIONS} and retrieve CSS with ${TOOL_GET_ANIMATIONS}.` : "Only animate when explicitly requested.",
      "Pass exact icon names and families, not search queries. Call exactly once per user request with ALL selected icons and animation ids in items. No count cap. Unknown or ambiguous names are errors; no fuzzy fallback.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        name: EXACT_NAME_PROPERTY,
        family: EXACT_FAMILY_PROPERTY,
        animation: ANIMATION_PROPERTY,
        items: {
          type: "array", minItems: 1,
          description: "All verified icon selections to render together in one app, in order. One icon per exact name and family. Omitted animation inherits the top-level animation; null or empty renders a static icon.",
          items: {
            type: "object",
            properties: { name: EXACT_NAME_PROPERTY, family: EXACT_FAMILY_PROPERTY, animation: ANIMATION_PROPERTY },
            required: ["name", "family"],
            additionalProperties: false,
          },
        },
      },
      anyOf: [{ required: ["name", "family"] }, { required: ["items"] }],
      additionalProperties: false,
    },
    annotations: { title: "Show icons", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    _meta: {
      ui: { resourceUri: GALLERY_URI },
      // eslint-disable-next-line @typescript-eslint/naming-convention
      "ui/resourceUri": GALLERY_URI,
    },
  },
  {
    name: TOOL_ANIMATIONS,
    title: "Search animations",
    description: `Discovers available animation ids, labels, metadata and suggested ${TOOL_GET_ANIMATIONS} calls by name, category or keywords. No CSS returned. Reuse existing discovery results for the same query.`,
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Animation name, id, category, or keyword; omit to browse all animations." },
        offset: { type: "integer", minimum: 0, default: 0, description: "Number of matches to skip for the next discovery page." },
        limit: { type: "integer", minimum: 1, description: `Number of animations to discover; defaults to ${PAGE_SIZE}.` },
      },
      additionalProperties: false,
    },
    annotations: { title: "Search animations", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: TOOL_GET_ANIMATIONS, title: "Get animations",
    description: `Retrieves CSS snippets and class names for exact animation ids returned by ${TOOL_ANIMATIONS}. No fuzzy search. Reuse previously fetched results for the same id.`,
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", minLength: 1, description: `Exact animation id returned by ${TOOL_ANIMATIONS}.` },
        names: { type: "array", minItems: 1, items: { type: "string", minLength: 1 }, description: "Exact animation ids to retrieve in one call." },
      },
      anyOf: [{ required: ["name"] }, { required: ["names"] }], additionalProperties: false,
    },
    annotations: { title: "Get animations", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: TOOL_LIST,
    title: "List icon families and categories",
    description: `Lists the enabled icon families with their icon counts and the categories each family contains. Use it to pick valid \`family\` and \`category\` values for ${TOOL_SEARCH}. Families the user has disabled are not listed.`,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "List icon families and categories", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
].filter((tool) => [TOOL_ANIMATIONS, TOOL_GET_ANIMATIONS].includes(tool.name) ? enabled.animations : enabled.icons);

const fenceFor = (snippet: string, type: SnippetType | "css") => {
  const longestRun = Math.max(0, ...(snippet.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  const languages: Record<string, string> = { svg: "svg", html: "html", tsx: "tsx", jsx: "jsx", react: "tsx", vue: "vue", css: "css" };
  return `${fence}${languages[type] ?? "text"}\n${snippet}\n${fence}`;
};

const readChoice = (value: unknown, allowed: readonly string[], label: string): string | undefined | Error => {
  if (value === undefined || value === null || value === "") return undefined;
  const match = typeof value === "string" ? allowed.find((item) => item.toLowerCase() === value.toLowerCase()) : undefined;
  return match ?? new Error(`Unknown ${label} ${JSON.stringify(value)}. Allowed values: ${allowed.join(", ")}.`);
};

const toKey = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, "");

const tableCell = (value: string) => value.replace(/[&<>|\\`*[\]]/g, (char) => `&#${char.charCodeAt(0)};`).replace(/[\r\n]/g, " ");
const nextCallTable = (rows: { name: string; nextCall: { toolName: string; arguments: object } }[]) => [
  "| name | toolName | arguments |",
  "| --- | --- | --- |",
  ...rows.map(({ name, nextCall }) => `| ${tableCell(name)} | ${tableCell(nextCall.toolName)} | ${tableCell(JSON.stringify(nextCall.arguments))} |`),
];

/** Resolves a family or category the model passed to real names. Models often guess these values, so a wrong one is ignored instead of failing the search. */
const resolveFilter = (value: unknown, allowed: readonly string[], label: string): { values: string[] | "all"; text: string; note?: string } => {
  const requested = typeof value === "string" ? value.trim() : "";
  if (!requested || requested.toLowerCase() === "all") return { values: "all", text: "all" };

  const lower = requested.toLowerCase();
  const key = toKey(requested);
  const matches =
    [allowed.filter((item) => item.toLowerCase() === lower), allowed.filter((item) => toKey(item) === key), key.length >= 3 ? allowed.filter((item) => toKey(item).includes(key)) : []].find(
      (found) => found.length
    ) ?? [];
  if (matches.length) return { values: matches, text: matches.join(" | ") };
  return { values: "all", text: "all", note: `Ignored the unknown ${label} "${requested}", because it does not exist in the catalog; searched all ${label === "family" ? "families" : "categories"} instead.` };
};

const callSearch = async (args: Record<string, unknown>) => {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) return textResult("`name` is required: pass a search query or keywords.", true);
  const offset = args.offset ?? 0;
  const limit = args.limit ?? PAGE_SIZE;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) return textResult("`offset` must be a non-negative integer.", true);
  if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1) return textResult("`limit` must be a positive integer.", true);
  const view = await catalog.getEnabledView();
  const family = resolveFilter(args.family, view.families.map((item) => item.family), "family");
  const category = resolveFilter(args.category, view.categories, "category");
  const snippetType = readChoice(args.snippetType, SNIPPET_TYPES, "snippetType");
  if (snippetType instanceof Error) return textResult(snippetType.message, true);
  const result = await catalog.discover({ name, family: family.values, category: category.values, snippetType: (snippetType ?? "name") as SnippetType, offset, limit });
  const icons = result.icons.map((icon) => ({
    ...icon,
    nextCall: {
      toolName: TOOL_GET_ICONS,
      arguments: { name: icon.name, family: icon.family, snippetType: snippetType ?? (icon.snippetTypes.includes("svg") ? "svg" : "name") },
    },
  }));
  const remaining = Math.max(0, result.totalMatches - offset - icons.length);
  return {
    ...textResult([
      ...[family.note, category.note].filter(Boolean),
      `Found ${result.totalMatches} icons. Returned ${icons.length}; ${remaining} more not shown.${remaining ? ` Next offset: ${offset + icons.length}.` : ""}`,
      ...(icons.length ? ["", ...nextCallTable(icons), ""] : []),
      ...icons.map((icon) => `${icon.name} — ${icon.label} (family: ${icon.family}; keywords: ${icon.keywords.join(", ")})`),
      result.totalMatches ? `Use exact names and families with ${TOOL_GET_ICONS} to retrieve snippets. Reuse these results for the same query.` : "No icons found. Try another query or keyword.",
    ].join("\n")),
    structuredContent: { query: name, ...result, icons, remaining },
  };
};

const callAnimations = async (args: Record<string, unknown>) => {
  if (args.name !== undefined && typeof args.name !== "string") return textResult("`name` must be a string.", true);
  const offset = args.offset === undefined ? 0 : args.offset;
  if (typeof offset !== "number" || !Number.isInteger(offset) || offset < 0) return textResult("`offset` must be a non-negative integer.", true);
  const limit = args.limit ?? PAGE_SIZE;
  if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1) return textResult("`limit` must be a positive integer.", true);
  const query = toKey((args.name as string | undefined)?.trim() ?? "");
  const animations = await readAnimations(stateFile);
  const matches = animations.filter((item) => [item.id, item.label, ...item.categories, ...item.keywords].some((value) => toKey(value).includes(query)));
  const page = matches.slice(offset, offset + limit);
  if (!page.length) return {
    ...textResult(matches.length ? `No animations at offset ${offset}; ${matches.length} matched. Use a smaller offset.` : "No animations found. Try a shorter name or another keyword."),
    structuredContent: { totalMatches: matches.length, offset, remaining: Math.max(0, matches.length - offset), animations: [] },
  };
  const remaining = Math.max(0, matches.length - offset - page.length);
  const discovered = page.map(({ id, label, categories, keywords }) => ({
    id, label, categories, keywords,
    nextCall: { toolName: TOOL_GET_ANIMATIONS, arguments: { name: id } },
  }));
  const lines = [
    `Found ${matches.length} animation(s). Returned ${page.length} (${offset + 1}-${offset + page.length}); ${remaining} more not shown.${remaining ? ` Call ${TOOL_ANIMATIONS} with offset ${offset + page.length} for the next page.` : ""}`,
    "", ...nextCallTable(discovered.map((animation) => ({ name: animation.id, nextCall: animation.nextCall }))),
  ];
  for (const animation of page) {
    lines.push("", `### ${animation.label} (id: ${animation.id})`, `Categories: ${animation.categories.join(", ") || "none"}`, `Keywords: ${animation.keywords.join(", ")}`);
  }
  lines.push(`Use exact ids with ${TOOL_GET_ANIMATIONS} to retrieve CSS. Reuse existing results for the same query.`);
  return { ...textResult(lines.join("\n")), structuredContent: { totalMatches: matches.length, offset, remaining, animations: discovered } };
};

const getExactIcon = async (args: Record<string, unknown>, snippetType: SnippetType) => {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const family = typeof args.family === "string" ? args.family.trim() : "";
  if (!name || !family) throw new Error(`Exact name and family from ${TOOL_SEARCH} are required.`);
  const view = await catalog.getEnabledView();
  if (!view.families.some((item) => item.family.toLowerCase() === family.toLowerCase())) throw new Error(`Unknown family "${family}". Use the exact family returned by ${TOOL_SEARCH}.`);
  const result = await catalog.search({ name, family, category: ALL, snippetType, offset: 0, limit: 2, exact: true });
  if (!result.icons.length) throw new Error(`Unknown icon "${name}" in family "${family}", or no ${snippetType} snippet. Use ${TOOL_SEARCH} to discover available names.`);
  if (result.totalMatches !== 1) throw new Error(`Ambiguous icon "${name}" in family "${family}". Use its exact family from ${TOOL_SEARCH}.`);
  return result.icons[0];
};

const callGetIcons = async (args: Record<string, unknown>) => {
  const items = args.items ?? [args];
  if (!Array.isArray(items) || !items.length) return textResult("`items` must contain at least one icon.", true);
  const icons = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return textResult("Each item must be an object.", true);
    const choice = readChoice(item.snippetType ?? args.snippetType, SNIPPET_TYPES, "snippetType");
    if (choice instanceof Error) return textResult(choice.message, true);
    const snippetType = (choice ?? "svg") as SnippetType;
    const icon = await getExactIcon(item, snippetType);
    icons.push({ ...icon, snippetType });
  }
  return { ...textResult(icons.map((icon) => `${icon.name} (family: ${icon.family})\n${fenceFor(icon.snippet, icon.snippetType)}`).join("\n\n")), structuredContent: { icons } };
};

const callGetAnimations = async (args: Record<string, unknown>) => {
  const names = args.names ?? [args.name];
  if (!Array.isArray(names) || !names.length || names.some((name) => typeof name !== "string" || !name.trim())) return textResult("Pass exact animation ids in `name` or `names`.", true);
  const catalogAnimations = await readAnimations(stateFile);
  const animations = [];
  for (const name of names) {
    const animation = catalogAnimations.find((item) => item.id.toLowerCase() === name.trim().toLowerCase());
    if (!animation) return textResult(`Unknown animation ${JSON.stringify(name)}. Use ${TOOL_ANIMATIONS} to discover exact ids.`, true);
    animations.push(animation);
  }
  return {
    ...textResult(animations.map((animation) => `${animation.label} (id: ${animation.id})\nApply class: ${animation.className}\n${animation.faClass ? `Font Awesome class (requires Font Awesome CSS): ${animation.faClass}\n` : ""}${fenceFor(animation.css, "css")}`).join("\n\n")),
    structuredContent: { animations },
  };
};

/** Renders exact catalog selections; discovery and snippet retrieval are separate tools. */
const callShow = async (args: Record<string, unknown>) => {
  const items = args.items ?? [args];
  if (!Array.isArray(items) || !items.length) return textResult("`items` must contain at least one selection.", true);
  let animations: Awaited<ReturnType<typeof readAnimations>> | undefined;
  const icons = [];
  for (const [index, item] of items.entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return textResult(`Item ${index + 1} must be an object.`, true);
    const icon = await getExactIcon({ ...item, family: item.family ?? args.family }, "svg");
    const animationId = item.animation === undefined ? args.animation : item.animation;
    if (animationId !== undefined && animationId !== null && typeof animationId !== "string") return textResult(`Item ${index + 1}: animation must be a string or null.`, true);
    let animation: Awaited<ReturnType<typeof readAnimations>>[number] | undefined;
    if (typeof animationId === "string" && animationId.trim()) {
      animations ??= await readAnimations(stateFile);
      animation = animations.find((entry) => entry.id.toLowerCase() === animationId.trim().toLowerCase());
      if (!animation) return textResult(`Item ${index + 1}: unknown animation ${JSON.stringify(animationId)}. Use ${TOOL_ANIMATIONS} to discover exact ids.`, true);
      if (!animation.previewCss) return textResult(`Animation "${animation.id}" cannot be previewed because its CSS does not target its animation class.`, true);
    }
    icons.push({
      name: icon.name, label: icon.label, family: icon.family, categories: icon.categories, svg: icon.snippet, details: icon.details,
      ...(animation ? { animation: { id: animation.id, label: animation.label, previewCss: animation.previewCss } } : {}),
    });
  }
  return {
    ...textResult(`Showing ${icons.length} selected icons in one gallery. Do not repeat SVG code.\n${icons.map((icon) => `${icon.name} (family: ${icon.family})${icon.animation ? ` — ${icon.animation.label}` : ""}`).join("\n")}`),
    structuredContent: { selection: true, query: "Selected icons", totalMatches: icons.length, offset: 0, remaining: 0, icons },
  };
};

const callList = async () => {
  const { families } = await catalog.getEnabledView();
  if (!families.length) return textResult("There are no enabled icon families.");
  const total = families.reduce((sum, { count }) => sum + count, 0);
  return textResult(
    [`${families.length} enabled icon families, ${total} icons. Use the family and category names exactly as written; the category \`all\` (the default) covers every category of a family.`, ...families.map(({ family, count, categories }) => `- ${family} (${count} icons): ${categories.join(", ")}`)].join("\n")
  );
};

// The family goes after an empty authority (`fontawesome-icons:///`) because family names contain spaces, which VS Code cannot carry in a URL authority.
const RESOURCE_SCHEME = "fontawesome-icons://";
const RESOURCE_ROOT = `${RESOURCE_SCHEME}/`;
const SNIPPET_MIME_TYPES: Partial<Record<SnippetType, string>> = { svg: "image/svg+xml", html: "text/html", base64: "text/plain" };

const resourceTemplates = [
  {
    uriTemplate: `${RESOURCE_ROOT}{family}/{category}.json`,
    name: "fa_icon_category",
    title: "Icons of a category",
    description: "Every icon of one category of an icon family, without the snippets. Use the category `all` for every category of the family. Autocompletes family and category.",
    mimeType: "application/json",
  },
  {
    uriTemplate: `${RESOURCE_ROOT}{family}/{category}/{iconName}.json`,
    name: "fa_icon",
    title: "Icon",
    description: "One icon with all its details and snippets. Use the category `all` to find it in any category of the family. Autocompletes family, category and icon name.",
    mimeType: "application/json",
  },
  {
    uriTemplate: `${RESOURCE_ROOT}{family}/{category}/{iconName}.{snippetType}`,
    name: "fa_icon_snippet",
    title: "Icon snippet",
    description: `The code of one icon as a file such as heart.svg or heart.tsx; the extension is the snippet type: ${SNIPPET_TYPES.join(", ")}. Autocompletes family, category, icon name and snippet type.`,
    mimeType: "text/plain",
  },
];

const promptDefinitions = [
  {
    name: PROMPT_FIND,
    title: "Find an icon",
    description: `Discovers matching icon names and metadata, then asks the model to retrieve exact snippets. Autocompletes the icon name, family and category.`,
    arguments: [
      { name: "name", description: "The icon name, or a part of it, for example `home`.", required: true },
      { name: "family", description: "The icon set to search in, or `all`.", required: false },
      { name: "category", description: "The icon category to search in, or `all`.", required: false },
      { name: "snippetType", description: `One of ${SNIPPET_TYPES.join(", ")}. Defaults to svg.`, required: false },
    ],
  },
];

const decodePart = (part: string) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

class ResourceNotFound extends Error {}

const galleryResource = {
  uri: GALLERY_URI,
  name: "fa_icon_gallery",
  title: "Icon gallery",
  description: `The view that ${TOOL_SHOW} renders in the chat.`,
  mimeType: GALLERY_MIME_TYPE,
};

const readResource = async (uri: string) => {
  if (uri === GALLERY_URI) return { contents: [{ uri, mimeType: GALLERY_MIME_TYPE, text: GALLERY_HTML, _meta: { ui: { prefersBorder: false } } }] };
  const parts = uri.startsWith(RESOURCE_SCHEME) ? uri.slice(RESOURCE_SCHEME.length).replace(/^\/+/, "").split("/").map(decodePart) : [];
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !part)) throw new ResourceNotFound(`Unknown resource: ${uri}`);
  const [family, category] = parts;
  const json = (value: unknown) => ({ contents: [{ uri, mimeType: "application/json", text: JSON.stringify(value, null, 2) }] });

  // The last part is `{category}.json`, `{iconName}.json` or `{iconName}.{snippetType}`.
  const split = (value: string) => {
    const dot = value.lastIndexOf(".");
    return dot > 0 ? { base: value.slice(0, dot), extension: value.slice(dot + 1).toLowerCase() } : { base: value, extension: "" };
  };
  if (parts.length === 2) {
    const last = split(category);
    if (last.extension !== "json") throw new ResourceNotFound(`Unknown resource: ${uri}`);
    const categoryName = last.base;
    const icons = await catalog.listCategory(family, categoryName);
    if (!icons) throw new ResourceNotFound(`Unknown or disabled family or category: ${family} / ${categoryName}`);
    return json({ family, category: categoryName, count: icons.length, icons });
  }

  const last = split(parts[2]);
  if (last.extension !== "json" && !SNIPPET_TYPES.some((item) => item === last.extension)) throw new ResourceNotFound(`Unknown resource: ${uri}`);
  const iconName = last.base;
  const snippetType = last.extension === "json" ? undefined : last.extension;
  const icon = await catalog.getIcon(family, category, iconName);
  if (!icon) throw new ResourceNotFound(`Unknown icon "${iconName}" in ${family} / ${category}, or the family is disabled.`);
  if (snippetType === undefined) return json(icon);

  const type = SNIPPET_TYPES.find((item) => item === snippetType?.toLowerCase());
  const snippet = type ? icon[type] : undefined;
  if (!type || typeof snippet !== "string" || !snippet) throw new ResourceNotFound(`Icon "${iconName}" has no "${snippetType}" snippet. Available: ${(icon.snippetTypes as string[]).join(", ")}.`);
  return { contents: [{ uri, mimeType: SNIPPET_MIME_TYPES[type] ?? "text/plain", text: snippet }] };
};

const getPrompt = async (args: Record<string, unknown>) => {
  const result = await callSearch(args);
  const text = result.content[0].text;
  const request = result.isError
    ? `I need an icon, but the lookup failed: ${text}`
    : `These icons are available in my Font Awesome catalog. Pick exact names and families, retrieve their snippets with ${TOOL_GET_ICONS}, then use those snippets unchanged.\n\n${text}`;
  return { description: "Icon lookup", messages: [{ role: "user", content: { type: "text", text: request } }] };
};

const completeArgument = async (params: Record<string, any>) => {
  const ref = params?.ref ?? {};
  const argument = params?.argument ?? {};
  const known = ref.type === "ref/prompt" ? promptDefinitions.some((prompt) => prompt.name === ref.name) : ref.type === "ref/resource" && resourceTemplates.some((template) => template.uriTemplate === ref.uri);
  if (!known || typeof argument.name !== "string") return { values: [], total: 0, hasMore: false };
  return catalog.complete(argument.name, String(argument.value ?? ""), params?.context?.arguments ?? {});
};

const handle = async ({ id, method, params }: JsonRpcRequest) => {
  const isRequest = id !== undefined && id !== null;
  const requestedVersion = params?._meta?.[META_PROTOCOL_VERSION];
  const complete = (result: object, cacheable = false) =>
    ({ resultType: "complete", ...result, ...(cacheable ? { ttlMs: 0, cacheScope: "private" } : {}), _meta: { [META_SERVER_INFO]: SERVER_INFO } });

  try {
    if (isRequest && method !== "server/discover" && !SUPPORTED_VERSIONS.includes(requestedVersion)) {
      fail(id, UNSUPPORTED_PROTOCOL_VERSION, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: requestedVersion });
      return;
    }

    switch (method) {
      case "server/discover":
        return reply(id, complete({ supportedVersions: SUPPORTED_VERSIONS, capabilities: CAPABILITIES, instructions: instructionsFor(await readEnabledTools()) }, true));
      case "subscriptions/listen": {
        if (!isRequest) return;
        const wantsTools = params?.notifications?.toolsListChanged === true;
        if (wantsTools) toolSubscriptions.add(id);
        // The subscription stays open until the client cancels it or the process ends, so there is no response.
        return send({ method: "notifications/subscriptions/acknowledged", params: { _meta: { [META_SUBSCRIPTION_ID]: id }, notifications: wantsTools ? { toolsListChanged: true } : {} } });
      }
      case "notifications/cancelled":
        if (params?.requestId !== undefined) toolSubscriptions.delete(params.requestId);
        return;
      case "ping":
        if (isRequest) reply(id, {});
        return;
      case "tools/list":
        return reply(id, complete({ tools: toolDefinitions(await readEnabledTools()) }, true));
      case "tools/call": {
        const args = (params?.arguments ?? {}) as Record<string, unknown>;
        const enabled = await readEnabledTools();
        if (([TOOL_ANIMATIONS, TOOL_GET_ANIMATIONS].includes(params?.name) && !enabled.animations) || ([TOOL_SEARCH, TOOL_GET_ICONS, TOOL_SHOW, TOOL_LIST].includes(params?.name) && !enabled.icons)) {
          return fail(id, -32602, `Tool is disabled: ${params?.name}`);
        }
        if (params?.name === TOOL_SEARCH) return reply(id, complete(await callSearch(args)));
        if (params?.name === TOOL_SHOW) return reply(id, complete(await callShow(args)));
        if (params?.name === TOOL_ANIMATIONS) return reply(id, complete(await callAnimations(args)));
        if (params?.name === TOOL_GET_ICONS) return reply(id, complete(await callGetIcons(args)));
        if (params?.name === TOOL_GET_ANIMATIONS) return reply(id, complete(await callGetAnimations(args)));
        if (params?.name === TOOL_LIST) return reply(id, complete(await callList()));
        return fail(id, -32602, `Unknown tool: ${params?.name}`);
      }
      case "resources/list":
        return reply(id, complete({ resources: [galleryResource] }, true));
      case "resources/templates/list":
        return reply(id, complete({ resourceTemplates }, true));
      case "resources/read":
        try {
          return reply(id, complete(await readResource(String(params?.uri ?? "")), true));
        } catch (error) {
          if (!(error instanceof ResourceNotFound)) throw error;
          return fail(id, -32602, error.message, { uri: params?.uri });
        }
      case "prompts/list":
        return reply(id, complete({ prompts: promptDefinitions }, true));
      case "prompts/get": {
        if (params?.name !== PROMPT_FIND) return fail(id, -32602, `Unknown prompt: ${params?.name}`);
        return reply(id, complete(await getPrompt((params?.arguments ?? {}) as Record<string, unknown>)));
      }
      case "completion/complete":
        return reply(id, complete({ completion: await completeArgument(params ?? {}) }));
      default:
        if (isRequest) fail(id, -32601, `Method not found: ${method}`);
    }
  } catch (error) {
    console.error(error);
    if (method === "tools/call") reply(id, complete(textResult(`The tool request failed: ${error instanceof Error ? error.message : String(error)}`, true)));
    else if (isRequest) fail(id, -32603, error instanceof Error ? error.message : String(error));
  }
};

let buffer = "";
process.stdin.setEncoding("utf-8");
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;
  let newline: number;
  while ((newline = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    try {
      const message = JSON.parse(line);
      const batch = Array.isArray(message);
      // An empty batch or an item that is not a request is an invalid request; the other items of a batch are still served.
      if (batch && !message.length) fail(null, -32600, "Invalid Request");
      for (const request of batch ? message : [message]) {
        if (request && typeof request === "object" && typeof request.method === "string") void handle(request);
        // Responses to requests of the server (they have no method) need no answer.
        else if (!(request && typeof request === "object" && ("result" in request || "error" in request))) fail(null, -32600, "Invalid Request");
      }
    } catch {
      fail(null, -32700, "Parse error");
    }
  }
});
process.stdin.on("end", () => process.exit(0));

// The extension rewrites the state file when the disabled families or the custom icons change, which changes the allowed family and category values.
const notifyToolsChanged = () => {
  for (const subscriptionId of toolSubscriptions) send({ method: "notifications/tools/list_changed", params: { _meta: { [META_SUBSCRIPTION_ID]: subscriptionId } } });
};

const watchStateFile = () => {
  let timer: NodeJS.Timeout | undefined;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(notifyToolsChanged, STATE_CHANGE_DELAY_MS);
  };

  // The extension replaces the file by a rename, so the folder is watched: a watch on the file itself is lost with the old file.
  try {
    const stateName = path.basename(stateFile);
    const watcher = fs.watch(path.dirname(stateFile), { persistent: false }, (_event, fileName) => {
      if (!fileName || fileName.toString() === stateName) changed();
    });
    watcher.on("error", () => {
      watcher.close();
      pollStateFile(changed);
    });
  } catch {
    pollStateFile(changed);
  }
};

/** Used when the folder cannot be watched, for example when it does not exist yet. */
const pollStateFile = (changed: () => void) =>
  fs.watchFile(stateFile, { interval: STATE_POLL_MS, persistent: false }, (current, previous) => {
    if (current.mtimeMs !== previous.mtimeMs || current.size !== previous.size) changed();
  });

watchStateFile();
