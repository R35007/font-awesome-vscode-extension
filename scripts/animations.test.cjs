const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const svg = '<svg viewBox="0 0 16 16"><circle fill="currentColor" cx="8" cy="8" r="6"/></svg>';

class Memento {
  values = new Map();
  get(key, fallback) { return this.values.has(key) ? this.values.get(key) : fallback; }
  async update(key, value) { this.values.set(key, value); }
}

function fixture() {
  const messages = [];
  const errors = [];
  const files = new Map();
  const contexts = new Map();
  class FileSystemError extends Error {
    constructor(code) { super(code); this.code = code; }
  }
  const uri = (fsPath) => ({ fsPath, toString: () => fsPath });
  const vscode = {
    Uri: { file: uri, joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)) },
    FileSystemError,
    commands: { executeCommand: async (_, key, value) => contexts.set(key, value) },
    window: {
      showInformationMessage: async (message) => messages.push(message),
      showWarningMessage: async (_, ...choices) => choices.at(-1),
      showErrorMessage: async (message) => errors.push(message),
    },
    env: { clipboard: { writeText: async (value) => { vscode.copied = value; } } },
    workspace: { fs: {
      readFile: async (file) => { if (!files.has(file.fsPath)) throw new FileSystemError("FileNotFound"); return files.get(file.fsPath); },
      writeFile: async (file, data) => files.set(file.fsPath, data),
      createDirectory: async () => {},
      copy: async (from, to) => files.set(to.fsPath, files.get(from.fsPath)),
    } },
  };
  const cache = new Map();
  const stubs = {
    "iconFiles.ts": { readIconSvgSync: () => svg },
    "Settings.ts": { Settings: { showAnimations: true, showIconHover: true } },
    "logger.ts": { logger: { error: (...args) => errors.push(args), warn: (...args) => errors.push(args) } },
    "utilities.ts": {
      toIconReference: (value) => value && typeof value.name === "string" && typeof value.family === "string" ? { name: value.name, family: value.family } : undefined,
      iconReferenceKey: ({ family, name }) => `${family}\0${name}`,
      parseFavoritesFile: (text) => JSON.parse(text).favorites,
    },
  };
  function load(relative) {
    const file = path.resolve(root, relative);
    if (stubs[path.basename(file)]) return stubs[path.basename(file)];
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInThisContext(`(function(require,module,exports,__dirname){${code}\n})`, { filename: file })(
      (name) => name === "vscode" ? vscode : name.startsWith(".") ? load(path.resolve(path.dirname(file), name) + (name.endsWith(".ts") ? "" : ".ts")) : require(name),
      module, module.exports, path.dirname(file)
    );
    return module.exports;
  }
  const animations = load("src\\animations.ts");
  const LocalStorage = load("src\\LocalStorageService.ts").default;
  const Store = load("src\\IconCollectionStore.ts").default;
  const workspace = new Memento();
  const global = new Memento();
  const storage = new LocalStorage(workspace, global);
  const favorites = new Store(uri("animation-storage"), storage, "favorites", Infinity, global, "animations");
  const recent = new Store(uri("animation-storage"), storage, "recentIcons", 20, undefined, "animations");
  const items = animations.parseAnimations(fs.readFileSync(path.join(root, "media", "animate.json"), "utf8")).animations;
  const catalog = { items, get: (id) => items.find((item) => item.id === id), onDidChange: () => ({ dispose() {} }), reload() { this.reloads = (this.reloads || 0) + 1; } };
  const icons = { viewState: { iconSize: 32 }, onDidChangeViewState: () => ({ dispose() {} }), getSelectedIcon: async () => ({ name: "sample", label: "Sample", family: "test", svg }) };
  const View = load("src\\AnimationView_Sidebar\\index.ts").AnimationsView;
  const view = new View(uri(root), storage, catalog, icons, favorites, recent);
  return { animations, load, vscode, storage, workspace, global, favorites, recent, view, items, catalog, messages, errors, contexts, files, uri };
}

