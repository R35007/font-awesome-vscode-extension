import { crc32, deflateRawSync } from "zlib";
import { readIconSvg } from "./iconFiles";

export interface ZipIcon {
  name: string;
  family: string;
  svg?: string;
  categories: string[];
}

/** Makes a value safe to use as a file or folder name on every platform. */
export const toSafeFileName = (value: string, fallback = "others") =>
  value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").trim().replace(/[. ]+$/, "") || fallback;

export interface ZipEntry {
  path: string;
  icon: ZipIcon;
  category: string;
}

export interface ZipFamilySummary {
  family: string;
  count: number;
  categories: { category: string; count: number }[];
}

/** Counts the icons of the archive per family and per category. An icon stored in several categories counts once for its family. */
export const summarizeZipEntries = (entries: ZipEntry[]): ZipFamilySummary[] => {
  const families = new Map<string, { icons: Set<ZipIcon>; categories: Map<string, number> }>();
  for (const { icon, category } of entries) {
    const family = families.get(icon.family) ?? { icons: new Set<ZipIcon>(), categories: new Map<string, number>() };
    family.icons.add(icon);
    family.categories.set(category, (family.categories.get(category) ?? 0) + 1);
    families.set(icon.family, family);
  }

  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
  return [...families.entries()]
    .map(([family, { icons, categories }]) => ({
      family,
      count: icons.size,
      categories: [...categories.entries()].map(([category, count]) => ({ category, count })).sort((a, b) => byName(a.category, b.category)),
    }))
    .sort((a, b) => byName(a.family, b.family));
};

export type ZipLayout = "nested" | "unique" | "flat";

export interface ZipOptions {
  /** The active category filter: the only category folder that is created. */
  onlyCategory?: string;
  layout?: ZipLayout;
}

/**
 * Lays the icons out as `<family>/<category>/<name>.svg` (`nested`). An icon with several categories is placed in each of them,
 * unless a category filter is active: then only that category folder is created.
 * `unique` places each icon once, in its first category, and `flat` places each icon straight into its family folder.
 */
export const getZipEntries = (icons: ZipIcon[], { onlyCategory, layout = "nested" }: ZipOptions = {}): ZipEntry[] => {
  const entries: ZipEntry[] = [];
  // Paths are compared case-insensitively on Windows and macOS, so names that only differ by case are also made unique.
  const used = new Set<string>();

  for (const icon of icons) {
    // An icon that has no svg value reads it from its svg file; only an empty svg is skipped.
    if (icon.svg === "") continue;
    const categories = icon.categories?.length ? [...new Set(icon.categories)] : ["others"];
    const targets = layout === "flat" ? [""] : onlyCategory ? [onlyCategory] : layout === "unique" ? categories.slice(0, 1) : categories;
    for (const category of targets) {
      const folder = [toSafeFileName(icon.family, "icons"), category && toSafeFileName(category), toSafeFileName(icon.name, "icon")].filter(Boolean).join("/");
      let path = `${folder}.svg`;
      for (let copy = 2; used.has(path.toLowerCase()); copy++) path = `${folder}-${copy}.svg`;
      used.add(path.toLowerCase());
      entries.push({ path, icon, category });
    }
  }
  return entries;
};

/** The numbers shown in the prompt: how many icons, categories and families the entries cover. */
export const countZipTargets = (entries: ZipEntry[]) => ({
  files: entries.length,
  icons: new Set(entries.map(({ icon }) => icon)).size,
  categories: new Set(entries.map(({ category }) => category).filter(Boolean)).size,
  families: new Set(entries.map(({ icon }) => icon.family)).size,
});

const TOP_CATEGORIES = 5;

/** Formats the summary as an indented list for a dialog: every family with its top categories and a "more categories" line for the rest. */
export const formatZipSummary = (summary: ZipFamilySummary[]): string =>
  summary
    .flatMap(({ family, count, categories }) => {
      const named = categories.filter(({ category }) => category);
      const top = [...named].sort((a, b) => b.count - a.count).slice(0, TOP_CATEGORIES);
      const lines = [`${family} - ${count}`, ...top.map(({ category, count }) => `    - ${category} - ${count}`)];
      const hidden = named.length - top.length;
      if (hidden > 0) lines.push(`    - ... ${hidden} more categor${hidden === 1 ? "y" : "ies"}`);
      return lines;
    })
    .join("\n");

const UTF8_FLAG = 0x0800;
const DEFLATE = 8;
const ENTRIES_LIMIT = 0xffff;
const YIELD_EVERY = 500;

const toDosDateTime = (date: Date) => ({
  time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
  date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
});

/**
 * Zips the icons into one buffer. The full icon set has more than 65,535 files, so the ZIP64 end records are written when needed.
 * Each icon is compressed once, even when it is stored in several categories, and the event loop is released regularly.
 */
export const createIconsZip = async (entries: ZipEntry[], loadSvg: (icon: ZipIcon) => Promise<string> = readIconSvg): Promise<Buffer> => {
  const { time, date } = toDosDateTime(new Date());
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  const compressed = new Map<ZipIcon, { data: Buffer; crc: number; size: number } | undefined>();
  let offset = 0;
  let count = 0;

  for (const [index, { path, icon }] of entries.entries()) {
    if (index % YIELD_EVERY === YIELD_EVERY - 1) await new Promise((resolve) => setImmediate(resolve));

    if (!compressed.has(icon)) {
      const svg = await loadSvg(icon);
      const raw = Buffer.from(svg, "utf8");
      compressed.set(icon, svg ? { data: deflateRawSync(raw), crc: crc32(raw), size: raw.length } : undefined);
    }
    const file = compressed.get(icon);
    // An icon whose svg cannot be read is left out instead of adding an empty file.
    if (!file) continue;
    count++;

    const name = Buffer.from(path, "utf8");
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(UTF8_FLAG, 6);
    header.writeUInt16LE(DEFLATE, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(file.crc, 14);
    header.writeUInt32LE(file.data.length, 18);
    header.writeUInt32LE(file.size, 22);
    header.writeUInt16LE(name.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(DEFLATE, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(file.crc, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);

    parts.push(header, name, file.data);
    directory.push(central, name);
    offset += header.length + name.length + file.data.length;
    // The offsets are 32 bit numbers; an archive this large would need ZIP64 entries.
    if (offset > 0xffffffff) throw new Error("The icons are too large for one ZIP file.");
  }

  const directorySize = directory.reduce((sum, buffer) => sum + buffer.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Math.min(count, ENTRIES_LIMIT), 8);
  end.writeUInt16LE(Math.min(count, ENTRIES_LIMIT), 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);

  const zip64: Buffer[] = [];
  if (count >= ENTRIES_LIMIT) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(count), 24);
    record.writeBigUInt64LE(BigInt(count), 32);
    record.writeBigUInt64LE(BigInt(directorySize), 40);
    record.writeBigUInt64LE(BigInt(offset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(offset + directorySize), 8);
    locator.writeUInt32LE(1, 16);
    zip64.push(record, locator);
  }

  return Buffer.concat([...parts, ...directory, ...zip64, end]);
};
