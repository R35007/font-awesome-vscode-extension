/**
 * MCP server (stdio) that lets an LLM look up icon snippets. It is started by VS Code through the extension's MCP server definition.
 * Usage: node server.js --icons-dir <icons folder> --state-file <mcp-state.json>
 */
import * as fs from "fs";
import * as path from "path";
import { ALL, EnabledView, IconCatalog, PAGE_SIZE, SNIPPET_TYPES, SearchResult, SnippetType } from "./catalog";
import { GALLERY_HTML, GALLERY_MIME_TYPE, GALLERY_URI } from "./gallery";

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
// Servers of the 2026-07-28 revision are stateless: every request carries its protocol version in `_meta`. The earlier revisions use the `initialize` handshake. Both are served.
const MODERN_VERSIONS = ["2026-07-28"];
const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const META_PROTOCOL_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";
const META_SUBSCRIPTION_ID = "io.modelcontextprotocol/subscriptionId";
const UNSUPPORTED_PROTOCOL_VERSION = -32022;
const STATE_POLL_MS = 1000;
const STATE_CHANGE_DELAY_MS = 150;
const TOOL_SEARCH = "fa_search_icons";
const TOOL_LIST = "fa_list_icon_families_and_categories";
const TOOL_SHOW = "fa_show_icons";
const DEFAULT_SHOW = 6;
const MAX_SHOW = 48;
const PROMPT_FIND = "fa_find_icon";
const INSTRUCTIONS = [
  "Font Awesome Icons gives you the real icons of the user's Font Awesome extension catalog (Font Awesome plus Ant Design, Bootstrap, Lucide, Material, Heroicons, Tabler and many more icon sets) as ready-to-use code.",
  "",
  "WHEN: Whenever the user asks for an icon, or when you build or edit a page, component or UI that needs icons (buttons, navigation, cards, empty states, status indicators and so on), get the icon from these tools. Do not invent icon names, hand-write SVG paths or guess the component name of an icon library.",
  "",
  "HOW:",
  `1. Call ${TOOL_SEARCH} with just \`name\` (the concept as a short word, for example "heart", "arrow-down" or "user circle"). Leave \`category\` out or set it to \`all\` (the default): that searches every category of the chosen families. Pass a real category only when the user asked for that specific category, and \`family\` only when the user asked for a specific icon set. A guessed filter only hides results. If nothing is found, retry with a synonym or a shorter word, never give up after one call.`,
  `2. Set \`snippetType\` to the code you need. Call ${TOOL_LIST} only when you must choose a specific icon set or category.`,
  `3. When the user wants to SEE icons (words like "show", "see", "preview", "how does it look", "what icons are there"), call ${TOOL_SHOW} instead: it renders the icons visually in the chat. Start with the default (${DEFAULT_SHOW} icons); when the user asks for more, call it again with \`offset\` set to the number already shown, or raise \`limit\` (up to ${MAX_SHOW}) if they ask for a specific amount. Do not paste their SVG code in that case; mention the names and families, and call ${TOOL_SEARCH} once the user picks one and needs the code.`,
  "4. Pick the best match and use its snippet exactly as returned; never write an icon yourself. If the tools return nothing after several tries, say so instead of making one up.",
  "",
  "SNIPPET TYPE: svg (default) for inline markup; react, tsx or jsx in React projects; vue in Vue projects; html for plain HTML; class for icon-font class names; unicode for the glyph code point; base64 for an SVG data URI (CSS or img src); name for the icon name only. Match the project you are working in.",
  "",
  "TIPS:",
  "- When a page needs several icons, search each one, then prefer icons of one family so they look consistent; pass that family to later searches.",
  "- A call returns at most 5 icons and says how many more matched. Use `offset` to read the next page, or add a more specific `name`.",
  "- Icon families the user has disabled are never returned; do not use icons from anywhere else.",
  `- The ${PROMPT_FIND} prompt and the fontawesome-icons:// resources are for the user to browse icons; use the tools yourself.`,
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
let legacySession = false;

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
  description: "The icon name, or a part of it, for example `home`, `arrow-down` or `user circle`. Case, dashes and spaces are ignored. Only the icon name and label are searched, not keywords. Names are not listed here because there are tens of thousands.",
};

