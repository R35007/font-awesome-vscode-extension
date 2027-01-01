/**
 * Icon lookup used by the MCP server. It runs in its own process, so it must not import `vscode`.
 * Built-in icons are read from the icons folder; custom icons and the disabled families come from the state file the extension keeps up to date.
 */
import * as fs from "fs";
import * as path from "path";
import { SNIPPET_TYPES, SnippetType, getLabel, getSnippet as generateSnippet, hasSnippet } from "../iconSnippets";
import { readIconSvg, listIconSetFiles, getSetFamily, scanFamilyIcons, mergeIconSets, readFolderStamps, parseMetaFile, toMetaRecords, MetaRecord } from "../iconFiles";

export { SNIPPET_TYPES, SnippetType };

export const PAGE_SIZE = 5;
/** The category (or family) value that means "do not filter". */
export const ALL = "all";

export interface StateIcon {
  name: string;
  label?: string;
  family?: string;
  categories?: string[];
  [snippet: string]: unknown;
}

export interface McpState {
  version: number;
  disabledFamilies: string[];
  customIcons: StateIcon[];
}

export interface IconMatch {
  name: string;
  label: string;
  family: string;
  categories: string[];
  snippet: string;
  /** The CSS class, unicode, keywords and the snippet types the icon offers; only what the icon has. */
  details: { class?: string; unicode?: string; keywords?: string[]; snippetTypes: SnippetType[] };
}

export interface FamilyInfo {
  family: string;
  count: number;
  categories: string[];
}

export interface SearchOptions {
  name: string;
  /** One or more exact family names, or `all`. */
  family: string | string[];
  /** One or more exact category names, or `all`. */
  category: string | string[];
  snippetType: SnippetType;
  offset: number;
  /** How many icons to return. Defaults to the page size. */
  limit?: number;
  exact?: boolean;
}

export interface SearchResult {
  totalMatches: number;
  offset: number;
  icons: IconMatch[];
}

export type IconObject = Record<string, unknown>;

export interface Completion {
  values: string[];
  total: number;
  hasMore: boolean;
}

export const MAX_COMPLETIONS = 100;

interface Entry {
  file?: string;
  /** The place in the icon file; -1 for an icon that only has an svg file. */
  position: number;
  custom?: StateIcon;
  /** Where the svg file is inside the family folder, when it is not `<name>.svg`. */
  svgPath?: string;
  name: string;
  nameKey: string;
  labelKey: string;
  label: string;
  keywords: string[];
  family: string;
  categories: string[];
  /** Bit `n` is set when the icon has a usable snippet of `SNIPPET_TYPES[n]`. */
  snippets: number;
}

export interface EnabledView {
  families: FamilyInfo[];
  categories: string[];
  entries: Entry[];
}

const EMPTY_STATE: McpState = { version: 1, disabledFamilies: [], customIcons: [] };
const MAX_CACHED_FILES = 2;
const INDEX_VERSION = 6;

type CachedRow = [file: number, position: number, name: string, labelKey: string, family: number, categories: string[], snippets: number, svgPath: string | undefined, label: string, keywords: string[]];
interface CachedIndex {
  signature: string;
  files: string[];
  families: string[];
  rows: CachedRow[];
}

const toKey = (value: unknown) => String(value ?? "").toLowerCase().replace(/[\s_-]+/g, "");
const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);
const iconKey = (family: string, name: string) => `${family}\u0000${name}`;
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Snippets that the icon does not store are generated from its svg, so the family is needed for the icons that lack one. */
const withFamily = (icon: StateIcon, family: string) => (icon.family ? icon : { ...icon, family });

const getSnippet = (icon: StateIcon, type: SnippetType): string => {
  const source = icon as unknown as Parameters<typeof generateSnippet>[0];
  return generateSnippet(source, type);
};

const snippetMask = (icon: StateIcon) =>
  SNIPPET_TYPES.reduce((mask, type, index) => (hasSnippet(icon as unknown as Parameters<typeof hasSnippet>[0], type) ? mask | (1 << index) : mask), 0);

const isEmpty = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

const toIconObject = (icon: StateIcon, entry: Entry, full: boolean): IconObject => {
  const result: IconObject = { name: entry.name, label: getLabel(icon as { name: string; label?: string }), family: entry.family, categories: entry.categories };
  const fields = full ? Object.keys(icon) : ["unicode", "class", "keywords"];
  for (const field of fields) if (!(field in result) && !isEmpty(icon[field])) result[field] = icon[field];
  result.snippetTypes = SNIPPET_TYPES.filter((_, index) => entry.snippets & (1 << index));
  if (full) {
    const source = withFamily(icon, entry.family);
    for (const type of result.snippetTypes as SnippetType[]) if (!(type in result)) result[type] = getSnippet(source, type);
  }
  return result;
};

