import * as fs from "fs";
import * as path from "path";
import { Settings } from "./Settings";
import { IconSnippet, PathDetails } from "./enum.constants.modal";
import { toLabel } from "./iconSnippets";
import { listIconSetFiles, scanFamilyIcons, scanLooseIcons, mergeIconSets, syncFamilyMeta, toMetaRecords, getSvgPath, FamilyMetaEntry, MetaRecord } from "./iconFiles";

import * as vscode from "vscode";

// This may throw an error in mac.
let potrace: any;
let jimp: any;
try {
  potrace = require("potrace");
  ({ Jimp: jimp } = require("jimp"));
} catch (err) {
  potrace = undefined;
  console.error(err);
}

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
const getBuiltInIcons = async (): Promise<IconSnippet[]> => {
  const files = await listIconSetFiles(iconsFolder);

  const sets = await Promise.all(
    files.map(async (file): Promise<MetaRecord<IconSnippet>[]> => {
      try {
        const parsed = JSON.parse(await fs.promises.readFile(path.join(iconsFolder, file), "utf-8"));
        return toMetaRecords<IconSnippet>(parsed, file, () => undefined);
      } catch (err: any) {
        vscode.window.showErrorMessage(`Could not load icons/${file}: ${err.message}`);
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

// ALPHANUMERIC CASE --> Keep only alphabets and numbers and remove all special characters
/** @example "Foo--123-Bar-@-Qux-Baz" = "Foo 123 Bar Qux Baz" */
const toAlphaNumericCase = (input: string = "") =>
  input
    .trim()
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// SPACE CASE -> Adds space before uppercase characters
/** @example "fooBarQuxBaz" = "Foo Bar Qux Baz" */
const toSpaceCase = (input: string = "") =>
  toAlphaNumericCase(input)
    .replace(/([A-Z])/g, " $1")
    .replace(/\s+/g, " ")
    .trim();

/** @example "FooBar-Qux__Baz-fooBar" = "FooBarQuxBazFooBar" */
const toPascalCase = (input: string = "") =>
  toSpaceCase(input)
    .replace(/(?:^\w|[A-Z]|\b\w)/g, (match) => match.toUpperCase())
    .replace(/\s+/g, "") // remove all spaces
    .trim();


function toComponentNameCase(name: string) {
  // Add prefix "Icon" if the string starts with a number
  if (/^\d/.test(name)) {
    name = 'Icon' + name;
  }
  return toPascalCase(name);
}

const distinct = (value: string[] = []) => [...new Set(value)];

const sanitizedKeywords = (keywords: string[] = []) => distinct(keywords.map(kw => kw.toLowerCase()).filter(Boolean));

export const getStats = (directoryPath: string, rootFolderPath: string): PathDetails | undefined => {
  if (fs.existsSync(directoryPath)) {
    const stats = fs.statSync(directoryPath);
    const extension = path.extname(directoryPath);
    const fileName = path.basename(directoryPath, extension);
    const isFile = stats.isFile();

    if (isFile) {
      const dirBaseName = path.basename(path.dirname(directoryPath));
      const customIconsBaseName = path.basename(rootFolderPath);

      const familyName = path.relative(rootFolderPath, path.dirname(directoryPath)).split(path.sep).shift()!;

      // An icon that sits directly in the custom icons folder belongs to the family named after that folder.
      const family = familyName !== ".." && familyName !== "" ? familyName : customIconsBaseName;
      const category = [dirBaseName, customIconsBaseName].includes(family) || customIconsBaseName === dirBaseName ? "" : dirBaseName;
      const iconName = fileName;
      return {
        category: toComponentNameCase(category).toLowerCase(),
        family: toComponentNameCase(family).toLowerCase(),
        iconName: toComponentNameCase(iconName),
        extension,
        filePath: directoryPath,
        isFile: stats.isFile(),
      };
    }
    return {
      filePath: directoryPath,
      isFile: stats.isFile(),
    };
  }
  return;
};

export const getAllSVGIcons = (directoryPath: string, rootFolderPath = directoryPath): PathDetails[] => {
  const stats = getStats(directoryPath, rootFolderPath);
  if (!stats) {
    return [];
  } else if (stats.isFile) {
    return [".svg", ".png", ".jpg"].includes(stats.extension!) ? [stats] : [];
  } else {
    const files = fs.readdirSync(directoryPath);
    const filesList = files.reduce((res: PathDetails[], file: string) => {
      return res.concat(getAllSVGIcons(`${directoryPath}/${file}`, rootFolderPath));
    }, []);

    return filesList;
  }
};

const getSVGTextFromSVGFile = (filePath: string): string => {
  return fs.readFileSync(filePath, "utf8");
};

/** Traces a png / jpg into an svg. Throws a readable reason when the image cannot be converted. */
const getSVGTextFromImageFile = async (filePath: string): Promise<string> => {
  if (!potrace || !jimp) throw new Error("image conversion is not available on this platform");
  // potrace@2 expects the Jimp 0.x API; jimp is overridden to a patched 1.x release, so decode here and pass the bitmap to potrace.
  const image = await jimp.read(filePath);
  const tracer = new potrace.Potrace({ color: Settings.fillColor });
  tracer._processLoadedImage(image);
  const svg = tracer.getSVG();
  if (!svg) throw new Error("no shape could be traced from the image");
  return svg;
};

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Custom icon problems are collected while loading and reported in one message, instead of being dropped silently. */
const reportSkipped = (skipped: string[]) => {
  if (!skipped.length) return;
  const preview = skipped.slice(0, 5).join("; ");
  const more = skipped.length > 5 ? ` and ${skipped.length - 5} more` : "";
  vscode.window.showWarningMessage(`Skipped ${skipped.length} custom icon${skipped.length > 1 ? "s" : ""}: ${preview}${more}`);
};

const toMetaName = (fileName: string) => fileName.trim().replace(/\s+/g, "-").toLowerCase();

const LOOSE_ICON_PREFIX = ".";

/**
 * Makes sure every top-level folder of a custom icons folder that has svgs also has a `_meta.json` that lists them
 * (see `syncFamilyMeta`: written when missing or outdated, left alone otherwise). The svgs that sit directly in the custom icons
 * folder are one more family, named after the folder, and their `_meta.json` is in the folder itself.
 * Returns the entries by `<folder>/<icon name>` (`./<icon name>` for the svgs directly in the folder)
 * so the details of the file (e.g. categories or keywords edited by hand) are used for the icons.
 */
const syncCustomMetaFiles = async (customIconsFolderPath: string): Promise<Map<string, FamilyMetaEntry>> => {
  const byIcon = new Map<string, FamilyMetaEntry>();
  const rootFamily = path.basename(customIconsFolderPath) || customIconsFolderPath;
  const scanned = [
    ...(await scanLooseIcons(customIconsFolderPath, LOOSE_ICON_PREFIX)),
    ...(await scanFamilyIcons(customIconsFolderPath)),
  ];

  const perFolder = new Map<string, FamilyMetaEntry[]>();
  for (const { family, name, folderCategories } of scanned) {
    const categories = folderCategories.length ? folderCategories : ["others"];
    const familyName = family === LOOSE_ICON_PREFIX ? rootFamily : family;
    const entry: FamilyMetaEntry = {
      name: toMetaName(name),
      categories,
      keywords: [...new Set([toMetaName(name), familyName.toLowerCase(), ...categories].filter(Boolean))],
    };
    perFolder.set(family, [...(perFolder.get(family) ?? []), entry]);
  }

  await Promise.all(
    [...perFolder].map(async ([family, icons]) => {
      const isRoot = family === LOOSE_ICON_PREFIX;
      const folder = isRoot ? customIconsFolderPath : path.join(customIconsFolderPath, family);
      const entries = await syncFamilyMeta(folder, isRoot ? rootFamily : family, icons);
      for (const entry of entries) byIcon.set(`${family}/${entry.name}`, entry);
    })
  );
  return byIcon;
};

const getCustomIconSetsFromFolder = async (customIconsFolderPath: string, skipped: string[]): Promise<IconSnippet[]> => {
  const customIcons: IconSnippet[] = [];
  if (!fs.existsSync(customIconsFolderPath)) {
    skipped.push(`folder ${customIconsFolderPath} (not found)`);
    return customIcons;
  }
  let svgIconPaths: PathDetails[];
  let metaEntries = new Map<string, FamilyMetaEntry>();
  try {
    svgIconPaths = getAllSVGIcons(customIconsFolderPath);
    metaEntries = await syncCustomMetaFiles(customIconsFolderPath).catch((err) => {
      console.error(`Could not update the _meta.json files of ${customIconsFolderPath}: ${errorMessage(err)}`);
      return metaEntries;
    });
  } catch (err) {
    skipped.push(`folder ${customIconsFolderPath} (${errorMessage(err)})`);
    return customIcons;
  }

  for (const { family, category, iconName, filePath, extension } of svgIconPaths) {
    try {
      const svg = extension === ".svg" ? getSVGTextFromSVGFile(filePath) : await getSVGTextFromImageFile(filePath);
      if (!svg.trim()) throw new Error("the file is empty");

      const [topFolder, ...rest] = path.relative(customIconsFolderPath, filePath).split(path.sep);
      const metaKey = `${rest.length ? topFolder : LOOSE_ICON_PREFIX}/${toMetaName(path.basename(filePath, extension))}`;
      const meta = extension === ".svg" ? metaEntries.get(metaKey) : undefined;
      const metaCategories = meta && Array.isArray(meta.categories) && meta.categories.length ? meta.categories.map(String) : undefined;
      const metaKeywords = meta && Array.isArray(meta.keywords) && meta.keywords.length ? meta.keywords.map(String) : undefined;

      const customIcon: IconSnippet = {
        name: iconName!.replace(/\s/g, "-").toLowerCase(),
        label: iconName!,
        svg,
        family: family || "others",
        keywords:
          metaKeywords ?? ([iconName, family, category].filter(Boolean).map((kw) => kw?.replace(/\s/g, "-").toLowerCase()) as string[]),
        categories:
          metaCategories ?? ([category || "others"].filter(Boolean).map((kw) => kw?.replace(/\s/g, "-").toLowerCase()) as string[]),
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

const getCustomIconsFromArchive = (archivePath: string, skipped: string[]): Record<string, any>[] => {
  try {
    const archive = JSON.parse(fs.readFileSync(archivePath, "utf-8"));
    if (!Array.isArray(archive)) throw new Error("expected a list of icons");
    return archive;
  } catch (err) {
    skipped.push(`archive ${archivePath} (${errorMessage(err)})`);
    return [];
  }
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

/** Each source (settings object, folders, archives) is loaded on its own, so one broken source never hides the others. */
const getCustomIconSets = async (): Promise<IconSnippet[]> => {
  const skipped: string[] = [];

  const folderIcons = await Promise.all(Settings.customIconsFolderPaths.map((folder) => getCustomIconSetsFromFolder(folder, skipped)));
  const archiveIcons = Settings.customIconsArchivePaths.map((archivePath) => getCustomIconsFromArchive(archivePath, skipped));

  const icons = [Settings.customIcons, ...folderIcons, ...archiveIcons].flat().flatMap((icon) => {
    const customIcon = toCustomIcon(icon);
    if (!customIcon) skipped.push(`${typeof icon?.name === "string" && icon.name ? icon.name : "an icon"} (a name and an svg are required)`);
    return customIcon ? [customIcon] : [];
  });

  reportSkipped(skipped);
  return icons;
};

export const getIcons = async (): Promise<IconSnippet[]> => {
  const builtInIcons = await getBuiltInIcons().catch((err: any) => {
    vscode.window.showErrorMessage(`Could not read the icons folder: ${err.message}`);
    return [] as IconSnippet[];
  });

  try {
    const customIcons: IconSnippet[] = await getCustomIconSets();
    const icons: IconSnippet[] = [...builtInIcons, ...customIcons];
    const uniqueIcons = [...new Map(icons.map((icon) => [`${icon.name}-${icon.family}`, icon])).values()];
    return uniqueIcons;
  } catch (err: any) {
    vscode.window.showErrorMessage(err.message);
    return builtInIcons;
  }
};