const toolDefinitions = (view: EnabledView) => [
  {
    name: TOOL_SEARCH,
    title: "Search icons",
    description: [
      "Finds icons by name in the user's Font Awesome extension catalog (Font Awesome plus Ant Design, Bootstrap, Lucide, Material, Heroicons, Tabler and many more icon sets) and returns ready-to-use snippets.",
      "Use it when building pages or components that need icons, so the code uses icons that really exist in the chosen set.",
      `Returns at most ${PAGE_SIZE} icons per call together with the total number of matches and how many are left; use \`offset\` to read the next page.`,
      `Pass only \`name\` (and \`snippetType\`) by default: it searches every category of every enabled icon set (\`${ALL}\`), so the best match is found wherever it is. Set \`family\` or \`category\` only when the user asked for one. If nothing is found, retry with a synonym or a shorter name before giving up, and never invent an icon.`,
      `Use it to get code. When the user only wants to see the icons, use ${TOOL_SHOW} instead.`,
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
          default: "svg",
          description: `The kind of snippet to return for each icon: ${SNIPPET_TYPES.map((type) => `\`${type}\` = ${SNIPPET_DESCRIPTIONS[type]}`).join("; ")}. Icons without this kind of snippet are left out.`,
        },
        offset: {
          type: "integer",
          minimum: 0,
          default: 0,
          description: `How many matches to skip, to read the next page. Use the \`nextOffset\` of the previous result (a multiple of ${PAGE_SIZE}).`,
        },
      },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { title: "Search icons", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: TOOL_SHOW,
    title: "Show icons",
    description: [
      "Shows icons to the user visually, as a gallery rendered in the chat, instead of as code.",
      `Use it whenever the user asks to show, see, preview or look at icons ("show me the heart icon", "how does it look", "what icons do you have for X"). The user then sees the real icons, so do not paste SVG code afterwards; call ${TOOL_SEARCH} when they choose one and need code.`,
      `Pass only \`name\` by default: it searches every category of every enabled icon set (\`${ALL}\`). Set \`family\` or \`category\` only when the user asked for one. Shows ${DEFAULT_SHOW} icons by default, which is enough for a first look. Set \`limit\` (up to ${MAX_SHOW}) only when the user asks for a number or for more ("show 12", "more", "all the options"); to continue after a previous call, pass \`offset\` as well. If nothing is found, retry with a synonym or a shorter name, and never draw an icon yourself.`,
      "Icon families the user has disabled are never shown.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        name: NAME_PROPERTY,
        family: FAMILY_PROPERTY,
        category: CATEGORY_PROPERTY,
        limit: { type: "integer", minimum: 1, maximum: MAX_SHOW, default: DEFAULT_SHOW, description: `How many icons to show. Leave it out to show ${DEFAULT_SHOW}; raise it only when the user asks for more or for a specific number.` },
        offset: { type: "integer", minimum: 0, default: 0, description: "How many matches to skip, to show the next ones. Use the offset mentioned in the previous result." },
      },
      required: ["name"],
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
    name: TOOL_LIST,
    title: "List icon families and categories",
    description: `Lists the enabled icon families with their icon counts and the categories each family contains. Use it to pick valid \`family\` and \`category\` values for ${TOOL_SEARCH}. Families the user has disabled are not listed.`,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "List icon families and categories", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
];