module.exports = { fixture, root, svg };

if (require.main === module) {
  test("keywords normalize, diagnose invalid values, and inherit without replacing explicit metadata", () => {
    const { animations } = fixture();
    const entry = { className: "", css: { ".animate-demo": { animation: "demo 1s" } }, keywords: ["Rotate", " rotate ", "", 9] };
    const defaults = animations.parseAnimations(JSON.stringify({ demo: entry }));
    assert.deepEqual(defaults.animations[0].keywords, ["rotate"]);
    assert(defaults.problems.some((problem) => problem.includes("keywords")));
    const omitted = animations.parseAnimations(JSON.stringify({ demo: { ...entry, keywords: undefined } }));
    assert.deepEqual(animations.mergeAnimations(defaults.animations, omitted)[0].keywords, ["rotate"]);
    const empty = animations.parseAnimations(JSON.stringify({ demo: { ...entry, keywords: [] } }));
    assert.deepEqual(animations.mergeAnimations(defaults.animations, empty)[0].keywords, []);
    const invalid = animations.parseAnimations(JSON.stringify({ demo: { ...entry, keywords: "rotate" } }));
    assert(invalid.problems.some((problem) => problem.includes("keywords")));
  });

  test("all catalog entries have meaningful keywords and retain previewable CSS", () => {
    const { items, animations } = fixture();
    for (const item of items) {
      assert(item.keywords.length >= 3, item.id);
      assert(animations.toPreviewCss(item), item.id);
    }
    assert(items.find(({ id }) => id === "spin").keywords.includes("rotate"));
    assert(items.find(({ id }) => id === "fade-out").keywords.includes("disappear"));
    assert(items.find(({ id }) => id === "slide-in-left").keywords.includes("west"));
  });

  test("animation collections persist separately, deduplicate, and retain at most 20 recents", async () => {
    const f = fixture();
    const iconStore = new (f.load("src\\IconCollectionStore.ts").default)(f.uri("icon-storage"), f.storage, "favorites", Infinity, f.global);
    iconStore.set([{ name: "heart", family: "solid" }]);
    f.favorites.set([{ name: "spin", family: "animations" }, { name: "spin", family: "animations" }]);
    f.recent.set(Array.from({ length: 25 }, (_, i) => ({ name: `animation-${i}`, family: "animations" })));
    await Promise.all([iconStore.flush(), f.view.flushCollections()]);
    assert.deepEqual(f.global.get("font-awesome.favoriteIcons").map(({ name }) => name), ["heart"]);
    assert.deepEqual(f.global.get("font-awesome.favoriteAnimations").map(({ name }) => name), ["spin"]);
    assert.equal(f.recent.items.length, 20);
    f.recent.set([]);
    await f.recent.init();
    assert.equal(f.recent.items.length, 20);
    await f.recent.flush();
  });

  test("only successful copies enter recents; repeat copies move to the front", async () => {
    const f = fixture();
    await f.view.copy("spin");
    await f.view.copy("fade");
    await f.view.copy("spin");
    assert.deepEqual(f.recent.items.map(({ name }) => name), ["spin", "fade"]);
    f.vscode.env.clipboard.writeText = async () => { throw new Error("Clipboard unavailable"); };
    await f.view.copy("bounce");
    await f.view.copy("missing");
    assert.deepEqual(f.recent.items.map(({ name }) => name), ["spin", "fade"]);
    assert(f.errors.length);
    await f.view.flushCollections();
  });

  test("failed collection clearing reports the write error without claiming success", async () => {
    const f = fixture();
    f.favorites.set([{ name: "spin", family: "animations" }]);
    await f.favorites.flush();
    f.global.update = async () => { throw new Error("Storage unavailable"); };
    await f.view.clearCollection(true);
    assert(f.errors.some((error) => typeof error === "string" && error.includes("Storage unavailable")));
    assert(!f.messages.some((message) => message.includes("animations cleared")));
  });

  test("playback options are independent, migrate old modes, and only pause changes copied CSS", async () => {
    for (const legacy of ["hover", "all", "pauseOnHover", "paused"]) {
      const f = fixture();
      await f.storage.setValue("animationsView.preview", legacy);
      await f.view.init();
      assert.equal(f.view.state.playAll, legacy === "all" || legacy === "pauseOnHover");
      assert.equal(f.view.state.pauseOnHover, legacy === "pauseOnHover");
      await f.view.setOption("playAll", false);
      await f.view.setOption("pauseOnHover", true);
      await f.view.copy("spin");
      assert(f.vscode.copied.includes(":hover"));
      await f.view.setOption("pauseOnHover", false);
      await f.view.setOption("playAll", true);
      await f.view.copy("spin");
      assert(!f.vscode.copied.includes(":hover"));
      await f.view.flushCollections();
    }
  });

  test("collection filters exclude one another and refresh retains all preferences", async () => {
    const f = fixture();
    await f.view.toggleCollection("showOnlyFavorites");
    await f.view.toggleCollection("showOnlyRecents");
    assert.equal(f.view.state.showOnlyFavorites, false);
    assert.equal(f.view.state.showOnlyRecents, true);
    await f.storage.setValue("animationsView.searchText", "rotate");
    await f.view.setOption("sortByFeature", false);
    await f.view.setOption("pauseOnHover", true);
    const before = f.view.state;
    f.view.refreshView();
    assert.deepEqual(f.view.state, before);
    assert.equal(f.catalog.reloads, 1);
    const card = f.view.getCards().find(({ id }) => id === "spin");
    assert(card.keywords.includes("rotate"));
    assert(card.previewCss.includes('.selected-icon-image[data-animation="spin"]'));
    assert(!card.previewCss.includes('.selected-icon-image[data-animation="fade"]'));
  });

  test("animation size persists independently, survives refresh, and rejects invalid values", async () => {
    const f = fixture();
    await f.storage.setValue("iconSize", 48);
    await f.view.setState("iconSize", 72);
    f.view.refreshView();
    assert.equal(f.view.state.iconSize, 72);
    assert.equal(f.storage.getValue("iconSize", 32), 48);
    assert.equal(f.global.get("animationsView.iconSize"), 72);
    for (const value of [-1, 151, NaN, Infinity, 4.5, "32"]) {
      await assert.rejects(f.view.setState("iconSize", value), /Invalid animation/);
    }
    assert.equal(f.view.state.iconSize, 72);
  });

  test("playback menu titles show a tick only while their independent option is enabled", async () => {
    const f = fixture();
    const { commands, menus } = require("../package.json").contributes;
    for (const [key, command, checkedCommand, context] of [
      ["playAll", "font-awesome.togglePlayAllAnimations", "font-awesome.disablePlayAllAnimations", "animationPlayAll"],
      ["pauseOnHover", "font-awesome.togglePauseAnimationsOnHover", "font-awesome.disablePauseAnimationsOnHover", "animationPauseOnHover"],
    ]) {
      const definition = commands.find((item) => item.command === command);
      const checked = commands.find((item) => item.command === checkedCommand);
      assert(!definition.title.includes("✓"));
      assert(checked.title.startsWith("✓"));
      const entries = menus["view/title"].filter((item) => item.command === command || item.command === checkedCommand);
      const visible = () => entries.filter((item) => item.when.endsWith(`!${context}`) ? !f.contexts.get(context) : f.contexts.get(context));
      assert(entries.every((item) => item.group.startsWith("a@")));
      assert.equal(visible().length, 1);
      assert.equal(visible()[0].command, command);
      await f.view.togglePlayback(key);
      assert.equal(f.contexts.get(context), true);
      assert.equal(visible().length, 1);
      assert.equal(visible()[0].command, checkedCommand);
      await f.view.setOption(key, false);
      assert.equal(f.contexts.get(context), false);
      assert.equal(visible()[0].command, command);
    }
  });
}
