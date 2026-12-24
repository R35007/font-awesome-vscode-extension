import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { Settings } from "./Settings";
import { logger } from "./logger";
import { IconSnippet, PathDetails } from "./enum.constants.modal";
import { toLabel } from "./iconSnippets";
import { listIconSetFiles, scanFamilyIcons, mergeIconSets, syncFamilyMeta, toMetaRecords, getSvgPath, META_FILE, FamilyMetaEntry, MetaRecord } from "./iconFiles";

import * as vscode from "vscode";

const iconsFolder = path.join(__dirname, "..", "icons");

const builtInIcons = new WeakSet<object>();

/** Whether the icon comes from the icons folder of the extension (not from the custom icon sources). */
export const isBuiltInIcon = (icon: object) => builtInIcons.has(icon);

/** The svg file a custom icon was read from. It is kept here, not on the icon, so it is never sent to the page. */
const customIconFiles = new WeakMap<object, string>();

/** The svg file of an icon: the file of a built-in icon, or the file a custom icon was read from. Undefined for icons without one. */
export const getIconFile = (icon: IconSnippet): string | undefined =>
  customIconFiles.get(icon) ?? (builtInIcons.has(icon) ? getSvgPath(icon, iconsFolder) : undefined);

/** The svg files of the icons folder are the icons; `icons/<family>/_meta.json` only adds details (categories, keywords, ...) to the icons it names. */
/** Always logs the problem, and shows it to the user only when the user asked for the icons to be loaded (not at startup). */
const report = (notify: boolean, message: string) => {
  logger.error(message);
  if (notify) vscode.window.showErrorMessage(message);
};

const getBuiltInIcons = async (notify: boolean): Promise<IconSnippet[]> => {
  const files = await listIconSetFiles(iconsFolder);

  const sets = await Promise.all(
    files.map(async (file): Promise<MetaRecord<IconSnippet>[]> => {
      try {
        const parsed = JSON.parse(await fs.promises.readFile(path.join(iconsFolder, file), "utf-8"));
        return toMetaRecords<IconSnippet>(parsed, file, () => undefined);
      } catch (err: any) {
        report(notify, `Could not load icons/${file}: ${err.message}`);
        return [];
      }
    })
  );

  const scanned = await scanFamilyIcons(iconsFolder);
  return mergeIconSets(sets.flat(), scanned).map(({ name, family, categories, svgPath, meta }) => {
    const icon: IconSnippet = meta?.icon ?? { name, family, categories, keywords: [] };
    icon.family = family;
    icon.categories = categories;
    icon.keywords ??= [];
    if (svgPath) icon.svgPath = svgPath;
    builtInIcons.add(icon);
    return icon;
  });
};

/** Family names used before the built-in families were renamed. */
const legacyFamilies: Record<string, string> = {
  brands: "Font Awesome 7 - brand",
  regular: "Font Awesome 7 - regular",
  solid: "Font Awesome 7 - solid",
  light: "Font Awesome 6 - light",
};

/** Maps a stored family name to its current name, so saved favorites and filters keep working. */
export const migrateFamily = (family: string = "") => legacyFamilies[family.toLowerCase()] ?? family;

/** Whether the family is switched off in the settings. */
export const isFamilyDisabled = (family: string | undefined) => {
  const disabled = Settings.disabledIconFamilies.map(migrateFamily);
  return disabled.includes(migrateFamily(family));
};

/** Drops the icons of the disabled families. */
export const filterEnabledIcons = <T extends { family?: string }>(icons: T[]): T[] => {
  const disabled = new Set(Settings.disabledIconFamilies.map(migrateFamily));
  return disabled.size ? icons.filter((icon) => !disabled.has(migrateFamily(icon.family))) : [...icons];
};

/** Lists every family of the icons with its icon count, in the order of the family dropdown. */
export const getIconFamilies = (icons: IconSnippet[]) => {
  const counts = new Map<string, number>();
  for (const { family } of icons) if (family) counts.set(family, (counts.get(family) ?? 0) + 1);
  return [...counts]
    .map(([family, count]) => ({ family, count }))
    .sort((a, b) => a.family.localeCompare(b.family, undefined, { sensitivity: "base", numeric: true }) || (a.family < b.family ? -1 : 1));
};

export interface IconReference {
  name: string;
  family: string;
}

export const toIconReference = (icon: Partial<IconReference> | undefined): IconReference | undefined =>
  icon && typeof icon.name === "string" && icon.name && typeof icon.family === "string" ? { name: icon.name, family: migrateFamily(icon.family) } : undefined;

