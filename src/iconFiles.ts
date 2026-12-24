/**
 * The built-in icons keep their svg in `icons/<family>/<name>.svg`; the `icons/<family>/_meta.json` file next to them holds everything else.
 * In the published package the svg files of a family are packed into `icons/.packs/<family>.svgs` (see `scripts/pack-icons.mjs`) and read from there:
 * 56 thousand small files take far longer to install and to list than a few large ones, and they compress much better together.
 * Without the packs (when the extension runs from its sources) the loose svg files are used.
 * This file must stay free of `vscode` imports: it is also used by the MCP server, which runs in its own process.
 */
import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import { promisify } from "util";

let reportError: (message: string) => void = (message) => console.error(message);

/** This file is also used outside VS Code (the MCP server), so the extension plugs in its own log. */
export const setErrorReporter = (reporter: (message: string) => void) => {
  reportError = reporter;
};

export const ICONS_FOLDER = path.join(__dirname, "..", "icons");

/** Reading this many files at once keeps a large export from running out of file handles. */
const MAX_PARALLEL_READS = 64;

const brotliDecompress = promisify(zlib.brotliDecompress);
const PACK_FOLDER = ".packs";
/** The decompressed svgs of this many bytes at most are kept in memory, the least recently used family goes first. */
const MAX_UNPACKED_BYTES = 24 * 1024 * 1024;

/** Where each svg of a pack is, by its path in the family folder: `[offset, length]` in the unpacked bytes. */
type PackIndex = Map<string, [number, number]>;

const packIndexes = new Map<string, PackIndex | null>();
const unpacked = new Map<string, Buffer | Promise<Buffer>>();

const packFile = (root: string, family: string, extension: string) => path.join(root, PACK_FOLDER, family + extension);

const parsePackIndex = (compressed: Buffer): PackIndex => new Map((JSON.parse(zlib.brotliDecompressSync(compressed).toString("utf8")) as [string, number, number][]).map(([file, offset, length]) => [file, [offset, length]]));

/** The index of the packed svgs of a family; undefined when the family is not packed. */
const getPackIndex = async (root: string, family: string): Promise<PackIndex | undefined> => {
  const key = packFile(root, family, ".index");
  if (!packIndexes.has(key)) {
    try {
      packIndexes.set(key, parsePackIndex(await fs.promises.readFile(key)));
    } catch {
      packIndexes.set(key, null);
    }
  }
  return packIndexes.get(key) ?? undefined;
};

const getPackIndexSync = (root: string, family: string): PackIndex | undefined => {
  const key = packFile(root, family, ".index");
  if (!packIndexes.has(key)) {
    try {
      packIndexes.set(key, parsePackIndex(fs.readFileSync(key)));
    } catch {
      packIndexes.set(key, null);
    }
  }
  return packIndexes.get(key) ?? undefined;
};

const keepUnpacked = (key: string, body: Buffer) => {
  unpacked.delete(key);
  unpacked.set(key, body);
  let total = 0;
  for (const value of unpacked.values()) total += Buffer.isBuffer(value) ? value.length : 0;
  for (const [oldKey, value] of unpacked) {
    if (total <= MAX_UNPACKED_BYTES || unpacked.size <= 1) break;
    if (oldKey === key || !Buffer.isBuffer(value)) continue;
    unpacked.delete(oldKey);
    total -= value.length;
  }
};

const getUnpacked = async (root: string, family: string): Promise<Buffer> => {
  const key = packFile(root, family, ".svgs");
  const cached = unpacked.get(key);
  if (cached) {
    if (Buffer.isBuffer(cached)) keepUnpacked(key, cached);
    return cached;
  }
  const loading = fs.promises.readFile(key).then(brotliDecompress).then((body) => {
    keepUnpacked(key, body);
    return body;
  }, (error) => {
    unpacked.delete(key);
    throw error;
  });
  unpacked.set(key, loading);
  return loading;
};