const MAX_KEYWORDS = 12;

const toDetails = (icon: StateIcon, entry: Entry): IconMatch["details"] => {
  const details: IconMatch["details"] = { snippetTypes: SNIPPET_TYPES.filter((_, index) => entry.snippets & (1 << index)) };
  if (typeof icon.class === "string" && icon.class) details.class = icon.class;
  if (typeof icon.unicode === "string" && icon.unicode) details.unicode = icon.unicode;
  const keywords = Array.isArray(icon.keywords) ? icon.keywords : typeof icon.keywords === "string" ? icon.keywords.split(/[\s,]+/) : [];
  const unique = [...new Set(keywords.map(String).filter(Boolean))].slice(0, MAX_KEYWORDS);
  if (unique.length) details.keywords = unique;
  return details;
};

const toEntry = (icon: StateIcon, fallbackFamily: string, position: number, file?: string): Entry | undefined => {
  if (!icon || typeof icon.name !== "string" || !icon.name) return undefined;
  const categories = Array.isArray(icon.categories) && icon.categories.length ? icon.categories : ["others"];
  const family = typeof icon.family === "string" && icon.family ? icon.family : fallbackFamily;
  return toEntryOf(icon, family, categories, position, file);
};

const toEntryOf = (icon: StateIcon, family: string, categories: string[], position: number, file?: string, svgPath?: string): Entry => ({
  file,
  position,
  svgPath,
  name: icon.name,
  nameKey: toKey(icon.name),
  labelKey: toKey(getLabel(icon as { name: string; label?: string })),
  label: getLabel(icon as { name: string; label?: string }),
  keywords: (Array.isArray(icon.keywords) ? icon.keywords : typeof icon.keywords === "string" ? icon.keywords.split(/[\s,]+/) : []).map(String).filter(Boolean),
  family,
  categories: categories.map((category) => String(category).toLowerCase()),
  snippets: snippetMask(withFamily(icon, family)),
});

export class IconCatalog {
  private builtIn?: Promise<Entry[]>;
  private state: McpState = EMPTY_STATE;
  private stateStamp?: string;
  private view?: EnabledView;
  private readonly files = new Map<string, StateIcon[]>();

  constructor(
    private readonly iconsFolder: string,
    private readonly stateFile: string,
    private readonly cacheFile?: string
  ) {}

  /** Identifies the icon files and folders, so the cached index is dropped as soon as one of them changes or an svg is added or removed. */
  private async readSignature(fileNames: string[]) {
    const [parts, folders] = await Promise.all([
      Promise.all(
        fileNames.map(async (fileName) => {
          const stats = await fs.promises.stat(path.join(this.iconsFolder, fileName));
          return `${fileName}:${stats.size}:${Math.round(stats.mtimeMs)}`;
        })
      ),
      readFolderStamps(this.iconsFolder),
    ]);
    return `${INDEX_VERSION}|${parts.join("|")}||${folders.join("|")}`;
  }

  private async readCachedIndex(signature: string): Promise<Entry[] | undefined> {
    if (!this.cacheFile) return undefined;
    try {
      const cache = JSON.parse(await fs.promises.readFile(this.cacheFile, "utf-8")) as CachedIndex;
      if (cache.signature !== signature) return undefined;
      return cache.rows.map(([file, position, name, labelKey, family, categories, snippets, svgPath, label, keywords]) => ({
        file: file < 0 ? undefined : cache.files[file],
        position,
        svgPath: svgPath || undefined,
        name,
        nameKey: toKey(name),
        labelKey: labelKey || toKey(name),
        label,
        keywords,
        family: cache.families[family],
        categories,
        snippets,
      }));
    } catch {
      return undefined;
    }
  }

  private async writeCachedIndex(signature: string, fileNames: string[], entries: Entry[]) {
    if (!this.cacheFile) return;
    try {
      const files = fileNames;
      const fileIndex = new Map(files.map((file, index) => [file, index]));
      const families: string[] = [];
      const familyIndex = new Map<string, number>();
      const rows = entries.map((entry): CachedRow => {
        let family = familyIndex.get(entry.family);
        if (family === undefined) familyIndex.set(entry.family, (family = families.push(entry.family) - 1));
        const row: CachedRow = [entry.file === undefined ? -1 : fileIndex.get(entry.file)!, entry.position, entry.name, entry.labelKey === entry.nameKey ? "" : entry.labelKey, family, entry.categories, entry.snippets, entry.svgPath, entry.label, entry.keywords];
        return row;
      });
      await fs.promises.mkdir(path.dirname(this.cacheFile), { recursive: true });
      const temporaryFile = `${this.cacheFile}.${process.pid}.tmp`;
      await fs.promises.writeFile(temporaryFile, JSON.stringify({ signature, files, families, rows } satisfies CachedIndex), "utf-8");
      await fs.promises.rename(temporaryFile, this.cacheFile);
    } catch (error) {
      console.error(`Could not write ${this.cacheFile}: ${errorMessage(error)}`);
    }
  }