export const iconReferenceKey = (icon: IconReference) => `${icon.family}\u0000${icon.name}`;

/** Reads a favorites export: `{ favorites: [{ name, family }] }` or a plain list of icons. Throws when the content is not a favorites file. */
export const parseFavoritesFile = (text: string): IconReference[] => {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data?.favorites;
  if (!Array.isArray(list)) throw new Error("The file does not contain a favorites list.");
  return list.flatMap((entry) => toIconReference(entry) ?? []);
};

const distinct = (value: string[] = []) => [...new Set(value)];

const sanitizedKeywords = (keywords: string[] = []) => distinct(keywords.map(kw => kw.toLowerCase()).filter(Boolean));

const IMAGE_EXTENSIONS = new Set([".svg", ".png", ".jpg", ".jpeg"]);
const MAX_FOLDER_DEPTH = 10;

/**
 * The svg, png and jpeg files of a custom icons folder. The file name is kept as it is (the icon name is derived from it later),
 * the folder itself is the family and every folder below it is a category. Symbolic links are not followed.
 */
export const getAllSVGIcons = async (rootFolderPath: string, relative: string[] = []): Promise<PathDetails[]> => {
  if (relative.length > MAX_FOLDER_DEPTH) return [];
  const folder = path.join(rootFolderPath, ...relative);
  const entries = await fs.promises.readdir(folder, { withFileTypes: true });
  const family = path.basename(rootFolderPath) || rootFolderPath;

  const nested: Promise<PathDetails[]>[] = [];
  const files: PathDetails[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      // Same as the _meta.json scan: hidden folders (e.g. .git) are not icon folders. A folder that cannot be read is skipped.
      if (!entry.name.startsWith(".")) nested.push(getAllSVGIcons(rootFolderPath, [...relative, entry.name]).catch(() => []));
      continue;
    }
    const extension = path.extname(entry.name).toLowerCase();
    if (!entry.isFile() || !IMAGE_EXTENSIONS.has(extension)) continue;
    files.push({
      categories: relative,
      family,
      iconName: path.basename(entry.name, path.extname(entry.name)),
      extension,
      filePath: path.join(folder, entry.name),
    });
  }
  return [...files, ...(await Promise.all(nested)).flat()];
};

const getSVGTextFromSVGFile = (filePath: string): Promise<string> => fs.promises.readFile(filePath, "utf8");

const tracedImages = new Map<string, string>();

interface DecodedImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Decodes a png or a jpg (found by its first bytes, not by its extension) to RGBA pixels. */
const decodeImage = (file: Buffer): DecodedImage => {
  if (file.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
    const { PNG } = require("pngjs");
    return PNG.sync.read(file);
  }
  if (file[0] === 0xff && file[1] === 0xd8) {
    const jpeg = require("jpeg-js");
    return jpeg.decode(file, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  }
  throw new Error("the image is not a valid png or jpg file");
};

/** Traces a png / jpg into an svg. Throws a readable reason when the image cannot be converted. */
const getSVGTextFromImageFile = async (filePath: string): Promise<string> => {
  // The result is kept until the file or the fill color changes, so the image is not traced again on every refresh.
  const { mtimeMs, size } = await fs.promises.stat(filePath);
  const cacheKey = `${filePath}\u0000${mtimeMs}\u0000${size}\u0000${Settings.fillColor}`;
  const cached = tracedImages.get(cacheKey);
  if (cached) return cached;

  // The image libraries are loaded here, the first time an image is traced, and not while the extension starts.
  const { Potrace } = require("potrace");
  const bitmap = decodeImage(await fs.promises.readFile(filePath));
  const tracer = new Potrace({ color: Settings.fillColor });
  // potrace reads the decoded pixels through the small part of the Jimp image API that is rebuilt here.
  tracer._processLoadedImage({
    bitmap,
    scan: (x: number, y: number, w: number, h: number, visit: (x: number, y: number, index: number) => void) => {
      for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) visit(column, row, (row * bitmap.width + column) * 4);
    },
  });
  const svg = tracer.getSVG();
  if (!svg) throw new Error("no shape could be traced from the image");
  tracedImages.set(cacheKey, svg);
  return svg;
};

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Custom icon problems are collected while loading and reported in one message, instead of being dropped silently. */
const reportSkipped = (skipped: string[], notify: boolean) => {
  if (!skipped.length) return;
  const preview = skipped.slice(0, 5).join("; ");
  const more = skipped.length > 5 ? ` and ${skipped.length - 5} more` : "";
  const message = `Skipped ${skipped.length} custom icon${skipped.length > 1 ? "s" : ""}: ${preview}${more}`;
  logger.warn(message);
  if (notify) vscode.window.showWarningMessage(message);
};

