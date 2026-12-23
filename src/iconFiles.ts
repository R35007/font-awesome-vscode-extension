/**
 * The built-in icons keep their svg in `icons/<family>/<name>.svg`; the `icons/<family>/_meta.json` file next to them holds everything else.
 * This file must stay free of `vscode` imports: it is also used by the MCP server, which runs in its own process.
 */
import * as fs from "fs";
import * as path from "path";

export const ICONS_FOLDER = path.join(__dirname, "..", "icons");

/** Reading this many files at once keeps a large export from running out of file handles. */
const MAX_PARALLEL_READS = 64;

export interface SvgSource {
  name: string;
  family?: string;
  /** Icons that carry their svg (custom icons, loaded icons) are used as they are; without it the svg is read from the icons folder. */
  svg?: string;
}

const isUnsafeSegment = (segment: string) => !segment || /[\\/\0]/.test(segment) || /^\.+$/.test(segment);

/** The family of an icon set that does not name one: its folder, or its file name when it sits directly in the icons folder. */
export const getSetFamily = (setFile: string): string => {
  const folder = path.dirname(setFile);
  return folder === "." ? path.basename(setFile, ".json") : path.basename(folder);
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

/** The path of the svg file of an icon. Undefined when the family or the name could point outside the icons folder. */
export const getSvgPath = (icon: SvgSource, root = ICONS_FOLDER): string | undefined => {
  const { family, name } = icon;
  return family && name && !isUnsafeSegment(family) && !isUnsafeSegment(name) ? path.join(root, family, `${name}.svg`) : undefined;
};

/** The svg of the icon, or an empty string when it has none. */
export const readIconSvg = async (icon: SvgSource, root?: string): Promise<string> => {
  if (icon.svg !== undefined) return icon.svg;
  const file = getSvgPath(icon, root);
  if (!file) return "";
  try {
    return await fs.promises.readFile(file, "utf8");
  } catch {
    return "";
  }
};

/** The same as `readIconSvg`, for the few places that cannot wait, such as building the page. */
export const readIconSvgSync = (icon: SvgSource, root?: string): string => {
  if (icon.svg !== undefined) return icon.svg;
  const file = getSvgPath(icon, root);
  if (!file) return "";
  try {
    return fs.readFileSync(file, "utf8");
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