const getUnpackedSync = (root: string, family: string): Buffer => {
  const key = packFile(root, family, ".svgs");
  const cached = unpacked.get(key);
  if (Buffer.isBuffer(cached)) {
    keepUnpacked(key, cached);
    return cached;
  }
  const body = zlib.brotliDecompressSync(fs.readFileSync(key));
  keepUnpacked(key, body);
  return body;
};

export interface SvgSource {
  name: string;
  family?: string;
  /** Icons that carry their svg (custom icons, loaded icons) are used as they are; without it the svg is read from the icons folder. */
  svg?: string;
  /** Where the svg file is inside the family folder, with `/` separators. Only set when it is not the default `<name>.svg`, e.g. `shapes/square.svg`. */
  svgPath?: string;
}

const isUnsafeSegment = (segment: string) => !segment || /[\\/\0]/.test(segment) || /^\.+$/.test(segment);

/** An svg file found in a family folder. */
export interface ScannedIcon {
  family: string;
  name: string;
  /** Only set when the file is not `<family>/<name>.svg`. */
  svgPath?: string;
  /** One category per level of the folders between the family folder and the file, e.g. `shapes` and `shapes-filled`. */
  folderCategories: string[];
}

const SVG_EXTENSION = /\.svg$/i;
const toCategoryPart = (folder: string) => folder.trim().toLowerCase().replace(/\s+/g, "-");

/** Lists the svg files of one folder and of its sub-folders. The paths are relative to the family folder and sorted. */
const walkSvgFiles = async (folder: string, relative: string[] = []): Promise<string[][]> => {
  const entries = await fs.promises.readdir(path.join(folder, ...relative), { withFileTypes: true });
  const files: string[][] = [];
  const nested: Promise<string[][]>[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!entry.name.startsWith(".")) nested.push(walkSvgFiles(folder, [...relative, entry.name]));
    } else if (entry.isFile() && SVG_EXTENSION.test(entry.name)) files.push([...relative, entry.name]);
  }
  return [...files, ...(await Promise.all(nested)).flat()];
};

/** The icon details file of a family folder. */
export const META_FILE = "_meta.json";

/** The details of one icon in a meta file. The family is not stored per icon: it is the `family` of the file. */
export interface FamilyMetaEntry {
  name: string;
  categories: string[];
  keywords: string[];
  [detail: string]: unknown;
}

/** The content of a meta file: the family and any other details that all its icons share, then the icons. */
export interface FamilyMeta<T = FamilyMetaEntry> {
  family: string;
  icons: T[];
  [detail: string]: unknown;
}

/**
 * Reads the content of a meta file. The file is `{ "family": "...", "icons": [...] }`; an older file that is only a list
 * of icons (each with its own `family`) is still understood and gets the fallback family.
 * `icons` keeps the order and the positions of the file, so an icon can be found again by its position.
 */
export const parseMetaFile = <T extends { name?: unknown; family?: unknown } = FamilyMetaEntry>(parsed: unknown, fallbackFamily: string): FamilyMeta<T> & { legacy: boolean } => {
  if (Array.isArray(parsed)) return { family: fallbackFamily, icons: parsed, legacy: true };
  const file = parsed as Record<string, unknown> | null;
  if (!file || typeof file !== "object" || !Array.isArray(file.icons)) throw new Error('expected an object with a "family" and a list of "icons"');
  const family = typeof file.family === "string" && file.family ? file.family : fallbackFamily;
  return { ...file, family, icons: file.icons as T[], legacy: false };
};

/** The family of an icon of a meta file: its own `family` (older files), otherwise the one of the file. */
export const getMetaIconFamily = (icon: { family?: unknown }, metaFamily: string) => (typeof icon.family === "string" && icon.family ? icon.family : metaFamily);