const toMetaName = (fileName: string) => fileName.trim().replace(/\s+/g, "-").toLowerCase();

let customMetaRoot: string | undefined;

/** The folder of the extension's global storage where the `_meta.json` of custom icons folders are kept. */
export const setCustomMetaRoot = (folder: string) => { customMetaRoot = folder; };
export const getCustomMetaRoot = () => customMetaRoot;

/**
 * The folder that holds the `_meta.json` of a custom icons folder: the folder itself when it already has one or when
 * `font-awesome.settings.writeCustomIconMeta` is on, otherwise a folder of the global storage, so the user's folder is left alone.
 */
export const getCustomMetaFolder = (customFolder: string): string => {
  if (!customMetaRoot || Settings.writeCustomIconMeta || fs.existsSync(path.join(customFolder, META_FILE))) return customFolder;
  const resolved = path.resolve(customFolder);
  const hash = crypto.createHash("sha1").update(process.platform === "win32" ? resolved.toLowerCase() : resolved).digest("hex").slice(0, 8);
  const slug = (path.basename(resolved) || "icons").replace(/[^\p{L}\p{N}._-]+/gu, "-");
  return path.join(customMetaRoot, `${slug}-${hash}`);
};

interface CustomMeta {
  family?: string;
  entries: Map<string, FamilyMetaEntry>;
}

/**
 * Reads the `_meta.json` of a custom icons folder, which is one family named after the folder; its sub-folders are the categories.
 * A missing or outdated file is written to the global storage (see `getCustomMetaFolder`), and into the folder only when
 * `font-awesome.settings.writeCustomIconMeta` is on. Returns the family of the file and its entries by icon name, so the details
 * (family, categories or keywords edited by hand) are used for the icons.
 */
const syncCustomMetaFiles = async (customIconsFolderPath: string, svgIconPaths: PathDetails[]): Promise<CustomMeta> => {
  const family = path.basename(customIconsFolderPath) || customIconsFolderPath;
  const icons = svgIconPaths
    .filter(({ extension }) => extension === ".svg")
    .map(({ iconName, categories: folders }): FamilyMetaEntry => {
      const categories = distinct(folders.map(toMetaName).filter(Boolean));
      return {
        name: toMetaName(iconName),
        categories: categories.length ? categories : ["others"],
        keywords: distinct([toMetaName(iconName), family.toLowerCase(), ...categories].filter(Boolean)),
      };
    });
  const metaFolder = getCustomMetaFolder(customIconsFolderPath);
  const inGlobalStorage = metaFolder !== customIconsFolderPath;
  if (inGlobalStorage) await fs.promises.mkdir(metaFolder, { recursive: true });
  const meta = await syncFamilyMeta(metaFolder, family, icons, inGlobalStorage || Settings.writeCustomIconMeta, { path: path.resolve(customIconsFolderPath) });
  return { family: meta.family, entries: new Map(meta.icons.map((entry) => [entry.name, entry])) };
};

const getCustomIconSetsFromFolder = async (customIconsFolderPath: string, skipped: string[]): Promise<IconSnippet[]> => {
  const customIcons: IconSnippet[] = [];
  if (!fs.existsSync(customIconsFolderPath)) {
    skipped.push(`folder ${customIconsFolderPath} (not found)`);
    return customIcons;
  }
  let svgIconPaths: PathDetails[];
  let metaEntries = new Map<string, FamilyMetaEntry>();
  let metaFamily: string | undefined;
  try {
    svgIconPaths = await getAllSVGIcons(customIconsFolderPath);
    ({ family: metaFamily, entries: metaEntries } = await syncCustomMetaFiles(customIconsFolderPath, svgIconPaths).catch((err) => {
      logger.error(`Could not update the _meta.json files of ${customIconsFolderPath}`, err);
      return { family: undefined, entries: metaEntries };
    }));
  } catch (err) {
    skipped.push(`folder ${customIconsFolderPath} (${errorMessage(err)})`);
    return customIcons;
  }

  for (const { family, categories: folders, iconName, filePath, extension } of svgIconPaths) {
    try {
      const svg = extension === ".svg" ? await getSVGTextFromSVGFile(filePath) : await getSVGTextFromImageFile(filePath);
      if (!svg.trim()) throw new Error("the file is empty");

      const meta = extension === ".svg" ? metaEntries.get(toMetaName(iconName)) : undefined;
      const metaCategories = meta && Array.isArray(meta.categories) && meta.categories.length ? meta.categories.map(String) : undefined;
      const metaKeywords = meta && Array.isArray(meta.keywords) && meta.keywords.length ? meta.keywords.map(String) : undefined;

      // The name keeps the letters of the file name (any language); the label shows it as words, e.g. "Arrow Left.svg" = arrow-left / Arrow Left.
      const name = toMetaName(iconName);
      const familySlug = toMetaName(metaFamily || family) || "others";
      const folderCategories = distinct(folders.map(toMetaName).filter(Boolean));
      const customIcon: IconSnippet = {
        name,
        label: toLabel(iconName),
        svg,
        family: familySlug,
        keywords: metaKeywords ?? distinct([name, familySlug, ...folderCategories].filter(Boolean)),
        categories: metaCategories ?? (folderCategories.length ? folderCategories : ["others"]),
      };
      // An icon made from a png or jpeg has no svg file to edit.
      if (extension === ".svg") customIconFiles.set(customIcon, filePath);
      customIcons.push(customIcon);
    } catch (err) {
      skipped.push(`${path.basename(filePath)} (${errorMessage(err)})`);
    }
  }
  return customIcons;
};