const fenceFor = (snippet: string, type: SnippetType) => {
  const longestRun = Math.max(0, ...(snippet.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  const languages: Record<string, string> = { svg: "svg", html: "html", tsx: "tsx", jsx: "jsx", react: "tsx", vue: "vue" };
  return `${fence}${languages[type] ?? "text"}\n${snippet}\n${fence}`;
};

const formatSearch = (result: SearchResult, options: { name: string; family: string; category: string; snippetType: SnippetType }) => {
  const { totalMatches, offset, icons } = result;
  const filters = `family: ${options.family}, category: ${options.category}, snippetType: ${options.snippetType}`;
  if (!icons.length) {
    return totalMatches
      ? `No icons at offset ${offset}: "${options.name}" has ${totalMatches} match${totalMatches === 1 ? "" : "es"} (${filters}). Use a smaller offset.`
      : `No icons found for "${options.name}" (${filters}). Do not draw or invent this icon. Try a shorter or different name (a synonym, the singular form, or one word of a longer name), or call ${TOOL_LIST} to see what exists.`;
  }

  const remaining = Math.max(0, totalMatches - offset - icons.length);
  const lines = [
    `Found ${totalMatches} icon${totalMatches === 1 ? "" : "s"} for "${options.name}" (${filters}). Returned ${icons.length} (${offset + 1}-${offset + icons.length}); ${remaining} more not shown.` +
      (remaining ? ` Call ${TOOL_SEARCH} again with offset ${offset + icons.length} for the next page, or narrow the search with family and category.` : ""),
  ];
  icons.forEach((icon, index) => {
    lines.push("", `### ${offset + index + 1}. ${icon.name} — ${icon.label} (family: ${icon.family}; categories: ${icon.categories.join(", ")})`, fenceFor(icon.snippet, options.snippetType));
  });
  return lines.join("\n");
};

const readChoice = (value: unknown, allowed: readonly string[], label: string): string | undefined | Error => {
  if (value === undefined || value === null || value === "") return undefined;
  const match = typeof value === "string" ? allowed.find((item) => item.toLowerCase() === value.toLowerCase()) : undefined;
  return match ?? new Error(`Unknown ${label} ${JSON.stringify(value)}. Allowed values: ${allowed.join(", ")}.`);
};

const toKey = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, "");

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

const findIcons = async (args: Record<string, unknown>, limit: number | undefined, forcedType?: SnippetType) => {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) return { error: textResult("`name` is required: pass the icon name or part of it, for example `home`.", true) };

  const view = await catalog.getEnabledView();
  const snippetType = forcedType ?? readChoice(args.snippetType, SNIPPET_TYPES, "snippetType");
  if (snippetType instanceof Error) return { error: textResult(snippetType.message, true) };

  const offset = args.offset === undefined ? 0 : Number(args.offset);
  if (!Number.isInteger(offset) || offset < 0) return { error: textResult("`offset` must be a non-negative integer.", true) };

  const family = resolveFilter(args.family, view.families.map((item) => item.family), "family");
  const category = resolveFilter(args.category, view.categories, "category");
  const notes = [family.note, category.note].filter((note): note is string => !!note);

  const run = async (familyValues: string[] | "all", categoryValues: string[] | "all", type: SnippetType) =>
    catalog.search({ name, family: familyValues, category: categoryValues, snippetType: type, offset, limit });
  let used = { family: family.text, category: category.text, snippetType: (snippetType ?? "svg") as SnippetType };
  let result = await run(family.values, category.values, used.snippetType);

  // Nothing found with the filters: widen the search step by step, so a wrongly guessed category or family never hides an icon that exists.
  if (!result.totalMatches && offset === 0) {
    if (category.values !== "all") {
      const widened = await run(family.values, "all", used.snippetType);
      if (widened.totalMatches) {
        notes.push(`No "${name}" icon in category ${category.text}, so the category filter was dropped.`);
        used = { ...used, category: "all" };
        result = widened;
      }
    }
    if (!result.totalMatches && family.values !== "all") {
      const widened = await run("all", "all", used.snippetType);
      if (widened.totalMatches) {
        notes.push(`No "${name}" icon in family ${family.text}, so the family and category filters were dropped.`);
        used = { ...used, family: "all", category: "all" };
        result = widened;
      }
    }
    if (!result.totalMatches && used.snippetType !== "svg") {
      const widened = await run("all", "all", "svg");
      if (widened.totalMatches) {
        notes.push(`No "${name}" icon has a ${used.snippetType} snippet, so svg snippets are returned instead.`);
        used = { family: "all", category: "all", snippetType: "svg" };
        result = widened;
      }
    }
  }

  return { error: undefined, name, offset, notes, used, result };
};

const callSearch = async (args: Record<string, unknown>) => {
  const found = await findIcons(args, undefined);
  if (found.error) return found.error;
  const { name, notes, used, result } = found;
  return textResult([...notes.map((note) => `Note: ${note}`), formatSearch(result, { name, ...used })].join("\n"));
};