  /** Changes whenever the extension rewrites the state file. */
  private async readStamp() {
    try {
      const stats = await fs.promises.stat(this.stateFile);
      return `${stats.mtimeMs}:${stats.size}`;
    } catch {
      return "";
    }
  }

  private async refreshState() {
    const stamp = await this.readStamp();
    if (stamp === this.stateStamp) return;

    let state = EMPTY_STATE;
    if (stamp) {
      try {
        const data = JSON.parse(await fs.promises.readFile(this.stateFile, "utf-8"));
        state = {
          version: 1,
          disabledFamilies: (Array.isArray(data?.disabledFamilies) ? data.disabledFamilies : []).filter((family: unknown): family is string => typeof family === "string"),
          customIcons: Array.isArray(data?.customIcons) ? data.customIcons : [],
        };
      } catch (error) {
        // A half written or locked file is read again on the next request; until then the last good state stays in use.
        console.error(`Could not read ${this.stateFile}: ${errorMessage(error)}`);
        return;
      }
    }
    this.state = state;
    this.stateStamp = stamp;
    this.view = undefined;
  }

  /** Reads the icon files one after the other and keeps only what searching needs, so the full icon data never stays in memory. */
  private loadBuiltIn() {
    this.builtIn ??= (async () => {
      let fileNames: string[] = [];
      try {
        fileNames = await listIconSetFiles(this.iconsFolder);
      } catch (error) {
        console.error(`Could not read ${this.iconsFolder}: ${errorMessage(error)}`);
      }

      const signature = await this.readSignature(fileNames).catch(() => undefined);
      const cached = signature ? await this.readCachedIndex(signature) : undefined;
      if (cached) return cached;

      const metaRecords: MetaRecord<StateIcon, { file: string; position: number }>[] = [];
      for (const fileName of fileNames) {
        try {
          const parsed = JSON.parse(await fs.promises.readFile(path.join(this.iconsFolder, fileName), "utf-8"));
          metaRecords.push(...toMetaRecords<StateIcon & { name: string }, { file: string; position: number }>(parsed, fileName, (position) => ({ file: fileName, position })));
        } catch (error) {
          console.error(`Could not load ${fileName}: ${errorMessage(error)}`);
        }
      }

      const scanned = await scanFamilyIcons(this.iconsFolder).catch((error) => {
        console.error(`Could not read ${this.iconsFolder}: ${errorMessage(error)}`);
        return [];
      });
      const entries = mergeIconSets(metaRecords, scanned).map(({ name, family, categories, svgPath, meta }) =>
        toEntryOf(meta?.icon ?? { name }, family, categories, meta?.ref.position ?? -1, meta?.ref.file, svgPath)
      );
      if (signature) await this.writeCachedIndex(signature, fileNames, entries);
      return entries;
    })();
    return this.builtIn;
  }

  /** The icons of the enabled families, where custom icons replace built-in icons of the same name and family. */
  async getEnabledView(): Promise<EnabledView> {
    const builtIn = await this.loadBuiltIn();
    await this.refreshState();
    if (this.view) return this.view;

    const custom = this.state.customIcons.flatMap((icon, position) => {
      const entry = toEntry(icon && typeof icon === "object" ? { ...icon, svg: icon.svg ?? "" } : icon, "others", position);
      if (entry) entry.custom = icon;
      return entry ?? [];
    });
    const disabled = new Set(this.state.disabledFamilies.map((family) => family.toLowerCase()));
    const overridden = new Set(custom.map((entry) => iconKey(entry.family, entry.name)));
    const entries = [...builtIn.filter((entry) => !overridden.has(iconKey(entry.family, entry.name))), ...custom].filter(
      (entry) => !disabled.has(entry.family.toLowerCase())
    );

    const byFamily = new Map<string, { count: number; categories: Set<string> }>();
    for (const entry of entries) {
      const info = byFamily.get(entry.family) ?? byFamily.set(entry.family, { count: 0, categories: new Set() }).get(entry.family)!;
      info.count++;
      entry.categories.forEach((category) => info.categories.add(category));
    }

    const families = [...byFamily]
      .map(([family, { count, categories }]) => ({ family, count, categories: [...categories].sort(compareText) }))
      .sort((a, b) => compareText(a.family, b.family));
    const categories = [...new Set(families.flatMap((family) => family.categories))].sort(compareText);
    return (this.view = { families, categories, entries });
  }

