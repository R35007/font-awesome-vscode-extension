// Packs the svg files of every family of `icons/` into `icons/.packs/<family>.svgs` (and `<family>.index`), which `src/iconFiles.ts` reads.
// Many small files make the package slow to install and large; a family compressed as one block is about a third of its size.
// A pack is made of two files so the list of icons can be read without unpacking the svgs:
// - `<family>.index`: brotli compressed JSON, a list of `[path of the svg in the family folder, offset, length]`.
// - `<family>.svgs`: the brotli compressed svg files one after the other.
import { constants, brotliCompressSync } from "node:zlib";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const PACK_FOLDER = ".packs";

const compress = (data) =>
  brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } });

const listSvgs = (folder, relative = []) =>
  readdirSync(join(folder, ...relative), { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return entry.name.startsWith(".") ? [] : listSvgs(folder, [...relative, entry.name]);
    return entry.isFile() && /\.svg$/i.test(entry.name) ? [[...relative, entry.name]] : [];
  });

/** Removes the packs, so the loose svg files are used again. */
export const removePacks = (iconsFolder) => rmSync(join(iconsFolder, PACK_FOLDER), { recursive: true, force: true });

export const packIcons = (iconsFolder) => {
  removePacks(iconsFolder);
  mkdirSync(join(iconsFolder, PACK_FOLDER), { recursive: true });
  let files = 0;
  let packed = 0;
  for (const family of readdirSync(iconsFolder, { withFileTypes: true })) {
    if (!family.isDirectory() || family.name.startsWith(".")) continue;
    const folder = join(iconsFolder, family.name);
    const paths = listSvgs(folder)
      .map((parts) => parts.join("/"))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (!paths.length) continue;

    const chunks = paths.map((file) => readFileSync(join(folder, ...file.split("/"))));
    const index = [];
    let offset = 0;
    chunks.forEach((chunk, position) => {
      index.push([paths[position], offset, chunk.length]);
      offset += chunk.length;
    });
    writeFileSync(join(iconsFolder, PACK_FOLDER, `${family.name}.index`), compress(Buffer.from(JSON.stringify(index))));
    const body = compress(Buffer.concat(chunks));
    writeFileSync(join(iconsFolder, PACK_FOLDER, `${family.name}.svgs`), body);
    files += paths.length;
    packed += body.length;
  }
  return { files, packed };
};