/** Fills the optional fields of a custom icon. Returns undefined when it has no usable name or svg. */
const toCustomIcon = (icon: Record<string, any>): IconSnippet | undefined => {
  const name = typeof icon?.name === "string" ? icon.name.trim() : "";
  if (!name || typeof icon.svg !== "string" || !icon.svg.trim()) return undefined;

  const label = typeof icon.label === "string" && icon.label ? icon.label : toLabel(name);
  const categories: string[] = Array.isArray(icon.categories) && icon.categories.length ? icon.categories.map(String) : ["others"];
  const keywords = sanitizedKeywords([...(Array.isArray(icon.keywords) ? icon.keywords.map(String) : []), name, label, ...categories]);

  // react, tsx, jsx, html, base64 and vue are generated when the icon is copied, unless the icon gives them.
  const customIcon: IconSnippet = {
    ...icon,
    name,
    family: icon.family || "others",
    svg: icon.svg,
    categories,
    keywords,
  };
  const file = customIconFiles.get(icon);
  if (file) customIconFiles.set(customIcon, file);
  return customIcon;
};

/**
 * Removes the `_meta.json` folders of the global storage that no longer belong to a custom icons folder that exists:
 * the folder was deleted, is not a folder any more, or was removed from the settings. Files inside the user's folders are never touched.
 */
const pruneCustomMeta = async () => {
  if (!customMetaRoot) return;
  const isFolder = (folder: string) => { try { return fs.statSync(folder).isDirectory(); } catch { return false; } };
  const keep = new Set(Settings.customIconsFolderPaths.filter(isFolder).map((folder) => path.basename(getCustomMetaFolder(folder))));
  const entries = await fs.promises.readdir(customMetaRoot, { withFileTypes: true }).catch(() => []);
  await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !keep.has(entry.name))
      .map((entry) => fs.promises.rm(path.join(customMetaRoot!, entry.name), { recursive: true, force: true }))
  );
};

/** Each folder is loaded on its own, so one broken folder never hides the others. */
const getCustomIconSets = async (notify: boolean): Promise<IconSnippet[]> => {
  const skipped: string[] = [];

  const folderIcons = await Promise.all(Settings.customIconsFolderPaths.map((folder) => getCustomIconSetsFromFolder(folder, skipped)));
  await pruneCustomMeta().catch((err) => logger.error("Could not remove the _meta.json files of custom icons folders that are gone", err));
  const icons = folderIcons.flat().flatMap((icon) => {
    const customIcon = toCustomIcon(icon);
    if (!customIcon) skipped.push(`${typeof icon?.name === "string" && icon.name ? icon.name : "an icon"} (a name and an svg are required)`);
    return customIcon ? [customIcon] : [];
  });

  reportSkipped(skipped, notify);
  return icons;
};

/** Reads every icon. `notify` is false for the load at startup: problems are then only logged. */
export const getIcons = async (notify = true): Promise<IconSnippet[]> => {
  const builtInIcons = await getBuiltInIcons(notify).catch((err: any) => {
    report(notify, `Could not read the icons folder: ${err.message}`);
    return [] as IconSnippet[];
  });

  try {
    const customIcons: IconSnippet[] = await getCustomIconSets(notify);
    const icons: IconSnippet[] = [...builtInIcons, ...customIcons];
    const uniqueIcons = [...new Map(icons.map((icon) => [`${icon.family}\u0000${icon.name}`, icon])).values()];
    return uniqueIcons;
  } catch (err: any) {
    report(notify, err.message);
    return builtInIcons;
  }
};