/** Formats a meta file: one icon per line, so the file stays small and a change shows up as one changed line in a diff. */
export const formatMetaFile = ({ icons, ...details }: FamilyMeta<object>) =>
  `{\n${Object.entries(details).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},\n`).join("")}  "icons": [\n${icons.map((icon) => `    ${JSON.stringify(icon)}`).join(",\n")}\n  ]\n}\n`;

/**
 * Keeps `<folder>/_meta.json` in step with the icons that are in the folder: it is created when it is missing, and rewritten only
 * when the icon count or the icon names of the file differ from the folder (an icon was added, removed or renamed).
 * A rewrite keeps every detail of the icons that are still there (in their order) and of the file (including its `family`),
 * drops the icons that are gone and appends the new ones, so a file that was edited by hand is not lost.
 * Nothing is written when the names match, when `write` is false (the existing file is still read), or when the file exists but cannot be parsed.
 * Returns the family and the icons of the file (`family` is the fallback for a new file); a file that cannot be written (e.g. a read-only folder) does not fail the call.
 * `extra` holds details that are set right after the `family` when the file is created or rewritten (e.g. the `path` of the icons folder the file describes).
 */
export const syncFamilyMeta = async (folder: string, family: string, icons: FamilyMetaEntry[], write = true, extra: Record<string, string> = {}): Promise<{ family: string; icons: FamilyMetaEntry[] }> => {
  const file = path.join(folder, META_FILE);
  const generated = [...new Map(icons.map((icon) => [icon.name, icon])).values()];
  generated.sort((a, b) => comparePaths(a.name, b.name));

  let existing: (FamilyMeta & { legacy: boolean }) | undefined;
  // A file that exists but cannot be read (e.g. invalid JSON while it is being edited) is never overwritten.
  let unreadable = false;
  try {
    const parsed = parseMetaFile(JSON.parse(await fs.promises.readFile(file, "utf8")), family);
    existing = { ...parsed, icons: parsed.icons.filter((entry) => entry && typeof entry.name === "string") };
  } catch (error) {
    existing = undefined;
    unreadable = (error as NodeJS.ErrnoException)?.code !== "ENOENT";
    if (unreadable) reportError(`Could not read ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }

  const known = new Map<string, FamilyMetaEntry>();
  for (const entry of existing?.icons ?? []) if (!known.has(entry.name)) known.set(entry.name, entry);
  const generatedNames = new Set(generated.map((icon) => icon.name));
  const omitFamily = ({ family: _family, ...rest }: FamilyMetaEntry) => rest as FamilyMetaEntry;
  // The icons of the file that are still in the folder keep their place and details; the new ones follow in name order.
  const entries = [
    ...[...known.values()].filter((entry) => generatedNames.has(entry.name)),
    ...generated.filter((icon) => !known.has(icon.name)),
  ].map((entry) => (existing?.legacy ? omitFamily(entry) : entry));
  const upToDate = existing !== undefined && existing.icons.length === entries.length && entries.every((entry) => known.has(entry.name));
  const fileFamily = existing?.family || family;
  if (write && !unreadable && !upToDate) {
    try {
      const { legacy: _legacy, icons: _icons, family: _family, ...details } = (existing ?? { legacy: false, icons: [] }) as Record<string, unknown> & { legacy: boolean; icons: unknown[] };
      for (const key of Object.keys(extra)) delete details[key];
      await fs.promises.writeFile(file, formatMetaFile({ family: fileFamily, ...extra, ...details, icons: entries }));
    } catch (error) {
      reportError(`Could not write ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { family: fileFamily, icons: entries };
};
const comparePaths = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One `folder:modified-time` text for the icons folder and for every folder inside it. A folder changes when a file is added to it or removed from it. */
export const readFolderStamps = async (root = ICONS_FOLDER, relative = ""): Promise<string[]> => {
  const folder = path.join(root, relative);
  const [stats, entries] = await Promise.all([fs.promises.stat(folder), fs.promises.readdir(folder, { withFileTypes: true })]);
  const nested = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => readFolderStamps(root, relative ? `${relative}/${entry.name}` : entry.name))
  );
  return [`${relative}:${Math.round(stats.mtimeMs)}`, ...nested.flat()].sort(comparePaths);
};

/**
 * Finds every svg of the icons folder: `icons/<family>/<icon>.svg`, or in sub-folders `icons/<family>/<folder>/<icon>.svg`.
 * The first svg in path order wins when a family has the same icon name in two folders.
 */
export const scanFamilyIcons = async (root = ICONS_FOLDER): Promise<ScannedIcon[]> => {
  const families = (await fs.promises.readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory() && !entry.name.startsWith("."));
  const perFamily = await Promise.all(
    families.map(async ({ name: family }) => {
      const packed = await getPackIndex(root, family);
      const files = packed ? [...packed.keys()].map((file) => file.split("/")) : await walkSvgFiles(path.join(root, family)).catch(() => [] as string[][]);
      const sorted = files.map((parts) => ({ parts, key: parts.join("/") })).sort((a, b) => comparePaths(a.key, b.key));
      const seen = new Set<string>();
      const icons: ScannedIcon[] = [];
      for (const { parts, key } of sorted) {
        const name = parts[parts.length - 1].replace(SVG_EXTENSION, "");
        if (!name || seen.has(name)) continue;
        seen.add(name);
        const folders = parts.slice(0, -1);
        const folderCategories = folders.map((_, index) => folders.slice(0, index + 1).map(toCategoryPart).join("-"));
        icons.push({ family, name, svgPath: key === `${name}.svg` ? undefined : key, folderCategories });
      }
      return icons;
    })
  );
  return perFamily.flat().sort((a, b) => comparePaths(a.family, b.family));
};

/** The icon of a meta file, and whatever the caller needs to find it again (for example its file and position). */
export interface MetaRecord<T, R = undefined> {
  icon: T;
  family: string;
  ref: R;
}

export interface MergedIcon<T, R = undefined> {
  name: string;
  family: string;
  categories: string[];
  svgPath?: string;
  /** Missing for an icon that only has an svg file. */
  meta?: MetaRecord<T, R>;
}

const iconKey = (family: string, name: string) => `${family}\u0000${name}`;

/**
 * The svg files decide which icons exist; the meta files only add details to them:
 * - an icon with an svg and a meta entry gets the categories of both,
 * - an svg without a meta entry is an icon of its folder categories, or of `others`,
 * - a meta entry without an svg is dropped, unless it carries its own svg.
 * The meta icons keep their order and come first; the icons that only have an svg follow, in path order.
 */
export const mergeIconSets = <T extends { name: string; categories?: string[]; svg?: string }, R = undefined>(
  metaRecords: MetaRecord<T, R>[],
  scanned: ScannedIcon[]
): MergedIcon<T, R>[] => {
  const files = new Map(scanned.map((icon) => [iconKey(icon.family, icon.name), icon]));
  const claimed = new Set<string>();
  const merged: MergedIcon<T, R>[] = [];

  const combine = (own: unknown, folder: string[]) => {
    const categories: string[] = [];
    const seen = new Set<string>();
    for (const category of [...(Array.isArray(own) ? own : []), ...folder]) {
      const key = String(category).toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        categories.push(String(category));
      }
    }
    return categories.length ? categories : ["others"];
  };

  for (const meta of metaRecords) {
    const key = iconKey(meta.family, meta.icon.name);
    const file = files.get(key);
    if (!file && typeof meta.icon.svg !== "string") continue;
    claimed.add(key);
    merged.push({ name: meta.icon.name, family: meta.family, categories: combine(meta.icon.categories, file?.folderCategories ?? []), svgPath: file?.svgPath, meta });
  }

  for (const file of scanned) {
    if (claimed.has(iconKey(file.family, file.name))) continue;
    merged.push({ name: file.name, family: file.family, categories: combine([], file.folderCategories), svgPath: file.svgPath });
  }
  return merged;
};

/** The family of an icon set that does not name one: its folder, or its file name when it sits directly in the icons folder. */
export const getSetFamily = (setFile: string): string => {
  const folder = path.dirname(setFile);
  return folder === "." ? path.basename(setFile, ".json") : path.basename(folder);
};

/** The usable icons of a meta file (the ones with a name), each with its family and `refOf(position in the file)`. Throws when the content is not a meta file. */
export const toMetaRecords = <T extends { name: string; family?: string }, R = undefined>(
  parsed: unknown,
  setFile: string,
  refOf: (position: number) => R
): MetaRecord<T, R>[] => {
  const { family, icons } = parseMetaFile<T>(parsed, getSetFamily(setFile));
  return icons.flatMap((icon, position) =>
    icon && typeof icon.name === "string" && icon.name ? [{ icon, family: getMetaIconFamily(icon, family), ref: refOf(position) }] : []
  );
};

/** The icon sets of the icons folder as paths relative to it: each `icons/<family>/_meta.json`, plus any `icons/<set>.json`. */
export const listIconSetFiles = async (root = ICONS_FOLDER): Promise<string[]> => {
  const isJson = (file: string) => file.toLowerCase().endsWith(".json");
  const entries = await fs.promises.readdir(root, { withFileTypes: true });
  const nested = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (folder) => (await fs.promises.readdir(path.join(root, folder.name))).filter(isJson).map((file) => path.join(folder.name, file)))
  );
  return [...entries.filter((entry) => entry.isFile() && isJson(entry.name)).map((entry) => entry.name), ...nested.flat()].sort();
};

/** The family of an icon and the path of its svg inside the family folder. Undefined when they could point outside the icons folder. */
const getSvgLocation = ({ family, name, svgPath }: SvgSource): { family: string; segments: string[] } | undefined => {
  if (!family || isUnsafeSegment(family)) return undefined;
  const segments = svgPath !== undefined ? String(svgPath).split("/") : [`${name}.svg`];
  if (svgPath === undefined && !name) return undefined;
  return segments.some(isUnsafeSegment) ? undefined : { family, segments };
};

/** The path of the svg file of an icon. Undefined when the family or the name could point outside the icons folder. */
export const getSvgPath = (icon: SvgSource, root = ICONS_FOLDER): string | undefined => {
  const location = getSvgLocation(icon);
  return location && path.join(root, location.family, ...location.segments);
};

const sliceSvg = (body: Buffer, [offset, length]: [number, number]) => body.toString("utf8", offset, offset + length);

/** The svg of the icon, or an empty string when it has none. */
export const readIconSvg = async (icon: SvgSource, root = ICONS_FOLDER): Promise<string> => {
  if (icon.svg !== undefined) return icon.svg;
  const location = getSvgLocation(icon);
  if (!location) return "";
  try {
    const entry = (await getPackIndex(root, location.family))?.get(location.segments.join("/"));
    if (entry) return sliceSvg(await getUnpacked(root, location.family), entry);
    return await fs.promises.readFile(path.join(root, location.family, ...location.segments), "utf8");
  } catch {
    return "";
  }
};

/** The same as `readIconSvg`, for the few places that cannot wait, such as building the page. */
export const readIconSvgSync = (icon: SvgSource, root = ICONS_FOLDER): string => {
  if (icon.svg !== undefined) return icon.svg;
  const location = getSvgLocation(icon);
  if (!location) return "";
  try {
    const entry = getPackIndexSync(root, location.family)?.get(location.segments.join("/"));
    if (entry) return sliceSvg(getUnpackedSync(root, location.family), entry);
    return fs.readFileSync(path.join(root, location.family, ...location.segments), "utf8");
  } catch {
    return "";
  }
};

/** A copy of the icon that carries its svg, so the icons that are kept in memory stay small. */
export const withSvg = async <T extends SvgSource>(icon: T, root?: string): Promise<T & { svg: string }> =>
  icon.svg !== undefined ? (icon as T & { svg: string }) : { ...icon, svg: await readIconSvg(icon, root) };

/** Reads the svg of many icons, a limited number at a time. The result has one svg per icon, in the same order. */
export const readIconSvgs = async (icons: SvgSource[], root?: string): Promise<string[]> => {
  const svgs: string[] = new Array(icons.length);
  let next = 0;
  const worker = async () => {
    for (let index = next++; index < icons.length; index = next++) svgs[index] = await readIconSvg(icons[index], root);
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_READS, icons.length) }, worker));
  return svgs;
};