/** Searches for icons to display in the gallery view. The icons travel as `structuredContent` for the view; the text is what the model reads. */
const callShow = async (args: Record<string, unknown>) => {
  const requested = Number(args.limit);
  const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, MAX_SHOW) : DEFAULT_SHOW;
  const found = await findIcons(args, limit, "svg");
  if (found.error) return found.error;
  const { name, offset, notes, used, result } = found;
  const { totalMatches, icons } = result;
  const noteLines = notes.map((note) => `Note: ${note}`);
  if (!icons.length) return textResult([...noteLines, formatSearch(result, { name, ...used })].join("\n"), totalMatches === 0);

  const remaining = Math.max(0, totalMatches - offset - icons.length);
  const lines = [
    ...noteLines,
    `Showing ${icons.length} of ${totalMatches} icon${totalMatches === 1 ? "" : "s"} for "${name}" to the user in a visual gallery (${offset + 1}-${offset + icons.length}); ${remaining} more not shown.` +
      (remaining ? ` Call ${TOOL_SHOW} again with offset ${offset + icons.length} to show the next ones.` : ""),
    `The user can already see the icons rendered, so do not repeat their SVG code. Refer to them by name and family. When the user picks one to use, call ${TOOL_SEARCH} with its exact name and family to get its code.`,
    ...icons.map((icon, index) => `${offset + index + 1}. ${icon.name} — ${icon.label} (family: ${icon.family}; categories: ${icon.categories.join(", ")})`),
  ];
  return {
    ...textResult(lines.join("\n")),
    structuredContent: {
      query: name,
      totalMatches,
      offset,
      remaining,
      icons: icons.map((icon) => ({ name: icon.name, label: icon.label, family: icon.family, categories: icon.categories, svg: icon.snippet, details: icon.details })),
    },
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
    description: `Looks up icons by name and returns up to ${PAGE_SIZE} matching snippets. Autocompletes the icon name, family and category.`,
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
  if (parts.length < 2 || parts.length > 4 || parts.some((part) => !part)) throw new ResourceNotFound(`Unknown resource: ${uri}`);
  const [family, category] = parts;
  const json = (value: unknown) => ({ contents: [{ uri, mimeType: "application/json", text: JSON.stringify(value, null, 2) }] });

  // The last part of a resource is a file name: `{category}.json`, `{iconName}.json` or `{iconName}.{snippetType}`. The older forms without extensions still work.
  const split = (value: string) => {
    const dot = value.lastIndexOf(".");
    return dot > 0 ? { base: value.slice(0, dot), extension: value.slice(dot + 1).toLowerCase() } : { base: value, extension: "" };
  };
  if (parts.length === 2) {
    const last = split(category);
    const categoryName = last.extension === "json" ? last.base : category;
    const icons = await catalog.listCategory(family, categoryName);
    if (!icons) throw new ResourceNotFound(`Unknown or disabled family or category: ${family} / ${categoryName}`);
    return json({ family, category: categoryName, count: icons.length, icons });
  }

  let iconName = parts[2];
  let snippetType: string | undefined = parts[3];
  if (parts.length === 3) {
    const last = split(iconName);
    if (last.extension === "json") iconName = last.base;
    else if (SNIPPET_TYPES.some((item) => item === last.extension)) [iconName, snippetType] = [last.base, last.extension];
  }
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
    : `Use the following icons from my Font Awesome extension catalog. Pick the one that fits best and use its snippet as it is.\n\n${text}`;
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
  const modern = method !== "initialize" && typeof requestedVersion === "string";
  const complete = (result: object, cacheable = false) =>
    modern ? { resultType: "complete", ...result, ...(cacheable ? { ttlMs: 0, cacheScope: "private" } : {}), _meta: { [META_SERVER_INFO]: SERVER_INFO } } : result;

  try {
    if (modern && !MODERN_VERSIONS.includes(requestedVersion)) {
      if (isRequest) fail(id, UNSUPPORTED_PROTOCOL_VERSION, "Unsupported protocol version", { supported: MODERN_VERSIONS, requested: requestedVersion });
      return;
    }

    switch (method) {
      case "initialize": {
        const requested = params?.protocolVersion;
        legacySession = true;
        return reply(id, {
          protocolVersion: LEGACY_VERSIONS.includes(requested) ? requested : LEGACY_VERSIONS[0],
          capabilities: CAPABILITIES,
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        });
      }
      case "server/discover":
        return reply(id, complete({ supportedVersions: MODERN_VERSIONS, capabilities: CAPABILITIES, instructions: INSTRUCTIONS }, true));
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
        return reply(id, complete({ tools: toolDefinitions(await catalog.getEnabledView()) }, true));
      case "tools/call": {
        const args = (params?.arguments ?? {}) as Record<string, unknown>;
        if (params?.name === TOOL_SEARCH) return reply(id, complete(await callSearch(args)));
        if (params?.name === TOOL_SHOW) return reply(id, complete(await callShow(args)));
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
          return fail(id, modern ? -32602 : -32002, error.message, { uri: params?.uri });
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
    if (method === "tools/call") reply(id, complete(textResult(`The icon lookup failed: ${error instanceof Error ? error.message : String(error)}`, true)));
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
  if (legacySession) send({ method: "notifications/tools/list_changed" });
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
