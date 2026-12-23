// Bundles the extension and its MCP server into single files, so no `node_modules` has to be packaged, and packs the icons (not with `--dev`).
// Usage: `node scripts/build.mjs [--watch] [--dev]` (`--dev` keeps the code readable and writes source maps).
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { packIcons, removePacks } from "./pack-icons.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const watch = process.argv.includes("--watch");
const dev = watch || process.argv.includes("--dev");

/** @type {import("esbuild").BuildOptions} */
const options = {
  absWorkingDir: root,
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  external: ["vscode"],
  minify: !dev,
  sourcemap: dev,
  legalComments: "none",
  logLevel: "info",
  // potrace requires jimp for its own image reading, which the extension does not use (the image is decoded by pngjs / jpeg-js).
  alias: { jimp: resolve(root, "scripts", "jimp-stub.js") },
  entryPoints: { extension: "src/extension.ts", "mcp/server": "src/mcp/server.ts" },
  outdir: "out",
};

mkdirSync(resolve(root, "out"), { recursive: true });
copyFileSync(resolve(root, "node_modules/@resvg/resvg-wasm/index_bg.wasm"), resolve(root, "out/resvg.wasm"));

// The packed icons are only made for a package: while developing, the loose svg files are used, so a changed svg shows up at once.
if (dev) removePacks(resolve(root, "icons"));
else {
  const { files, packed } = packIcons(resolve(root, "icons"));
  console.log(`  icons/.packs  ${files} svg files packed into ${(packed / 1024 / 1024).toFixed(1)}MB`);
}

if (watch) {
  await (await esbuild.context(options)).watch();
} else {
  await esbuild.build(options);
}