  private async rankEntries(options: SearchOptions) {
    const view = await this.getEnabledView();
    const query = toKey(options.name);
    const toSet = (value: string | string[]) => {
      const values = (Array.isArray(value) ? value : [value]).map((item) => item.toLowerCase());
      return values.includes("all") ? undefined : new Set(values);
    };
    const families = toSet(options.family);
    const categories = toSet(options.category);
    const bit = 1 << SNIPPET_TYPES.indexOf(options.snippetType);

    const ranked: { entry: Entry; rank: number }[] = [];
    for (const entry of view.entries) {
      if (families && !families.has(entry.family.toLowerCase())) continue;
      if (categories && !entry.categories.some((item) => categories.has(item))) continue;
      if (!(entry.snippets & bit)) continue;

      let rank = -1;
      if (options.exact) {
        if (entry.name.toLowerCase() === options.name.trim().toLowerCase()) rank = 0;
      } else if (entry.nameKey === query || entry.labelKey === query) rank = 0;
      else if (entry.nameKey.startsWith(query) || entry.labelKey.startsWith(query)) rank = 1;
      else if (entry.nameKey.includes(query) || entry.labelKey.includes(query)) rank = 2;
      else if ([...entry.keywords, ...entry.categories].some((value) => toKey(value).includes(query))) rank = 3;
      if (rank >= 0) ranked.push({ entry, rank });
    }
    ranked.sort((a, b) => a.rank - b.rank || compareText(a.entry.family, b.entry.family) || compareText(a.entry.name, b.entry.name));

    return ranked.map(({ entry }) => entry);
  }

  async discover(options: SearchOptions) {
    const ranked = await this.rankEntries(options);
    const icons = ranked.slice(options.offset, options.offset + (options.limit ?? PAGE_SIZE)).map((entry) => ({
      name: entry.name, label: entry.label, family: entry.family, categories: entry.categories, keywords: entry.keywords,
      snippetTypes: SNIPPET_TYPES.filter((_, index) => entry.snippets & (1 << index)),
    }));
    return { totalMatches: ranked.length, offset: options.offset, icons };
  }

  async search(options: SearchOptions): Promise<SearchResult> {
    const ranked = await this.rankEntries(options);
    const page = ranked.slice(options.offset, options.offset + (options.limit ?? PAGE_SIZE));
    return { totalMatches: ranked.length, offset: options.offset, icons: await this.loadIcons(page, options.snippetType) };
  }

  private async readFile(fileName: string) {
    const cached = this.files.get(fileName);
    if (cached) {
      this.files.delete(fileName);
      this.files.set(fileName, cached);
      return cached;
    }
    const { family, icons } = parseMetaFile<StateIcon>(JSON.parse(await fs.promises.readFile(path.join(this.iconsFolder, fileName), "utf-8")), getSetFamily(fileName));
    // The family is stored once per file; the icons are used with it, as if each one had its own.
    const withFamilies = icons.map((icon) => (icon && typeof icon === "object" ? { ...icon, family } : icon));
    this.files.set(fileName, withFamilies);
    while (this.files.size > MAX_CACHED_FILES) this.files.delete(this.files.keys().next().value as string);
    return withFamilies;
  }

  private async loadIcon(entry: Entry): Promise<StateIcon> {
    if (entry.custom) return entry.custom;
    if (entry.file === undefined || entry.position < 0) return { name: entry.name, family: entry.family, categories: entry.categories };
    return (await this.readFile(entry.file))[entry.position];
  }

  /** The icon with its svg: built-in icons keep it in `<family>/<name>.svg` instead of the icon file. */
  private async loadIconWithSvg(entry: Entry): Promise<StateIcon> {
    const icon = await this.loadIcon(entry);
    return entry.custom || typeof icon.svg === "string"
      ? icon
      : { ...icon, svg: await readIconSvg({ name: entry.name, family: entry.family, svgPath: entry.svgPath }, this.iconsFolder) };
  }

