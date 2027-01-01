const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const root = path.resolve(__dirname, "..");
const output = esbuild.buildSync({
  entryPoints: [path.join(root, "src", "animations.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["vscode"],
  write: false,
}).outputFiles[0].text;
const loaded = { exports: {} };
new Function("require", "module", "exports", output)(
  (name) => name === "vscode" ? {} : require(name), loaded, loaded.exports
);
const { parseAnimations, toMcpAnimation } = loaded.exports;
const parsed = parseAnimations(fs.readFileSync(path.join(root, "media", "animate.json"), "utf8"));
if (parsed.problems.length) throw new Error(parsed.problems.join("\n"));
const state = {
  version: 1,
  enabledTools: { icons: true, animations: true },
  disabledFamilies: [],
  customIcons: [],
  animations: parsed.animations.map(toMcpAnimation),
};
const file = process.argv[2] || path.join(root, "out", "mcp-inspector-generated-state.json");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(state));
