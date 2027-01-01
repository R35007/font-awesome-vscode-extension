const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const test = require("node:test");
const esbuild = require("esbuild");

test("search results provide executable get calls with exact arguments", { timeout: 20000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "font-awesome-mcp-test-"));
  const iconsDir = path.join(dir, "icons");
  fs.mkdirSync(iconsDir);
  const stateFile = path.join(dir, "state.json");
  fs.writeFileSync(stateFile, JSON.stringify({
    version: 1,
    enabledTools: { icons: true, animations: true },
    disabledFamilies: ["disabled"],
    customIcons: [
      { name: "star|special", family: "first", svg: "<svg></svg>", class: "icon-star", keywords: ["star"] },
      { name: "star|special", family: "second", class: "other-star", keywords: ["star"] },
      { name: "star-hidden", family: "disabled", svg: "<svg></svg>" },
    ],
    animations: [
      { id: "bounce|in", label: "Bounce In", className: "bounce", faClass: "", categories: ["motion"], keywords: ["bounce"], css: ".bounce {}", previewCss: ".bounce {}" },
      { id: "bounce-out", label: "Bounce Out", className: "bounce-out", faClass: "", categories: ["motion"], keywords: ["bounce"], css: ".bounce-out {}", previewCss: ".bounce-out {}" },
    ],
  }));
  const server = path.join(dir, "server.cjs");
  esbuild.buildSync({ entryPoints: [path.join(__dirname, "..", "src", "mcp", "server.ts")], bundle: true, platform: "node", format: "cjs", outfile: server, logLevel: "silent" });
  const child = spawn(process.execPath, [server, "--icons-dir", iconsDir, "--state-file", stateFile], { stdio: ["pipe", "pipe", "pipe"] });
  let errors = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => { errors += chunk; });
  const pending = new Map();
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    if (pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  const exit = new Promise((resolve) => child.once("exit", resolve));
  t.after(async () => {
    child.stdin.end();
    await exit;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let id = 0;
  const call = async (name, args) => {
    const requestId = ++id;
    const response = new Promise((resolve) => pending.set(requestId, resolve));
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: requestId, method: "tools/call", params: {
      name, arguments: args, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" },
    } })}\n`);
    const message = await response;
    assert.ok(!message.error, JSON.stringify(message.error));
    assert.ok(!message.result.isError, message.result.content?.[0]?.text || errors);
    return message.result;
  };
  const execute = async ({ toolName, arguments: args }) => call(toolName, args);

  const icons = await call("fa_search_icons", { name: "star" });
  assert.equal(icons.structuredContent.totalMatches, 2);
  assert.match(icons.content[0].text, /\| name \| toolName \| arguments \|/);
  assert.match(icons.content[0].text, /\| fa_get_icons \|/);
  assert.match(icons.content[0].text, /star&#124;special/);
  for (const icon of icons.structuredContent.icons) {
    assert.deepEqual(icon.nextCall, {
      toolName: "fa_get_icons",
      arguments: { name: icon.name, family: icon.family, snippetType: icon.family === "first" ? "svg" : "name" },
    });
    const retrieved = await execute(icon.nextCall);
    assert.equal(retrieved.structuredContent.icons[0].family, icon.family);
    assert.equal(retrieved.structuredContent.icons[0].name, icon.name);
  }
  const filtered = await call("fa_search_icons", { name: "star", snippetType: "class", limit: 1, offset: 1 });
  assert.equal(filtered.structuredContent.remaining, 0);
  assert.equal(filtered.structuredContent.icons[0].nextCall.arguments.snippetType, "class");
  assert.equal((await execute(filtered.structuredContent.icons[0].nextCall)).structuredContent.icons[0].snippet, "other-star");
  assert.equal((await call("fa_search_icons", { name: "missing" })).structuredContent.icons.length, 0);

  const animations = await call("fa_search_animations", { name: "bounce", limit: 1 });
  assert.equal(animations.structuredContent.remaining, 1);
  assert.match(animations.content[0].text, /\| fa_get_animations \|/);
  assert.match(animations.content[0].text, /bounce&#124;in/);
  const animation = animations.structuredContent.animations[0];
  assert.deepEqual(animation.nextCall, { toolName: "fa_get_animations", arguments: { name: animation.id } });
  assert.equal((await execute(animation.nextCall)).structuredContent.animations[0].id, animation.id);
  const next = await call("fa_search_animations", { name: "bounce", offset: 1 });
  assert.equal((await execute(next.structuredContent.animations[0].nextCall)).structuredContent.animations[0].id, "bounce-out");
  assert.equal((await call("fa_search_animations", { name: "missing" })).structuredContent.animations.length, 0);
});