  /** The icons of one category of one enabled family, or of all its categories for the category `all`. A disabled or unknown family or category gives `undefined`. */
  private async findCategory(family: string, category: string) {
    const view = await this.getEnabledView();
    const info = view.families.find((item) => item.family.toLowerCase() === family.toLowerCase());
    const key = category.toLowerCase();
    if (!info) return undefined;
    if (key === ALL) return { family: info.family, category: ALL, entries: view.entries.filter((entry) => entry.family === info.family) };
    if (!info.categories.includes(key)) return undefined;
    return { family: info.family, category: key, entries: view.entries.filter((entry) => entry.family === info.family && entry.categories.includes(key)) };
  }

  /** Light icon objects (without the snippets) for every icon of the category. */
  async listCategory(family: string, category: string): Promise<IconObject[] | undefined> {
    const found = await this.findCategory(family, category);
    if (!found) return undefined;
    const icons: IconObject[] = [];
    for (const entry of found.entries) icons.push(toIconObject(await this.loadIcon(entry), entry, false));
    return icons;
  }

  /** The full icon object, including every snippet it has. */
  async getIcon(family: string, category: string, name: string): Promise<IconObject | undefined> {
    const found = await this.findCategory(family, category);
    const entry = found?.entries.find((item) => item.name.toLowerCase() === name.toLowerCase());
    return entry ? toIconObject(await this.loadIconWithSvg(entry), entry, true) : undefined;
  }

  /** Suggestions for an argument of the prompt or the resource templates; `context` holds the arguments that are already filled in. */
  async complete(argument: string, value: string, context: Record<string, string | undefined> = {}): Promise<Completion> {
    const view = await this.getEnabledView();
    const pick = (value: string | undefined) => (value && value.toLowerCase() !== "all" ? value.toLowerCase() : undefined);
    const family = view.families.find((item) => item.family.toLowerCase() === pick(context.family));
    if (pick(context.family) && !family) return { values: [], total: 0, hasMore: false };
    const category = pick(context.category);
    const iconName = context.iconName ?? context.name;

    let candidates: { value: string; keys: string[] }[] = [];
    switch (argument) {
      case "family":
        candidates = view.families.filter((item) => !category || item.categories.includes(category)).map((item) => ({ value: item.family, keys: [toKey(item.family)] }));
        break;
      case "category":
        candidates = (family ? family.categories : view.categories).map((item) => ({ value: item, keys: [toKey(item)] }));
        break;
      case "name":
      case "iconName": {
        const seen = new Set<string>();
        for (const entry of view.entries) {
          if (family && entry.family !== family.family) continue;
          if (category && !entry.categories.includes(category)) continue;
          if (seen.has(entry.name)) continue;
          seen.add(entry.name);
          candidates.push({ value: entry.name, keys: [entry.nameKey, entry.labelKey] });
        }
        break;
      }
      case "snippetType": {
        const entry = iconName ? view.entries.find((item) => (!family || item.family === family.family) && (!category || item.categories.includes(category)) && item.name.toLowerCase() === iconName.toLowerCase()) : undefined;
        candidates = SNIPPET_TYPES.filter((type) => !entry || entry.snippets & (1 << SNIPPET_TYPES.indexOf(type))).map((type) => ({ value: type, keys: [toKey(type)] }));
        break;
      }
    }

    const query = toKey(value);
    const ranked: { value: string; rank: number }[] = [];
    for (const { value: candidate, keys } of candidates) {
      const rank = keys.some((key) => key === query) ? 0 : keys.some((key) => key.startsWith(query)) ? 1 : keys.some((key) => key.includes(query)) ? 2 : -1;
      if (rank >= 0) ranked.push({ value: candidate, rank });
    }
    ranked.sort((a, b) => a.rank - b.rank || compareText(a.value, b.value));
    // `all` always comes first for the category, so it is the visible default choice.
    if (argument === "category" && ALL.startsWith(query)) ranked.unshift({ value: ALL, rank: 0 });
    return { values: ranked.slice(0, MAX_COMPLETIONS).map((item) => item.value), total: ranked.length, hasMore: ranked.length > MAX_COMPLETIONS };
  }

  private async loadIcons(entries: Entry[], type: SnippetType): Promise<IconMatch[]> {
    const icons: IconMatch[] = [];
    for (const entry of entries) {
      const icon = await this.loadIconWithSvg(entry);
      icons.push({
        name: entry.name,
        label: getLabel(icon as { name: string; label?: string }),
        family: entry.family,
        categories: Array.isArray(icon.categories) && icon.categories.length ? icon.categories.map(String) : ["others"],
        snippet: getSnippet(withFamily(icon, entry.family), type),
        details: toDetails(icon, entry),
      });
    }
    return icons;
  }
}
