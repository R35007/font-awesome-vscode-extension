const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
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
    EventEmitter: class { event() {} fire() {} },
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
    "iconFiles.ts": { readIconSvgSync: () => svg, withSvg: async (icon) => ({ ...icon, svg }) },
    "Settings.ts": { Settings: { preferReducedMotion: false, showIconHover: true, displayControls: () => ({ layout: true, invert: true, wholeWord: true, extra: true }) } },
    "logger.ts": { logger: { error: (...args) => errors.push(args), warn: (...args) => errors.push(args) } },
    "utilities.ts": {
      filterEnabledIcons: (icons) => icons,
      isFamilyDisabled: () => false,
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
  const favorites = new Store(uri("animation-storage"), "favorites", Infinity, global, "animations");
  const recent = new Store(uri("animation-storage"), "recentIcons", 20, undefined, "animations");
  const items = animations.parseAnimations(fs.readFileSync(path.join(root, "media", "animate.json"), "utf8")).animations;
  const catalog = { items, get: (id) => items.find((item) => item.id === id), onDidChange: () => ({ dispose() {} }), reload() { this.reloads = (this.reloads || 0) + 1; } };
  const icons = { viewState: { iconSize: 32 }, onDidChangeViewState: () => ({ dispose() {} }), getSelectedIcon: async () => ({ name: "sample", label: "Sample", family: "test", svg }), updateAnimationFavorites(value) { this.animationFavorites = value; }, syncSelectedAnimation() {} };
  const View = load("src\\AnimationView_Sidebar\\index.ts").AnimationsView;
  const view = new View(uri(root), storage, catalog, icons, favorites, recent);
  return { animations, load, vscode, storage, workspace, global, favorites, recent, view, icons, items, catalog, messages, errors, contexts, files, uri, stubs };
}

module.exports = { fixture, root, svg };

if (require.main === module) {
  test("display controls move independently and respect the name visibility preference", () => {
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "toolbar.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: () => ({}) });
    const select = { parentElement: {} };
    const invert = {}, wholeWord = {}, extra = {};
    const row = {}, mode = { parentElement: row }, snippetType = { parentElement: {} }, slider = { parentElement: {} };
    for (const [shown, rowHidden] of [
      [{ mode: false, snippet: true, size: true }, false],
      [{ mode: true, snippet: false, size: false }, false],
      [{ mode: false, snippet: false, size: false }, true],
    ]) {
      output.exports.showDisplayControls(select, invert, wholeWord, extra, true, { layout: true, invert: true, wholeWord: true, extra: true, ...shown }, { mode, snippetType, slider });
      assert.deepEqual([mode.hidden, snippetType.parentElement.hidden, slider.parentElement.hidden, row.hidden],
        [!shown.mode, !shown.snippet, !shown.size, rowHidden]);
    }
    for (const [names, visibility, expected] of [
      [true, { layout: true, invert: true, wholeWord: true, extra: true }, [false, false, false, false]],
      [true, { layout: false, invert: true, wholeWord: false, extra: true }, [true, false, true, false]],
      [true, { layout: true, invert: false, wholeWord: true, extra: false }, [false, true, false, true]],
      [false, { layout: true, invert: true, wholeWord: true, extra: true }, [true, false, false, false]],
    ]) {
      output.exports.showDisplayControls(select, invert, wholeWord, extra, names, visibility, { mode, snippetType, slider });
      assert.deepEqual([select.parentElement.hidden, invert.hidden, wholeWord.hidden, extra.hidden], expected);
    }
  });

  test("a title layout selection updates the picker and cards without reposting state", () => {
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "toolbar.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports,
      require: (name) => name === "./cardList.js" ? { canAnimate: () => false } : { enhanceSelect() {} },
    });
    const classes = new Set(["icons-list--compact"]);
    const select = {
      options: [], dataset: {}, parentElement: {},
      addEventListener(type, handler) { this[type] = handler; },
    };
    const anchors = [];
    const cardList = {
      list: { classList: { remove: (...names) => names.forEach((name) => classes.delete(name)), add: (name) => classes.add(name) } },
      captureLayoutAnchor: () => "anchor",
      syncLayout: (anchor) => anchors.push(anchor),
      animateLayout: (apply) => apply(),
    };
    const posted = [];
    const setView = output.exports.bindViewSelect(select, cardList, (value) => posted.push(value));
    setView("staggered");
    assert.equal(select.value, "staggered");
    assert.deepEqual([...classes], ["icons-list--staggered"]);
    assert.deepEqual(anchors, ["anchor"]);
    assert.deepEqual(posted, []);
    select.value = "roomy";
    select.change();
    assert.deepEqual(posted, ["roomy"]);
    assert.deepEqual([...classes], ["icons-list--roomy"]);
  });

  test("title display actions persist separately and synchronize both views", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const iconMessages = [], animationMessages = [];
    icons._view = { webview: { postMessage: (message) => iconMessages.push(message) } };
    f.view._view = { webview: { postMessage: (message) => animationMessages.push(message) } };

    await icons.setDisplayOption("viewType", "roomy");
    await icons.setDisplayOption("isInverted", true);
    await f.view.setDisplayOption("viewType", "staggered");
    await f.view.toggleInverted();
    assert.equal(f.global.get("viewType"), "roomy");
    assert.equal(f.global.get("animationsView.viewType"), "staggered");
    assert.equal(f.global.get("isInverted"), true);
    assert.equal(f.global.get("animationsView.isInverted"), true);
    assert.equal(f.contexts.get("iconViewType"), "roomy");
    assert.equal(f.contexts.get("animationViewType"), "staggered");
    assert.equal(f.contexts.get("iconViewInverted"), true);
    assert.equal(f.contexts.get("animationViewInverted"), true);
    assert.deepEqual(iconMessages.at(-1), { type: "SetDisplayOption", value: { key: "isInverted", value: true } });
    assert.deepEqual(animationMessages.at(-1), { type: "SetDisplayOption", value: { key: "isInverted", value: true } });

    icons.setViewState("viewType", "compact");
    await f.view.setState("isInverted", false);
    assert.equal(f.contexts.get("iconViewType"), "compact");
    assert.equal(f.contexts.get("animationViewInverted"), false);
    icons._view = undefined;
    f.view._view = undefined;
    await icons.setDisplayOption("viewType", "cheatsheet");
    await f.view.setDisplayOption("viewType", "roomy");
    const restoredIcons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const View = f.load("src\\AnimationView_Sidebar\\index.ts").AnimationsView;
    const restoredAnimations = new View(f.uri(root), f.storage, f.catalog, f.icons, f.favorites, f.recent);
    assert.equal(restoredIcons.viewState.viewType, "cheatsheet");
    assert.equal(restoredAnimations.state.viewType, "roomy");
    assert.equal(restoredIcons.viewState.isInverted, true);
    assert.equal(restoredAnimations.state.isInverted, false);
  });

  test("whole-word and selected-icon title actions persist independently", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const iconMessages = [], animationMessages = [];
    icons._view = { webview: { postMessage: (message) => iconMessages.push(message) } };
    f.view._view = { webview: { postMessage: (message) => animationMessages.push(message) } };
    await icons.toggleWholeWord();
    assert.equal(f.global.get("matchWholeWord"), true);
    assert.equal(f.view.state.matchWholeWord, false);
    assert.equal(f.contexts.get("iconViewWholeWord"), true);
    assert.deepEqual(iconMessages.at(-1), { type: "SetWholeWord", value: true });
    await f.view.toggleWholeWord();
    await f.view.toggleSelectedIcon();
    assert.equal(f.global.get("animationsView.matchWholeWord"), true);
    assert.equal(f.global.get("animationsView.useSelectedIcon"), true);
    assert.equal(f.contexts.get("animationViewWholeWord"), true);
    assert.equal(f.contexts.get("animationViewPreview"), true);
    assert.deepEqual(animationMessages.at(-1), { type: "SetSelectedIconPreview", value: true });
    icons._view = undefined;
    f.view._view = undefined;
    await icons.toggleWholeWord();
    await f.view.toggleSelectedIcon();
    assert.equal(icons.viewState.matchWholeWord, false);
    assert.equal(f.view.state.matchWholeWord, true);
    assert.equal(f.view.state.useSelectedIcon, false);
  });

  test("title whole-word actions use the current search text in both views", () => {
    for (const [file, stateName] of [["events.js", "viewState"], ["animationsView.js", "state"]]) {
      const source = fs.readFileSync(path.join(root, "media", file), "utf8");
      const start = source.indexOf('case "SetWholeWord":');
      const end = source.indexOf('case "Set', start + 1);
      assert(start >= 0 && end > start);
      const code = `switch (type) { ${source.slice(start, end)} }`;
      for (const input of ["  Spin  ", "  "]) {
        const state = { searchText: "old", matchWholeWord: false };
        const dom = { search: { value: input }, wholeWordBtn: { setAttribute: (key, value) => { dom.pressed = [key, value]; } } };
        const calls = [];
        const update = (key, value) => { state[key] = value; };
        const context = {
          type: "SetWholeWord", value: true, dom, [stateName]: state,
          setState: update, setViewState: update,
          refresh: () => calls.push({ text: state.searchText, wholeWord: state.matchWholeWord }),
        };
        vm.runInNewContext(code, context);
        assert.deepEqual(calls, [{ text: input.trim().toLowerCase(), wholeWord: true }], file);
        assert.deepEqual(dom.pressed, ["aria-pressed", true], file);
      }
    }
  });

  test("animation title whole-word action updates filtered results for a pending search", () => {
    const source = fs.readFileSync(path.join(root, "media", "animationsView.js"), "utf8");
    const searchModule = { exports: {} };
    const searchCode = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "search.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(searchCode, { module: searchModule, exports: searchModule.exports });
    const filterStart = source.indexOf("const filtered = (source) => {");
    const filterEnd = source.indexOf("\n};", filterStart) + 3;
    const start = source.indexOf('case "SetWholeWord":');
    const end = source.indexOf('case "SetSelectedIconPreview":', start);
    const state = { searchText: "old", matchWholeWord: false, category: "all", sortByFeature: false, sortByRandom: false };
    const dom = { search: { value: "  spin  " }, wholeWordBtn: { setAttribute() {} } };
    const items = [
      { id: "spin", label: "Spin", categories: [], keywords: [] },
      { id: "spin-fast", label: "Spin Fast", categories: [], keywords: [] },
    ];
    const results = [];
    const context = {
      ...searchModule.exports, state, dom, type: "SetWholeWord", value: true, items, results,
      setState: (key, value) => { state[key] = value; },
    };
    vm.runInNewContext(`${source.slice(filterStart, filterEnd)}\nconst refresh = () => results.push(filtered(items).map(({ id }) => id));\nswitch(type) { ${source.slice(start, end)} }`, context);
    assert.deepEqual(Array.from(results[0]), ["spin"]);
  });

  test("title menu copy/insert and snippet type choices are saved and sent to both views", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const sent = [];
    const webview = { postMessage: (message) => sent.push(message) };
    icons._view = f.view._view = { webview };
    assert.equal(f.contexts.get("iconViewSnippetType"), "name");
    assert.equal(f.contexts.get("animationViewSnippetType"), "animation");
    for (const [view, mode, typeKey, type, context] of [
      [icons, () => icons.viewState.snippetMode, "copySnippetAs", "svg", "iconViewSnippetType"],
      [f.view, () => f.storage.getValue("animationsView.snippetMode"), "snippetType", "keyframe", "animationViewSnippetType"],
    ]) {
      await view.toggleInsertMode();
      assert.equal(mode(), "insert");
      assert.deepEqual(sent.at(-1), { type: "SetDisplayOption", value: { key: "snippetMode", value: "insert" } });
      await view.setDisplayOption(typeKey, type);
      assert.deepEqual(sent.at(-1), { type: "SetDisplayOption", value: { key: typeKey, value: type } });
      assert.equal(f.contexts.get(context), type);
    }
    assert.equal(icons.viewState.copySnippetAs, "svg");
    assert.equal(f.storage.getValue("animationsView.snippetType"), "keyframe");
    icons.setViewState("copySnippetAs", "html");
    await f.view.setState("snippetType", "className");
    assert.equal(f.contexts.get("iconViewSnippetType"), "html");
    assert.equal(f.contexts.get("animationViewSnippetType"), "className");
  });

  test("the title menu size input rejects invalid values and sets the size of both views", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const sent = [];
    const webview = { postMessage: (message) => sent.push(message) };
    icons._view = f.view._view = { webview };
    let entered, validate;
    f.vscode.window.showInputBox = async (options) => { validate = options.validateInput; return entered; };

    for (const [view, size] of [
      [icons, () => icons.viewState.iconSize],
      [f.view, () => f.storage.getValue("animationsView.iconSize")],
    ]) {
      entered = "64";
      await view.chooseIconSize();
      assert.equal(size(), 64);
      assert.deepEqual(sent.at(-1), { type: "SetDisplayOption", value: { key: "iconSize", value: 64 } });
      const count = sent.length;
      entered = undefined;
      await view.chooseIconSize();
      assert.equal(sent.length, count);
      assert.equal(size(), 64);
    }
    for (const value of ["", " ", "abc", "12.5", "12.0", "-1", "151", "1e2", "0x10"]) assert(validate(value), value);
    for (const value of ["0", "150", " 32 "]) assert.equal(validate(value), undefined, value);
  });

  test("animation picker selects, syncs and copies without changing selection", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const sent = [];
    icons._view = { webview: { postMessage: (message) => sent.push(message) } };
    const events = {};
    const picker = {
      onDidTriggerItemButton: (fn) => { events.button = fn; },
      onDidAccept: (fn) => { events.accept = fn; },
      onDidHide: (fn) => { events.hide = fn; },
      show() { this.shown = true; this.hidden = false; this.disposed = false; },
      hide() { this.hidden = true; events.hide(); },
      dispose() { this.disposed = true; },
    };
    f.vscode.ThemeIcon = class { constructor(id) { this.id = id; } };
    f.vscode.window.createQuickPick = () => picker;
    await icons.chooseAnimation();
    assert(picker.shown);
    assert(picker.items.some(({ id }) => id === "none"));
    assert(picker.items.some(({ id }) => id === "@sync"));
    const beat = picker.items.find(({ id }) => id === "beat");
    assert(beat.buttons.length);
    await events.button({ item: beat });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.vscode.copied, f.animations.getAnimationSnippet(f.catalog.get("beat"), "animation"));
    assert.equal(icons.viewState.iconAnimation, "none");
    picker.selectedItems = [beat];
    await events.accept();
    assert.equal(icons.viewState.iconAnimation, "beat");
    assert.deepEqual(sent.at(-1), { type: "SetIconAnimation", value: "beat" });
    assert(picker.disposed);
    await icons.setFavoriteAnimationsOnly(true);
    icons.updateAnimationFavorites(["spin"]);
    await icons.chooseAnimation();
    assert(picker.items.some(({ id }) => id === "beat"));
    assert(picker.items.some(({ id }) => id === "spin"));
    assert(!picker.items.some(({ id }) => id === "fade"));
    picker.selectedItems = [picker.items.find(({ id }) => id === "@sync")];
    await events.accept();
    assert.equal(icons.viewState.iconAnimation, "@sync");
    icons._view = undefined;
    await icons.chooseAnimation();
    picker.selectedItems = [picker.items.find(({ id }) => id === "none")];
    await events.accept();
    assert.equal(icons.viewState.iconAnimation, "none");
    await icons.chooseAnimation();
    const saved = picker.items.find(({ id }) => id === "spin");
    const oldGet = f.catalog.get;
    const warnings = [];
    f.vscode.window.showWarningMessage = (message) => warnings.push(message);
    f.catalog.get = (id) => id === "spin" ? undefined : oldGet(id);
    picker.selectedItems = [saved];
    await events.accept();
    assert.equal(icons.viewState.iconAnimation, "none");
    assert.equal(picker.hidden, false);
    assert.deepEqual(warnings, ["This animation is no longer available."]);
    f.catalog.get = oldGet;
    events.hide();
    assert.equal(icons.viewState.iconAnimation, "none");
  });

  test("title menus offer independent checked layouts and inversion only when moved", () => {
    const { configuration, commands, menus } = require("../package.json").contributes;
    const title = menus["view/title"];
    const controls = title.find((entry) => entry.submenu === "font-awesome.controlPreferences");
    assert.equal(controls.when, "view == font-awesome.icons-view || view == font-awesome.animations-view");
    assert.equal(controls.group, "0_display@5");
    const layout = title.find((entry) => entry.submenu === "font-awesome.displayLayout");
    const layoutWhen = layout.when;
    assert.equal(layout.group, "0_display@1");
    assert.equal(title.find(({ command }) => command === "font-awesome.iconView.chooseAnimation").group, "0_display@1.5");
    assert(title.filter(({ command }) => /font-awesome\.(?:iconView|animationView)\.invert/.test(command ?? ""))
      .every(({ group }) => group === "0_display@4.1"));
    for (const view of ["iconView", "animationView"]) {
      const section = title.filter(({ group, when }) => group?.startsWith("0_display") && when.includes(`font-awesome.${view === "iconView" ? "icons-view" : "animations-view"}`))
        .sort((a, b) => Number(a.group.split("@")[1]) - Number(b.group.split("@")[1]));
      const last = section.slice(-1)[0];
      assert.equal(last.submenu, "font-awesome.controlPreferences");
      const toggles = section.filter(({ command }) => /font-awesome\.(?:iconView|animationView)\.(?:invert|preview|wholeWord|insertMode)/.test(command ?? ""));
      assert.deepEqual(section.slice(-toggles.length - 1, -1), toggles);
    }
    assert(title.filter(({ group }) => group && !group.startsWith("navigation") && !group.startsWith("0_display"))
      .every(({ group }) => group.split("@")[0].localeCompare("0_display") > 0));
    for (const [view, nameKey, visibilityKey] of [
      ["icons-view", "showIconName", "showIconViewLayout"],
      ["animations-view", "showAnimationName", "showAnimationViewLayout"],
    ]) {
      const visible = (shown, showName) => {
        const values = { [visibilityKey]: shown, [nameKey]: showName };
        return layoutWhen.split("||").some((clause) => clause.split("&&").every((term) => {
          const condition = term.trim();
          if (condition.startsWith("view == ")) return condition === `view == font-awesome.${view}`;
          return condition.startsWith("!") ? values[condition.slice(1)] === false : values[condition] === true;
        }));
      };
      assert.equal(visible(false, true), true);
      assert.equal(visible(false, false), false);
      assert.equal(visible(true, true), false);
    }
    for (const view of ["iconView", "animationView"]) {
      for (const layout of ["roomy", "compact", "cheatsheet", "staggered"]) {
        const entries = menus["font-awesome.displayLayout"].filter(({ command }) => command.startsWith(`font-awesome.${view}.${layout}`));
        assert.equal(entries.length, 2);
        assert(entries.find(({ when }) => when.includes(`!= ${layout}`)));
        assert(entries.find(({ when }) => when.includes(`== ${layout}`)));
        assert(commands.find(({ command }) => command === `font-awesome.${view}.${layout}Checked`).title.startsWith("✓"));
      }
      const entries = title.filter(({ command }) => command?.startsWith(`font-awesome.${view}.invert`));
      assert.equal(entries.length, 2);
      assert(entries.every(({ when }) => when.includes(view === "iconView" ? "!showIconInvertButton" : "!showAnimationInvertButton")));
    }
    for (const [key, view] of [
      ["showIconViewLayout", "icons-view"], ["showIconInvertButton", "icons-view"],
      ["showIconAnimationDropdown", "icons-view"], ["showIconWholeWordButton", "icons-view"],
      ["showAnimationViewLayout", "animations-view"], ["showAnimationInvertButton", "animations-view"],
      ["showAnimationPreviewButton", "animations-view"], ["showAnimationWholeWordButton", "animations-view"],
      ["showIconModeToggle", "icons-view"], ["showIconSnippetDropdown", "icons-view"], ["showIconSizeControls", "icons-view"],
      ["showAnimationModeToggle", "animations-view"], ["showAnimationSnippetDropdown", "animations-view"],
      ["showAnimationSizeControls", "animations-view"],
    ]) {
      assert.equal(configuration.properties[`font-awesome.settings.${key}`].default, true);
      for (const [suffix, condition] of [["show", `!${key}`], ["hide", key]]) {
        const command = `font-awesome.${key}.${suffix}`;
        const entry = menus["font-awesome.controlPreferences"].find((item) => item.command === command);
        assert.equal(entry.when, `view == font-awesome.${view} && ${condition}`);
        assert(entry.group.startsWith("d@"));
        assert(!menus["font-awesome.preferences"].some((item) => item.command === command));
        assert.equal(commands.find((item) => item.command === command).title.startsWith("✓"), suffix === "hide");
      }
    }
    for (const [view, control, status, command] of [
      ["icons-view", "showIconWholeWordButton", "iconViewWholeWord", "iconView.wholeWord"],
      ["animations-view", "showAnimationWholeWordButton", "animationViewWholeWord", "animationView.wholeWord"],
      ["animations-view", "showAnimationPreviewButton", "animationViewPreview", "animationView.preview"],
    ]) {
      for (const enabled of [false, true]) {
        const id = `font-awesome.${command}${enabled ? "Checked" : ""}`;
        const entry = title.find((item) => item.command === id);
        assert.equal(entry.when, `view == font-awesome.${view} && !${control} && ${enabled ? "" : "!"}${status}`);
        assert.equal(commands.find((item) => item.command === id).title.startsWith("✓"), enabled);
      }
    }
    // The width can hide the Copy / Insert toggle, so its title entry does not depend on the setting.
    for (const [view, status, command] of [
      ["icons-view", "iconViewInsertMode", "iconView.insertMode"],
      ["animations-view", "animationViewInsertMode", "animationView.insertMode"],
    ]) {
      for (const enabled of [false, true]) {
        const id = `font-awesome.${command}${enabled ? "Checked" : ""}`;
        assert.equal(title.find((item) => item.command === id).when, `view == font-awesome.${view} && ${enabled ? "" : "!"}${status}`);
        assert.equal(commands.find((item) => item.command === id).title.startsWith("✓"), enabled);
      }
    }
    assert.equal(title.find(({ command }) => command === "font-awesome.iconView.chooseAnimation").when,
      "view == font-awesome.icons-view && !showIconAnimationDropdown");
    assert(!title.some(({ command }) => /SizeControls|showAll\w*Controls/.test(command ?? "")));
    assert.equal(title.find(({ submenu }) => submenu === "font-awesome.snippetType").when,
      "view == font-awesome.icons-view && !showIconSnippetDropdown || view == font-awesome.animations-view && !showAnimationSnippetDropdown");
    for (const [view, prefix, types] of [
      ["icons-view", "iconView", ["name", "svg", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"]],
      ["animations-view", "animationView", ["animation", "className", "keyframeName", "keyframe"]],
    ]) {
      const entries = menus["font-awesome.snippetType"].filter(({ command }) => command.startsWith(`font-awesome.${prefix}.`));
      assert.equal(entries.length, types.length * 2);
      for (const [index, type] of types.entries()) {
        for (const checked of [false, true]) {
          const id = `font-awesome.${prefix}.snippet.${type}${checked ? "Checked" : ""}`;
          const entry = entries.find(({ command }) => command === id);
          assert.equal(entry.when, `view == font-awesome.${view} && ${prefix}SnippetType ${checked ? "==" : "!="} ${type}`);
          assert.equal(entry.group, `a@${index + 1}`);
          assert.equal(commands.find(({ command }) => command === id).title.startsWith("✓"), checked);
          assert(menus.commandPalette.some(({ command, when }) => command === id && when === "false"));
        }
      }
    }
    for (const id of [
      ...["iconView", "animationView"].flatMap((view) =>
        ["roomy", "compact", "cheatsheet", "staggered", "invert"].map((option) => `font-awesome.${view}.${option}`)),
    ]) {
      const unchecked = commands.find(({ command }) => command === id).title;
      const checked = commands.find(({ command }) => command === `${id}Checked`).title;
      assert.equal(unchecked.replace(/^⠀⠀/, "✓⠀"), checked, id);
    }
  });

  test("collection titles follow both views through switches, reveal resets, and reopening", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const webview = () => ({ webview: { postMessage: async () => true } });
    icons._view = webview();
    f.view._view = webview();

    await f.storage.setValue("showOnlyFavoriteIcons", true);
    icons.showFavoritesFilter(true);
    assert.equal(icons._view.title, "Icon: Favourites");
    await f.storage.setValue("showOnlyFavoriteIcons", false);
    await f.storage.setValue("showOnlyRecentIcons", true);
    icons.showRecentFilter(true);
    assert.equal(icons._view.title, "Icon: Recent");
    icons._view = webview();
    icons.syncTitle();
    assert.equal(icons._view.title, "Icon: Recent");
    icons.setViewState("showOnlyRecentIcons", false);
    assert.equal(icons._view.title, undefined);

    await f.view.toggleCollection("showOnlyFavorites");
    assert.equal(f.view._view.title, "Animate: Favourites");
    await f.view.toggleCollection("showOnlyRecents");
    assert.equal(f.view._view.title, "Animate: Recent");
    f.view._view = webview();
    f.view.syncTitle();
    assert.equal(f.view._view.title, "Animate: Recent");
    await f.view.setState("showOnlyRecents", false);
    assert.equal(f.view._view.title, undefined);
  });

  test("the animations view inserts the CSS into the editor in insert mode", async () => {
    const f = fixture();
    const warnings = [], inserted = [];
    f.vscode.window.showWarningMessage = async (message) => warnings.push(message);
    f.vscode.window.setStatusBarMessage = () => {};
    f.vscode.window.showTextDocument = async () => {};
    const insert = () => f.view.onDidReceiveMessage({ type: "INSERT", payload: { id: "spin" } });

    await insert();
    assert.deepEqual(warnings, ["Open a text editor to insert the animation CSS"]);
    assert.deepEqual(f.recent.items, []);

    f.vscode.window.activeTextEditor = {
      selections: ["cursor"],
      edit: async (build) => { build({ replace: (selection, text) => inserted.push([selection, text]) }); return true; },
    };
    await insert();
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0][0], "cursor");
    assert.match(inserted[0][1], /@keyframes/);
    assert.deepEqual(f.recent.items.map(({ name }) => name), ["spin"]);
    assert.equal(f.vscode.copied, undefined);
  });

  test("animation snippets extract classes and all controlled keyframes without class rules", () => {
    const { animations, items } = fixture();
    const beat = items.find(({ id }) => id === "beat");
    const draw = items.find(({ id }) => id === "draw");
    assert.equal(animations.getAnimationSnippet(beat, "className"), "fa-beat animate-beat");
    assert.equal(animations.getAnimationSnippet({ ...beat, faClass: "fa-beat", className: "custom other" }, "className"), "fa-beat custom other");
    assert.equal(animations.getAnimationSnippet(draw, "keyframeName"), "draw, draw-fill");
    const expected = Object.fromEntries(Object.entries(draw.css).filter(([key]) => key.startsWith("@keyframes ")));
    assert.equal(animations.getAnimationSnippet(draw, "keyframe"), animations.toCss(expected));
    assert.equal(animations.getAnimationSnippet(beat, "animation", { duration: 2 }), animations.toCss(animations.controlledCss(beat, { duration: 2 })));

    const custom = {
      ...beat, id: "custom", faClass: "", className: "custom",
      css: {
        "@media screen": { "@-webkit-keyframes first": { from: { "animation-timing-function": "ease", opacity: 0 }, to: { opacity: 1 } } },
        "@keyframes second": { "0%": { opacity: 1 }, "100%": { opacity: 0 } },
        ".custom": { animation: "first 1s" },
      },
    };
    assert.equal(animations.getAnimationSnippet(custom, "className"), "custom");
    assert.equal(animations.getAnimationSnippet(custom, "keyframeName"), "first, second");
    assert.equal(animations.getAnimationSnippet(custom, "keyframe", { easing: "linear" }),
      "@-webkit-keyframes first {\n  from {\n    opacity: 0;\n  }\n  to {\n    opacity: 1;\n  }\n}\n\n@keyframes second {\n  0% {\n    opacity: 1;\n  }\n  100% {\n    opacity: 0;\n  }\n}");
    const noFrames = { ...custom, css: { ".custom": { animation: "external 1s" } } };
    assert.equal(animations.hasAnimationKeyframes(noFrames), false);
    assert.equal(animations.getAnimationSnippet(noFrames, "keyframe"), undefined);
    assert.equal(animations.getAnimationSnippet(noFrames, "keyframeName"), undefined);
  });

  test("animation snippet selection persists independently and rejects invalid values", async () => {
    const f = fixture();
    assert.equal(f.view.state.snippetType, "animation");
    await f.storage.setValue("copySnippetAs", "svg");
    await f.view.setState("snippetType", "keyframeName");
    assert.equal(f.global.get("animationsView.snippetType"), "keyframeName");
    assert.equal(f.storage.getValue("copySnippetAs", ""), "svg");
    await f.view.clearFilters();
    assert.equal(f.view.state.snippetType, "keyframeName");
    await assert.rejects(f.view.setState("snippetType", "bogus"), /Invalid animation snippet type/);
    await f.global.update("animationsView.snippetType", "old-value");
    assert.equal(f.view.state.snippetType, "animation");
  });

  test("animation copy and insert use the requested snippet, with success-only recents", async () => {
    const f = fixture();
    const inserted = [], warnings = [];
    f.vscode.window.showWarningMessage = async (message) => warnings.push(message);
    f.vscode.window.setStatusBarMessage = () => {};
    f.vscode.window.showTextDocument = async () => {};
    f.vscode.window.activeTextEditor = {
      selections: ["cursor"],
      edit: async (build) => { build({ replace: (_, text) => inserted.push(text) }); return true; },
    };
    await f.view.setState("controls", { duration: 2, easing: "linear" });
    await f.view.setState("selectedId", "spin");
    const beat = f.items.find(({ id }) => id === "beat");
    for (const type of ["className", "keyframeName", "keyframe", "animation"]) {
      const expected = f.animations.getAnimationSnippet(beat, type, f.view.cssControls);
      await f.view.onDidReceiveMessage({ type: "COPY_ANIMATION", payload: { id: "beat", copyType: type } });
      assert.equal(f.vscode.copied, expected, `copy ${type}`);
      await f.view.onDidReceiveMessage({ type: "INSERT", payload: { id: "beat", copyType: type } });
      assert.equal(inserted.at(-1), expected, `insert ${type}`);
    }
    assert.deepEqual(f.recent.items.map(({ name }) => name), ["beat"]);
    await f.view.copy("spin", "className");
    assert.equal(f.vscode.copied, "fa-spin animate-spin", "the context animation wins over the selected card");

    const noFrames = { ...beat, id: "custom", label: "Custom", css: { ".custom": { animation: "external 1s" } } };
    f.items.push(noFrames);
    const previous = f.vscode.copied;
    await f.view.copy("custom", "keyframe");
    await f.view.insert("custom", "keyframeName");
    assert.equal(f.vscode.copied, previous);
    assert.equal(inserted.length, 4);
    assert.equal(warnings.length, 2);
    assert(!f.recent.items.some(({ name }) => name === "custom"));
    await f.view.onDidReceiveMessage({ type: "COPY_ANIMATION", payload: { id: "beat", copyType: "invalid" } });
    assert(f.errors.some((error) => typeof error === "string" && error.includes("Could not use the animation snippet")));
    await f.view.flushCollections();
  });

  test("failed snippet writes report errors and do not enter recents", async () => {
    const f = fixture();
    f.vscode.env.clipboard.writeText = async () => { throw new Error("clipboard failed"); };
    await f.view.copy("beat", "className");
    f.vscode.window.activeTextEditor = { selections: ["cursor"], edit: async () => false };
    await f.view.insert("spin", "keyframeName");
    assert.deepEqual(f.recent.items, []);
    assert(f.errors.some((error) => typeof error === "string" && error.includes("clipboard failed")));
    assert(f.errors.some((error) => typeof error === "string" && error.includes("Could not insert the animation keyframe name")));
  });

  test("animation context menu availability follows each right-clicked animation", () => {
    const source = fs.readFileSync(path.join(root, "media", "animationsView.js"), "utf8");
    const helper = source.match(/const animationContext = \(animation, extra\) => \(\{[\s\S]*?\n\}\);/)[0];
    const context = {};
    vm.runInNewContext(`${helper}\nthis.animationContext = animationContext;`, context);
    const withFrames = context.animationContext({ id: "draw", hasKeyframes: true }, { comparisonCard: true });
    const without = context.animationContext({ id: "custom", hasKeyframes: false }, { previewIcon: true });
    assert.equal(withFrames.animationId, "draw");
    assert.equal(withFrames.hasAnimationKeyframes, true);
    assert.equal(without.animationId, "custom");
    assert.equal(without.hasAnimationSnippet, true);
    assert.equal(without.hasAnimationKeyframes, false);
    assert.equal(context.animationContext(undefined, {}).hasAnimationSnippet, false);

    const menu = require("../package.json").contributes.menus["webview/context"];
    for (const [command, flag] of [
      ["font-awesome.copyAnimationSnippet.className", "hasAnimationSnippet"],
      ["font-awesome.copyAnimationSnippet.keyframeName", "hasAnimationKeyframes"],
      ["font-awesome.copyAnimationSnippet.keyframe", "hasAnimationKeyframes"],
      ["font-awesome.copyAnimation", "hasAnimationSnippet"],
    ]) {
      const item = menu.find((entry) => entry.command === command);
      assert(item);
      assert.match(item.when, new RegExp(`\\b${flag}\\b`));
    }
    const copyAnimation = menu.find(({ command }) => command === "font-awesome.copyAnimation");
    for (const command of ["className", "keyframeName", "keyframe"]) {
      const item = menu.find((entry) => entry.command === `font-awesome.copyAnimationSnippet.${command}`);
      assert(Number(copyAnimation.group.split("@")[1]) < Number(item.group.split("@")[1]));
    }
  });

  test("named context commands copy the right-clicked animation regardless of the selected snippet", async () => {
    const f = fixture();
    await f.view.setState("selectedId", "spin");
    await f.view.setState("snippetType", "keyframe");
    const source = fs.readFileSync(path.join(root, "src", "extension.ts"), "utf8");
    const start = source.indexOf("vscode.commands.registerCommand(Commands.COPY_ANIMATION");
    const end = source.indexOf("vscode.commands.registerCommand(Commands.EDIT_ANIMATION", start);
    assert(start >= 0 && end > start);
    const block = source.slice(start, end).trim().replace(/,$/, "");
    const code = ts.transpileModule(`type AnimationContext = { animationId?: string }; [${block}];`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const handlers = new Map();
    const vscode = { commands: { registerCommand: (id, handler) => { handlers.set(id, handler); } } };
    vm.runInNewContext(code, { vscode, animationsView: f.view, Commands: { COPY_ANIMATION: "font-awesome.copyAnimation" } });
    const beat = f.items.find(({ id }) => id === "beat");
    for (const [command, type] of [
      ["font-awesome.copyAnimationSnippet.className", "className"],
      ["font-awesome.copyAnimationSnippet.keyframeName", "keyframeName"],
      ["font-awesome.copyAnimationSnippet.keyframe", "keyframe"],
      ["font-awesome.copyAnimation", "animation"],
    ]) {
      await handlers.get(command)({ animationId: "beat" });
      assert.equal(f.vscode.copied, f.animations.getAnimationSnippet(beat, type, f.view.cssControls), command);
    }
    assert.equal(f.view.state.snippetType, "keyframe");
    await f.view.flushCollections();
  });

  test("animation cards, keyboard, and previews send the selected snippet and mode", () => {
    const source = fs.readFileSync(path.join(root, "media", "animationsView.js"), "utf8");
    const handlers = new Map(), messages = [];
    const card = { dataset: { animation: "draw" } };
    const context = {
      state: { snippetMode: "copy", snippetType: "keyframeName", showOnlyRecents: false },
      dom: {
        list: { addEventListener: (type, handler) => handlers.set(`list:${type}`, handler) },
        image: { addEventListener: (type, handler) => handlers.set(`image:${type}`, handler) },
      },
      post: (type, payload) => messages.push({ type, ...payload }),
      cardOf: () => card,
      restart() {}, select() {},
      selected: () => ({ id: "beat" }),
      tips: { hideTip() {} },
    };
    const use = source.match(/const use = \(id\) => .*;/)[0];
    const activate = source.match(/const activate = \(card\) => \{[\s\S]*?\n\};/)[0];
    vm.runInNewContext(`${use}\n${activate}`, context);
    for (const [target, type] of [["list", "click"], ["list", "keydown"], ["image", "click"]]) {
      const registration = source.match(new RegExp(`dom\\.${target}\\.addEventListener\\("${type}", \\(\\) => \\{[\\s\\S]*?\\n\\}\\);|dom\\.${target}\\.addEventListener\\("${type}", \\(event\\) => \\{[\\s\\S]*?\\n\\}\\);`));
      assert(registration, `${target} ${type}`);
      vm.runInNewContext(registration[0], context);
    }
    const event = { target: { closest: () => null }, key: "Enter", preventDefault() {} };
    handlers.get("list:click")(event);
    context.state.snippetMode = "insert";
    context.state.snippetType = "keyframe";
    handlers.get("list:keydown")(event);
    handlers.get("image:click")();
    assert.deepEqual(messages.map(({ type, id, copyType }) => [type, id, copyType]), [
      ["COPY_ANIMATION", "draw", "keyframeName"],
      ["INSERT", "draw", "keyframe"],
      ["INSERT", "beat", "keyframe"],
    ]);

    const f = fixture();
    const html = f.load("src\\AnimationView_Sidebar\\WebView.ts").getAnimationsView({
      cspSource: "test", asWebviewUri: (uri) => uri.fsPath,
    }, f.uri(root));
    assert.match(html, /id="snippet-mode"[\s\S]*?id="snippet-type"[\s\S]*?value="animation" selected/);
  });

  test("animation controls expose tooltip and accessible names without visible labels", () => {
    const f = fixture();
    const html = f.load("src\\AnimationView_Sidebar\\WebView.ts").getAnimationsView({
      cspSource: "test", asWebviewUri: (uri) => uri.fsPath,
    }, f.uri(root));
    for (const [id, label] of [
      ["animation-category", "Category"],
      ["control-duration", "Duration \\(s\\)"],
      ["control-delay", "Delay \\(s\\)"],
      ["control-easing", "Easing"],
      ["control-iterations", "Iterations"],
      ["control-direction", "Direction"],
    ]) {
      assert.match(html, new RegExp(`id="${id}"[^>]*title="${label}"[^>]*aria-label="${label}"`));
      assert.doesNotMatch(html, new RegExp(`<label[^>]*for="${id}"`));
    }
    const snippet = html.match(/<select id="snippet-type"[\s\S]*?<\/select>/)[0];
    assert.match(html, /id="control-duration"[^>]*placeholder="Duration"/);
    assert.match(html, /id="control-delay"[^>]*placeholder="Delay"/);
    assert.deepEqual([...snippet.matchAll(/<option value="([^"]+)"/g)].map((match) => match[1]),
      ["animation", "className", "keyframeName", "keyframe"]);
  });

  test("animation menu options report their resulting state after saving", async () => {
    const f = fixture();
    for (const [key, value, message] of [
      ["showName", false, "Animation names disabled."],
      ["showCategoryBadge", true, "Animation category badges enabled."],
      ["sortByFeature", false, "Animations sorted alphabetically."],
      ["playAll", false, "Play all animations disabled."],
      ["pauseOnHover", false, "Pause animations on hover disabled."],
      ["showTransitions", false, "Animation reduced motion enabled."],
      ["showHover", false, "Animation hover disabled."],
    ]) {
      await f.view.setOption(key, value);
      assert.equal(f.messages.at(-1), message);
    }
    await f.view.toggleCollection("showOnlyFavorites");
    assert.equal(f.messages.at(-1), "Favorite animations filter enabled.");
    await f.view.toggleCollection("showOnlyFavorites");
    assert.equal(f.messages.at(-1), "Favorite animations filter disabled.");
    const count = f.messages.length;
    f.storage.setValue = async () => { throw new Error("storage failed"); };
    await assert.rejects(f.view.setOption("showName", true), /storage failed/);
    assert.equal(f.messages.length, count);
  });

  test("icon and shared title menu toggles notify after updating their state", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const iconsView = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    iconsView._view = { webview: { postMessage: async () => true } };
    const handlers = new Map();
    f.vscode.commands.registerCommand = (command, handler) => { handlers.set(command, handler); return { dispose() {} }; };
    f.vscode.workspace.onDidChangeConfiguration = () => ({ dispose() {} });
    const Settings = {
      setSettings: async (key, value) => { Settings[key] = value; return true; },
      setControlVisible: async (key, value) => { Settings[key] = value; return true; },
      controlVisible: (key) => Settings[key] ?? true,
      displayControls: () => ({ layout: true, invert: true, wholeWord: true, extra: true }),
    };
    const source = fs.readFileSync(path.join(root, "src", "extension.ts"), "utf8");
    const start = source.indexOf("    const setContext = ");
    const end = source.indexOf("    context.subscriptions.push(vscode.commands.registerCommand(Commands.SAVE_ICON", start);
    assert(start >= 0 && end > start);
    const settingsStart = source.indexOf("    const setSnippetSuggestion = ");
    const settingsEnd = source.indexOf("    context.subscriptions.push(vscode.commands.registerCommand(Commands.OPEN_SETTINGS", settingsStart);
    assert(settingsStart >= 0 && settingsEnd > settingsStart);
    const block = source.slice(start, end) + source.slice(settingsStart, settingsEnd);
    const js = ts.transpileModule(`(async (vscode, storage, Settings, iconsView, animationsView, context, Commands, notifyToggle) => { ${block} })`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const setup = vm.runInThisContext(js);
    await setup(f.vscode, f.storage, Settings, iconsView, f.view, { subscriptions: [] }, f.load("src\\enum.constants.modal.ts").Commands, f.load("src\\viewStatus.ts").notifyToggle);

    await handlers.get("font-awesome.showIconWholeWordButton.hide")();
    assert.equal(Settings.showIconWholeWordButton, false);
    await handlers.get("font-awesome.showIconWholeWordButton.show")();
    assert.equal(Settings.showIconWholeWordButton, true);

    for (const visible of [false, true]) {
      await handlers.get(`font-awesome.showAllIconControls.${visible ? "show" : "hide"}`)();
      for (const key of ["ViewLayout", "InvertButton", "AnimationDropdown", "WholeWordButton", "ModeToggle", "SnippetDropdown", "SizeControls"]) {
        assert.equal(Settings[`showIcon${key}`], visible, key);
      }
      assert.equal(Settings.showAnimationModeToggle, undefined);
    }
    for (const [command, message] of [
      ["enableIconPauseOnHover", "Pause icons on hover enabled."],
      ["disableIconPauseOnHover", "Pause icons on hover disabled."],
      ["showFavoriteAnimationsOnly", "Favorite animations in icon dropdown enabled."],
      ["showAllDropdownAnimations", "Favorite animations in icon dropdown disabled."],
      ["toggleSyncComparison", "Sync comparison enabled."],
      ["disableSyncComparison", "Sync comparison disabled."],
      ["enableMcpIconTools", "MCP icon tools enabled."],
      ["disableMcpIconTools", "MCP icon tools disabled."],
      ["enableMcpAnimationTools", "MCP animation tools enabled."],
      ["disableMcpAnimationTools", "MCP animation tools disabled."],
      ["showOnlyFavoriteIcons", "Favorite icons filter enabled."],
      ["showAllIcons", "Favorite icons filter disabled."],
      ["showRecentIcons", "Recent icons filter enabled."],
      ["hideRecentIcons", "Recent icons filter disabled."],
      ["showIconName", "Icon names enabled."],
      ["hideIconName", "Icon names disabled."],
      ["showCategoryBadge", "Icon category badges enabled."],
      ["hideCategoryBadge", "Icon category badges disabled."],
      ["showSortByFeature", "Icons sorted by feature."],
      ["showSortByAlphabetical", "Icons sorted alphabetically."],
      ["showSnippetSuggestion", "Icon suggestions enabled."],
      ["hideSnippetSuggestion", "Icon suggestions disabled."],
      ["showIconHover", "Icon tooltip enabled."],
      ["hideIconHover", "Icon tooltip disabled."],
      ["enableIconReducedMotion", "Icon reduced motion enabled."],
      ["disableIconReducedMotion", "Icon reduced motion disabled."],
    ]) {
      const count = f.messages.length;
      await handlers.get(`font-awesome.${command}`)();
      assert.equal(f.messages.length, count + 1, command);
      assert.equal(f.messages.at(-1), message);
    }
  });

  test("favorite presses on unselected cards do not focus, select, or activate them in either view", () => {
    for (const file of ["events.js", "animationsView.js"]) {
      const source = fs.readFileSync(path.join(root, "media", file), "utf8");
      const handlers = new Map();
      const calls = [];
      const card = { dataset: {} };
      const favorite = {};
      const context = {
        dom: { list: { addEventListener: (type, handler) => handlers.set(type, handler) } },
        cardOf: () => card,
        contextPress: false,
        setTimeout() {},
        playPicked: () => calls.push("play"),
        toggleFavorite: (target) => { assert.equal(target, card); calls.push("favorite"); },
        hideTip: () => calls.push("hide"),
        tips: { hideTip: () => calls.push("hide") },
        selectIcon: () => calls.push("select"),
        select: () => calls.push("select"),
        activate: () => calls.push("activate"),
      };
      for (const type of ["pointerdown", "click"]) {
        const registration = source.match(new RegExp(`dom\\.list\\.addEventListener\\("${type}", \\(event\\) => \\{[\\s\\S]*?\\n\\s*\\},?(?: true)?\\);`));
        assert(registration, `${file}: missing ${type} handler`);
        vm.runInNewContext(registration[0], context);
      }
      let prevented = false;
      const event = {
        button: 0,
        target: { closest: () => favorite },
        preventDefault: () => { prevented = true; },
      };
      handlers.get("pointerdown")(event);
      assert.equal(prevented, true, file);
      handlers.get("click")(event);
      assert.deepEqual(calls, ["favorite"], file);

      calls.length = 0;
      prevented = false;
      event.target.closest = () => null;
      handlers.get("pointerdown")(event);
      assert.equal(prevented, false, file);
      handlers.get("click")(event);
      assert(calls.includes("select"), file);
      assert(calls.includes("activate"), file);
    }
  });

  test("recent card removal does not select or activate and supports Delete only in recent views", () => {
    for (const file of ["events.js", "animationsView.js"]) {
      const source = fs.readFileSync(path.join(root, "media", file), "utf8");
      const handlers = new Map();
      const calls = [];
      const card = { dataset: { iconName: "heart", iconFamily: "solid", animation: "spin" } };
      const context = {
        dom: { list: { addEventListener: (type, handler) => handlers.set(type, handler) } },
        cardOf: () => card,
        viewState: { showOnlyRecentIcons: true },
        state: { showOnlyRecents: true },
        contextPress: false,
        setTimeout() {},
        playPicked: () => calls.push("play"),
        toggleFavorite: () => calls.push("favorite"),
        hideTip: () => calls.push("hide"),
        tips: { hideTip: () => calls.push("hide") },
        selectIcon: () => calls.push("select"),
        select: () => calls.push("select"),
        activate: () => calls.push("activate"),
        post: (type, payload) => calls.push({ type, payload }),
        cardList: { navigate: () => calls.push("navigate") },
      };
      for (const type of ["pointerdown", "click", "keydown"]) {
        const registration = source.match(new RegExp(`dom\\.list\\.addEventListener\\("${type}", \\(event\\) => \\{[\\s\\S]*?\\n\\s*\\},?(?: true)?\\);`));
        assert(registration, `${file}: missing ${type} handler`);
        vm.runInNewContext(registration[0], context);
      }
      let prevented = false;
      const event = {
        button: 0, key: "Delete",
        target: { closest: (selector) => selector.includes(".recent-remove") ? {} : null },
        preventDefault: () => { prevented = true; },
      };
      handlers.get("pointerdown")(event);
      assert.equal(prevented, true, file);
      handlers.get("click")(event);
      assert.equal(calls[0], "hide");
      assert.equal(calls[1].type, "REMOVE_RECENT");
      assert.deepEqual(JSON.parse(JSON.stringify(calls[1].payload)), file === "events.js" ? { value: { name: "heart", family: "solid" } } : { id: "spin" });
      assert.equal(calls.length, 2, file);
      calls.length = 0;
      prevented = false;
      handlers.get("keydown")(event);
      assert.equal(prevented, true, file);
      assert.equal(calls[1].type, "REMOVE_RECENT");
      calls.length = 0;
      context.viewState.showOnlyRecentIcons = false;
      context.state.showOnlyRecents = false;
      handlers.get("keydown")(event);
      assert.deepEqual(calls, ["navigate"], file);
    }
  });

  test("recent shortcuts are shown and announced only in the recent view", () => {
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "recent.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, { module: output, exports: output.exports });
    const action = {};
    const card = { ariaLabel: "Heart", querySelector: () => action, setAttribute(key, value) { this[key] = value; } };
    output.exports.showRecentAction(card, true);
    assert.equal(action.hidden, false);
    assert.equal(card["aria-keyshortcuts"], "F Delete");
    assert.match(card.ariaLabel, /Delete to remove from recent/);
    card.ariaLabel = "Heart";
    output.exports.showRecentAction(card, false);
    assert.equal(action.hidden, true);
    assert.equal(card["aria-keyshortcuts"], "F");
    assert.equal(card.ariaLabel, "Heart");
  });

  test("removing one recent item persists and preserves other entries and favorites", async () => {
    const f = fixture();
    const Store = f.load("src\\IconCollectionStore.ts").default;
    const iconRecent = new Store(f.uri("icon-storage"), "recentIcons", 20, undefined, "icons");
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, iconRecent, f.catalog, []);
    const iconMessages = [];
    const animationMessages = [];
    icons._view = { webview: { postMessage: (message) => { iconMessages.push(message); return Promise.resolve(true); } } };
    f.view._view = { webview: { postMessage: (message) => { animationMessages.push(message); return Promise.resolve(true); } } };
    iconRecent.set([{ name: "heart", family: "solid" }, { name: "heart", family: "regular" }, { name: "star", family: "solid" }]);
    f.recent.set([{ name: "spin", family: "animations" }, { name: "fade", family: "animations" }]);
    f.favorites.set([{ name: "heart", family: "solid" }]);
    await icons.onDidReceiveMessage({ type: "REMOVE_RECENT", payload: { value: { name: "heart", family: "solid" } } });
    await f.view.onDidReceiveMessage({ type: "REMOVE_RECENT", payload: { id: "spin" } });
    assert.deepEqual(iconRecent.items.map(({ family }) => family), ["regular", "solid"]);
    assert.deepEqual(f.recent.items.map(({ name }) => name), ["fade"]);
    assert.equal(f.favorites.items[0].name, "heart");
    assert.equal(iconMessages.at(-1).type, "UpdateRecentIcons");
    assert.equal(animationMessages.at(-1).type, "UpdateRecents");
    await Promise.all([iconRecent.flush(), f.recent.flush(), f.favorites.flush()]);
    const iconReloaded = new Store(f.uri("icon-storage"), "recentIcons", 20, undefined, "icons");
    const animationReloaded = new Store(f.uri("animation-storage"), "recentIcons", 20, undefined, "animations");
    await Promise.all([iconReloaded.init(), animationReloaded.init()]);
    assert.deepEqual(iconReloaded.items.map(({ family }) => family), ["regular", "solid"]);
    assert.deepEqual(animationReloaded.items.map(({ name }) => name), ["fade"]);
  });

  test("initial catalog loading does not render an empty state or reset saved filters", () => {
    const calls = [];
    const elements = {
      family: {}, category: {}, snippetType: {}, animation: {},
      list: { style: { setProperty() {} } },
    };
    const app = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "app.js"), "utf8"), { format: "cjs" }).code;
    const modules = {
      "./state.js": { viewState: { iconSize: 25, iconFamily: "saved-family", iconCategory: "saved-category" } },
      "./render.js": {
        dom: elements,
        updateSliderFill() {},
        refresh: () => calls.push("refresh"),
        normalizeFilters: () => calls.push("normalize"),
        renderCategoryOptions: () => calls.push("categories"),
        showSelected: () => calls.push("selected"),
      },
      "./events.js": { bindEvents: () => calls.push("ready") },
      "./combobox.js": { enhanceSelect() {} },
      "./animations.js": { setAnimations() {} },
    };
    vm.runInNewContext(app, {
      require: (name) => modules[name],
      document: { getElementById: () => ({ textContent: "[]" }) },
    });
    assert.deepEqual(calls, ["ready"]);
    assert.equal(modules["./state.js"].viewState.iconFamily, "saved-family");
    assert.equal(modules["./state.js"].viewState.iconCategory, "saved-category");
  });

  test("the first catalog renders once ready and genuine empty results still appear", () => {
    const renderSource = fs.readFileSync(path.join(root, "media", "render.js"), "utf8");
    const refreshSource = renderSource.slice(renderSource.indexOf("export const refresh ="), renderSource.indexOf("// Dropdown labels"));
    let results = [];
    let empty;
    let renderCount = 0;
    let stopped = 0;
    let cacheClears = 0;
    const icon = { name: "sample", family: "test", label: "Sample" };
    const state = {
      icons: [],
      viewState: { selectedIcon: icon },
      catalogReady: false,
      iconKey: ({ family, name }) => `${family}\0${name}`,
      prepareIcon: (item) => item,
      clearSvgCache() {},
      setIcons(items) { state.icons.splice(0, state.icons.length, ...items); },
      setViewState(key, value) { state.viewState[key] = value; },
      markCatalogReady() { state.catalogReady = true; context.catalogReady = true; },
    };
    const context = {
      catalogReady: false, icons: state.icons, viewState: state.viewState, dom: { search: {}, totalIcons: {} },
      filterAndSort: () => results,
      cardList: { render(items, options) { renderCount++; options.before(); options.after(); } },
      showResultCount() {}, showSelected() {}, showEmptyState(value) { empty = value; },
      setViewState: state.setViewState, document: { documentElement: { scrollTo() {} } },
    };
    vm.createContext(context);
    vm.runInContext(refreshSource.replace("export const refresh", "globalThis.refresh"), context);
    const render = {
      refresh: context.refresh, showSelected() {},
      renderFamilyOptions() {}, normalizeFilters() {}, renderCategoryOptions() {},
      cardList: { clearCache: () => cacheClears++ },
    };
    const filter = { rebuildIndex() {}, findIconByKey: () => icon };
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "catalog.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports,
      require: (name) => ({ "./state.js": state, "./filter.js": filter, "./render.js": render, "./loader.js": { stopLoader: () => stopped++ } })[name],
    });

    context.refresh(true);
    assert.equal(renderCount, 0);
    output.exports.beginCatalogUpdate({ revision: 1 });
    output.exports.addCatalogChunk({ revision: 1, icons: [icon] });
    assert.equal(renderCount, 0);
    results = [icon];
    output.exports.endCatalogUpdate({ revision: 1 });
    assert.equal(renderCount, 1);
    assert.equal(cacheClears, 1);
    assert.equal(empty, false);
    assert.equal(stopped, 1);
    results = [];
    context.refresh(true);
    assert.equal(renderCount, 2);
    assert.equal(empty, true);
  });

  test("loaded SVG cards reveal once and stay visible when reused for a different layout", async () => {
    const source = fs.readFileSync(path.join(root, "media", "render.js"), "utf8");
    const code = source.slice(source.indexOf("const createCard = (icon)"), source.indexOf("export const cardList"));
    let resolveSvg;
    const contexts = [];
    const classes = new Set();
    const handlers = {};
    const image = {
      classList: {
        add: (name) => classes.add(name), remove: (name) => classes.delete(name),
        replace(from, to) { classes.delete(from); classes.add(to); },
      },
      addEventListener(name, handler) { handlers[name] = handler; },
    };
    const card = { dataset: {}, firstElementChild: image, setAttribute() {}, querySelector: () => ({}) };
    const context = {
      document: { createElement: () => card }, favoriteMarkup: "", recentMarkup: "",
      peekSvg: () => undefined, loadSvg: () => new Promise((resolve) => { resolveSvg = resolve; }),
      setSvg(element, markup) { element.svg = markup; },
      setIconContext: (element, icon, comparisonCard) => contexts.push({ element, icon, comparisonCard }), iconKey: (icon) => icon.name,
      updateCardTitle() {}, renderFavorite() {}, favoriteKeys: new Set(), viewState: { selectedIcon: { name: "sample" } },
    };
    vm.createContext(context);
    vm.runInContext(`${code}\nglobalThis.createCard = createCard; globalThis.updateCard = updateCard;`, context);
    const icon = { name: "sample", label: "Sample", family: "test" };
    context.createCard(icon);
    context.updateCard(card, icon);
    resolveSvg(svg);
    await Promise.resolve();
    assert.equal(image.svg, svg);
    assert.equal(contexts.at(-1).icon.svg, svg);
    assert.equal(contexts.at(-1).comparisonCard, true);
    assert(classes.has("icon--reveal"));
    handlers.animationend({ target: image, animationName: "icon-reveal" });
    assert(!classes.has("icon--reveal"));
    classes.add("icon--reveal");
    context.updateCard(card, icon);
    assert(!classes.has("icon--reveal"));
    assert.equal(image.svg, svg);
  });

  test("size input batches card updates per frame and commits the final value", () => {
    const output = { exports: {} };
    const frames = new Map();
    const timers = new Map();
    let id = 0;
    const element = () => ({
      listeners: {}, style: { setProperty() {} }, setAttribute() {},
      addEventListener(name, listener) { this.listeners[name] = listener; },
    });
    const dom = { slider: { ...element(), value: "25", min: "0", max: "150" }, iconSize: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "toolbar.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports, require: () => ({}),
      requestAnimationFrame: (callback) => { frames.set(++id, callback); return id; },
      cancelAnimationFrame: (key) => frames.delete(key),
      setTimeout: (callback) => { timers.set(++id, callback); return id; },
      clearTimeout: (key) => timers.delete(key),
    });
    const sizes = [];
    const commits = [];
    const show = output.exports.bindIconSize(dom, (size) => sizes.push(size), (size) => commits.push(size));
    const input = (size) => { dom.slider.value = String(size); dom.slider.listeners.input(); };
    for (let size = 26; size <= 90; size++) input(size);
    assert.equal(dom.iconSize.textContent, "90px");
    assert.equal(frames.size, 1);
    assert.deepEqual(sizes, []);
    assert.deepEqual(commits, []);
    assert.equal(timers.size, 1);
    const callback = [...frames.values()][0];
    frames.clear();
    callback();
    assert.deepEqual(sizes, [90]);
    input(100);
    dom.slider.listeners.change();
    assert.equal(frames.size, 0);
    assert.deepEqual(sizes, [90, 100]);
    assert.deepEqual(commits, [100]);
    assert.equal(timers.size, 0);
    dom.slider.listeners.change();
    assert.deepEqual(sizes, [90, 100]);
    show(80);
    input(25);
    dom.slider.listeners.change();
    assert.deepEqual(sizes, [90, 100, 25]);
    assert.deepEqual(commits, [100, 25]);
    input(60);
    const idleCommit = [...timers.values()][0];
    idleCommit();
    assert.deepEqual(commits, [100, 25, 60]);
    dom.slider.listeners.change();
    assert.deepEqual(sizes, [90, 100, 25, 60]);
    assert.deepEqual(commits, [100, 25, 60]);
  });

  test("both views offer the same layouts", async () => {
    const f = fixture();
    f.stubs["iconFiles.ts"].readIconSvgSync = ({ name }) => name.startsWith("grid-") || name === "list"
      ? `<svg viewBox="0 0 16 16" data-icon="${name}"></svg>` : svg;
    const { normalizeViewType } = f.load("src\\viewType.ts");
    for (const [saved, expected] of [["roomy", "roomy"], ["compact", "compact"], ["cheatsheet", "cheatsheet"], ["staggered", "staggered"], ["invalid", "compact"]]) {
      assert.equal(normalizeViewType(saved), expected);
    }
    const webview = { cspSource: "test", asWebviewUri: (uri) => uri.toString() };
    const templates = [
      f.load("src\\IconView_Sidebar\\WebView.ts").default(webview, f.uri(root), [{ name: "sample", family: "test" }], { iconFamily: "all", iconSize: 32, searchText: "", copySnippetAs: "svg", showIconName: true }, []),
      f.load("src\\AnimationView_Sidebar\\WebView.ts").getAnimationsView(webview, f.uri(root)),
    ];
    assert.doesNotMatch(templates[0], /class="app-icons"/);
    for (const html of templates) {
      assert.match(html, /icons-list--compact/);
      assert.match(html, /value="roomy" label="Roomy".*value="compact" label="Compact".*selected.*value="cheatsheet" label="Cheatsheet".*value="staggered" label="Staggered"/);
      assert.match(html, /value="roomy" label="Roomy" data-icon="[^"]*grid-2x2/);
      assert.match(html, /value="compact" label="Compact" data-icon="[^"]*grid-3x3/);
      assert.match(html, /value="cheatsheet" label="Cheatsheet" data-icon="[^"]*list/);
    }
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    assert.equal(icons.viewState.viewType, "compact");
    assert.equal(f.view.state.viewType, "compact");
    for (const [saved, expected] of [["compact", "compact"], ["cheatsheet", "cheatsheet"], ["roomy", "roomy"]]) {
      await f.storage.setValue("viewType", saved);
      await f.storage.setValue("animationsView.viewType", saved);
      assert.equal(icons.viewState.viewType, expected);
      assert.equal(f.view.state.viewType, expected);
    }
  });

  test("selecting a view updates the card layout and preserves its anchor", () => {
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "toolbar.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: (name) => ({
      "./cardList.js": { canAnimate: () => false },
      "./combobox.js": { enhanceSelect() {} },
      "./sanitize.js": { cleanSvg: () => null },
    })[name] ?? {} });
    const classes = new Set(["icons-list--compact"]);
    const list = { classList: { remove: (...names) => names.forEach((name) => classes.delete(name)), add: (name) => classes.add(name) } };
    const select = { value: "compact", dataset: {}, options: [], parentElement: { classList: { remove() {} } }, addEventListener(_, handler) { this.change = handler; } };
    const anchor = {};
    let restored;
    const cards = { list, captureLayoutAnchor: () => anchor, syncLayout: (value) => { restored = value; }, animateLayout: (update, animate) => { assert.equal(animate, false); update(); } };
    const requested = [];
    output.exports.bindViewSelect(select, cards, (view) => requested.push(view));
    for (const view of ["roomy", "cheatsheet", "staggered", "compact"]) {
      select.value = view;
      select.change();
      assert.deepEqual([...classes], [`icons-list--${view}`]);
      assert.equal(restored, anchor);
    }
    assert.deepEqual(requested, ["roomy", "cheatsheet", "staggered", "compact"]);
    output.exports.showViewPicker(select, false);
    assert.equal(select.parentElement.hidden, true);
  });

  test("rapid layout selections animate cards without capturing the webview", () => {
    let captures = 0;
    let pending;
    const document = {
      addEventListener() {},
      startViewTransition(update) {
        captures++;
        pending = { update, skipped: false, skipTransition() { this.skipped = true; }, ready: Promise.resolve(), finished: new Promise(() => {}) };
        return pending;
      },
    };
    const load = (name, dependencies) => {
      const output = { exports: {} };
      const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", name), "utf8"), { format: "cjs" }).code;
      vm.runInNewContext(code, {
        module: output, exports: output.exports, document, window: { innerHeight: 700, addEventListener() {} },
        require: (name) => dependencies[name] ?? { reducedMotion: () => false },
        IntersectionObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} },
      });
      return output.exports;
    };
    const cardModule = load("cardList.js", {});
    const toolbar = load("toolbar.js", {
      "./cardList.js": cardModule,
      "./combobox.js": { enhanceSelect() {} },
      "./sanitize.js": { cleanSvg: () => null },
    });
    let top = 10;
    const animations = [];
    const card = {
      style: {}, dataset: {},
      getBoundingClientRect: () => ({ left: 0, top, bottom: top + 40 }),
      animate(frames, options) {
        const animation = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };
        animations.push(animation);
        return animation;
      },
    };
    const classes = new Set();
    const list = { children: [card], classList: {
      add: (name) => classes.add(name), remove: (...names) => names.forEach((name) => classes.delete(name)), contains: (name) => classes.has(name),
    } };
    const cards = cardModule.createCardList({ list });
    const applied = [];
    cards.captureLayoutAnchor = () => null;
    cards.syncLayout = () => { applied.push(select.value); top += 20; };
    const select = { value: "staggered", dataset: {}, options: [], parentElement: { querySelector: () => null }, addEventListener(_, handler) { this.change = handler; } };
    const requested = [];
    toolbar.bindViewSelect(select, cards, (view) => requested.push(view));
    select.value = "cheatsheet";
    select.change();
    select.value = "compact";
    select.change();
    assert.deepEqual(requested, ["cheatsheet", "compact"]);
    assert.deepEqual(applied, ["cheatsheet", "compact"]);
    assert.equal(captures, 0);
    assert.equal(animations.length, 2);
    assert.equal(animations[0].cancelled, true);
    assert.equal(animations[1].cancelled, false);
    assert.equal(animations[1].frames[0].translate, "0px -20px");
    assert.equal(animations[1].options.duration, 220);
    cards.animateLayout(() => { top += 20; }, false);
    assert.equal(animations[1].cancelled, true);
    assert.equal(animations.length, 2);
    let updates = 0;
    cards.withTransition(() => { updates++; });
    cards.animateLayout(() => { top += 20; }, false);
    assert.equal(pending.skipped, true);
    assert.equal(updates, 1, "an interrupted filter update must not be lost");
    pending.update();
    assert.equal(updates, 1, "the delayed callback must not apply twice");
  });

  for (const mode of ["compact", "roomy", "cheatsheet"]) test(`resizing a deep virtual ${mode} window preserves the selected anchor and keyboard navigation`, () => {
    const output = { exports: {} };
    let size = 25;
    const columns = () => size < 80 ? 4 : 2;
    const height = () => size + 30;
    const frames = new Map();
    const timers = [];
    let frameId = 0;
    const window = {
      innerHeight: 700, scrollY: 0, addEventListener() {},
      scrollBy({ top }) { this.scrollY += top; },
    };
    const document = {
      activeElement: null, addEventListener() {}, querySelector: () => null,
      documentElement: { scrollTo({ top }) { window.scrollY = top; } },
    };
    const classNames = new Set([`icons-list--${mode}`]);
    const classes = (names = classNames) => ({
      add: (name) => names.add(name), remove: (name) => names.delete(name),
      toggle(name, active) { if (active) names.add(name); else names.delete(name); },
      contains: (name) => names.has(name),
    });
    const list = {
      clientWidth: 360, className: `icons-list icons-list--${mode}`, children: [],
      classList: classes(),
      style: { paddingTop: "0", paddingBottom: "0", setProperty(_, value) { size = parseFloat(value); } },
      get firstElementChild() { return this.children[0]; },
      get lastElementChild() { return this.children.at(-1); },
      getBoundingClientRect: () => ({ top: -window.scrollY }),
      append(...cards) { for (const card of cards) { card.parentNode = this; this.children.push(card); } },
      prepend(...cards) { for (const card of cards) card.parentNode = this; this.children.unshift(...cards); },
      replaceChildren(...cards) { for (const card of this.children) card.parentNode = null; this.children = []; this.append(...cards); },
    };
    const createCard = (id) => ({
      id, attributes: {}, style: {}, classList: classes(new Set()),
      setAttribute(key, value) { this.attributes[key] = String(value); },
      getAttribute(key) { return this.attributes[key]; },
      get isConnected() { return this.parentNode === list; },
      get offsetHeight() { return height(); },
      get offsetTop() { return parseFloat(list.style.paddingTop) + Math.floor(list.children.indexOf(this) / columns()) * (height() + 8); },
      getBoundingClientRect() { const top = this.offsetTop - window.scrollY; return { top, bottom: top + height(), height: height() }; },
      remove() { list.children.splice(list.children.indexOf(this), 1); this.parentNode = null; },
      focus() { document.activeElement = this; },
    });
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "cardList.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports, document, window,
      require: () => ({ reducedMotion: () => true }),
      getComputedStyle: () => ({ display: "grid", gridTemplateColumns: Array(columns() * (mode === "cheatsheet" ? 2 : 1)).fill("80px").join(" "), rowGap: "8px", getPropertyValue: () => `${size}px` }),
      IntersectionObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} },
      requestAnimationFrame: (callback) => { frames.set(++frameId, callback); return frameId; },
      setTimeout: (callback) => { timers.push(callback); return timers.length; }, clearTimeout() {},
    });
    const activity = [];
    const cards = output.exports.createCardList({
      list, keyOf: (id) => id, createCard, updateCard: () => false, tooltip: { hide() {} },
      onLayoutActivity: (active) => activity.push(active),
    });
    cards.render(Array.from({ length: 100000 }, (_, id) => id), { animate: false });
    cards.navigate({ key: "End", preventDefault() {} }, list.firstElementChild);
    assert.equal(document.activeElement.id, 99999);
    const selected = document.activeElement;
    cards.select(selected);
    // A taller info panel must not rebuild the cards: a click that is in progress would be lost.
    const { replaceChildren } = list;
    let rebuilds = 0;
    list.replaceChildren = (...items) => { rebuilds++; replaceChildren.apply(list, items); };
    document.querySelector = () => ({ getBoundingClientRect: () => ({ bottom: 200 }) });
    cards.syncLayout();
    assert.equal(rebuilds, 0);
    document.querySelector = () => null;
    cards.syncLayout();
    list.replaceChildren = replaceChildren;
    const anchor = cards.captureLayoutAnchor();
    for (const next of [60, 100, 150, 80, 25, 0, 50]) {
      cards.resizeIcons(next);
      assert.equal(cards.isVirtual(), true);
      assert(list.children.length < 300);
      assert(list.children.includes(selected));
      assert.equal(document.activeElement, selected);
      assert(Math.abs(selected.getBoundingClientRect().top - anchor.top) < 1);
      for (let index = 1; index < list.children.length; index++) assert.equal(list.children[index].id, list.children[index - 1].id + 1);
    }
    assert.equal(activity.at(-1), true);
    classNames.add("icons-list--transitioning");
    timers.at(-1)();
    assert.equal(activity.at(-1), true);
    classNames.delete("icons-list--transitioning");
    cards.resizeIcons(60);
    timers.at(-1)();
    assert.equal(activity.at(-1), false);
    cards.navigate({ key: "Home", preventDefault() {} }, selected);
    assert.equal(document.activeElement.id, 0);
    const focused = document.activeElement;
    for (const id of [60001, 99999, 0]) {
      assert.equal(cards.reveal(id), true);
      const revealed = list.children.find((card) => card.id === id);
      assert(revealed);
      const rect = revealed.getBoundingClientRect();
      assert(rect.top >= 0 && rect.bottom <= window.innerHeight, "revealed card must be fully visible");
      assert.equal(document.activeElement, focused, "Reveal must not change the selection through focus");
      assert(list.children.length < 300, "Reveal must preserve windowed rendering");
    }
    const scrollY = window.scrollY;
    assert.equal(cards.reveal(-1), false);
    assert.equal(window.scrollY, scrollY);
    cards.setCompared(60001);
    cards.reveal(60001);
    const compared = list.children.find((card) => card.id === 60001);
    assert(compared.classList.contains("compared"), "offscreen compared cards must be marked when rendered");
    cards.setCompared(60002);
    assert(!compared.classList.contains("compared"), "replacing the comparison must clear the old marker");
    assert(list.children.find((card) => card.id === 60002).classList.contains("compared"));
    cards.render([], { animate: false });
    cards.render(Array.from({ length: 100000 }, (_, id) => id), { animate: false });
    cards.reveal(60002);
    assert(list.children.find((card) => card.id === 60002).classList.contains("compared"), "filtering must preserve the compared identity");
    cards.setCompared(undefined);
    assert(list.children.every((card) => !card.classList.contains("compared")), "closing must clear the marker");
  });

  test("Reveal clears filters only for hidden targets in both views and reports removed items", () => {
    for (const file of ["events.js", "animationsView.js"]) {
      const source = fs.readFileSync(path.join(root, "media", file), "utf8");
      const start = source.indexOf('case "Reveal"');
      const end = source.indexOf(file === "events.js" ? '\n      case "' : '\n    case "', start + 1);
      const handler = `switch (type) { ${source.slice(start, end)} }`;
      const icon = { name: "sample", family: "test" };
      let exists = true;
      let visible = true;
      let renders = 0;
      const changes = [];
      const messages = [];
      const context = {
        type: "Reveal", value: "spin", contextIcon: icon,
        findIcon: () => exists && icon, findAnimation: () => exists && { id: "spin" },
        iconKey: ({ name, family }) => `${family}\0${name}`,
        cardList: { reveal: () => visible },
        dom: { search: { value: "missing" }, family: { value: "other" }, category: { value: "other" } },
        setViewState: (key, value) => changes.push([key, value]),
        setState: (key, value) => changes.push([key, value]),
        renderCategoryOptions() {},
        refresh() { renders++; visible = true; },
        post: (type) => messages.push(type),
      };
      vm.runInNewContext(handler, context);
      assert.equal(changes.length, 0);
      assert.equal(renders, 0);
      visible = false;
      vm.runInNewContext(handler, context);
      assert.equal(renders, 1);
      assert.equal(context.dom.search.value, "");
      assert(changes.some(([key, value]) => key === "searchText" && value === ""));
      for (const key of file === "events.js" ? ["showOnlyFavoriteIcons", "showOnlyRecentIcons"] : ["showOnlyFavorites", "showOnlyRecents"]) {
        assert(changes.some(([changed, value]) => changed === key && value === false));
      }
      assert.equal(messages.length, 0);
      exists = false;
      vm.runInNewContext(handler, context);
      assert.deepEqual(messages, ["REVEAL_ERROR"]);
      assert.equal(renders, 1, "removed items must not reset filters");
    }
  });

  test("animation Reveal forwards the preview identity and reports unavailable previews or removed animations", async () => {
    const { view, errors } = fixture();
    const posted = [];
    view._view = { webview: { postMessage: async (message) => { posted.push(message); return true; } } };
    await view.reveal("spin");
    assert.equal(posted[0].type, "Reveal");
    assert.equal(posted[0].value, "spin");
    await view.onDidReceiveMessage({ type: "REVEAL_ERROR" });
    assert.match(errors[0], /no longer available/);
    await view.reveal(undefined);
    assert.match(errors[1], /preview is unavailable/);
    assert.equal(posted.length, 1);
    view._view = undefined;
    await view.reveal("spin");
    assert.match(errors[2], /preview is unavailable/);
  });

  test("search reserves most of the row before showing optional buttons", () => {
    const output = { exports: {} };
    const button = () => {
      const classes = new Set();
      return { classes, classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) }, getBoundingClientRect: () => ({ width: 32 }), contains: () => false };
    };
    const toggle = button();
    const actions = Array.from({ length: 4 }, button);
    const container = { clientWidth: 340, querySelectorAll: () => [toggle, ...actions], closest: () => ({}) };
    const input = { closest: () => container };
    let resize;
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "toolbar.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports, require: () => ({}), document: {},
      getComputedStyle: () => ({ minWidth: "112px", display: "block" }),
      ResizeObserver: class { constructor(callback) { resize = callback; } observe() {} },
      MutationObserver: class { observe() {} },
    });
    output.exports.bindSearchRow(input, toggle);
    const check = () => {
      const visibleButtons = actions.filter(({ classes }) => !classes.has("search-action--overflow")).length;
      const searchWidth = container.clientWidth - 32 - visibleButtons * 32;
      assert(searchWidth >= Math.min(container.clientWidth - 32, Math.max(112, container.clientWidth * 0.6)));
      assert.equal(toggle.classes.size, 0);
      return visibleButtons;
    };
    assert.equal(check(), 3);
    container.clientWidth = 400;
    resize();
    assert.equal(check(), 4);
    container.clientWidth = 140;
    resize();
    assert.equal(check(), 0);
  });

  test("search results show filtered and total counts or the unfiltered total", () => {
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "toolbar.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: () => ({}) });
    const count = {};
    for (const [filtered, total, collection, expected] of [
      [41, 200, undefined, "Search results: 41 / 200"], [200, 200, undefined, "Total: 200"],
      [0, 200, undefined, "Search results: 0 / 200"], [0, 0, undefined, "Total: 0"],
      [10, 200, 10, "Total: 10 / 200"], [4, 200, 10, "Search results: 4 / 10 / 200"],
      [0, 200, 0, "Total: 0 / 200"], [0, 200, 10, "Search results: 0 / 10 / 200"],
      [3, 200, 3, "Total: 3 / 200"], [1, 200, 3, "Search results: 1 / 3 / 200"],
    ]) {
      output.exports.showResultCount(count, filtered, total, collection);
      assert.equal(count.textContent, expected);
    }
  });

  test("collection counts exclude unavailable items before applying search and category filters in both views", () => {
    const toolbar = { exports: {} };
    const transform = (file) => require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", file), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(transform("toolbar.js"), { module: toolbar, exports: toolbar.exports, require: () => ({}) });
    const icons = [
      { name: "apple", label: "Apple", family: "fruit", categories: ["food"] },
      { name: "boat", label: "Boat", family: "travel", categories: ["vehicle"] },
      { name: "car", label: "Car", family: "travel", categories: ["vehicle"] },
    ];
    const viewState = {
      favoriteIcons: [{ name: "apple", family: "fruit" }, { name: "boat", family: "travel" }, { name: "missing", family: "disabled" }],
      recentIcons: [{ name: "boat", family: "travel" }, { name: "missing", family: "disabled" }],
      showOnlyFavoriteIcons: true, showOnlyRecentIcons: false, iconFamily: "all", iconCategory: "all",
      searchText: "", sortByFeature: true,
    };
    const key = ({ family, name }) => `${family}\0${name}`;
    const search = { sanitize: (s) => String(s ?? "").toLowerCase(), normalize: (s) => String(s ?? "").toLowerCase(), compareLabels: (a, b) => a.localeCompare(b), sortBySearch: (items) => items };
    const filter = { exports: {} };
    vm.runInNewContext(transform("filter.js"), {
      module: filter, exports: filter.exports,
      require: (name) => name === "./state.js" ? { icons, viewState, iconKey: key } : search,
    });
    const output = {};
    const renderSource = fs.readFileSync(path.join(root, "media", "render.js"), "utf8");
    const iconRefresh = renderSource.slice(renderSource.indexOf("export const refresh ="), renderSource.indexOf("// Dropdown labels")).replace("export const refresh", "const refresh");
    const iconContext = {
      icons, viewState, catalogReady: true, dom: { search: {}, totalIcons: output },
      ...filter.exports, showResultCount: toolbar.exports.showResultCount,
      cardList: { render(items, options) { options.before(); } },
    };
    vm.runInNewContext(`${iconRefresh}\nthis.refresh = refresh;`, iconContext);
    const check = (expected) => {
      iconContext.refresh(false);
      assert.equal(output.textContent, expected);
    };
    check("Total: 2 / 3");
    viewState.iconCategory = "food";
    check("Search results: 1 / 2 / 3");
    viewState.iconCategory = "all";
    viewState.searchText = "missing";
    check("Search results: 0 / 2 / 3");
    viewState.showOnlyRecentIcons = true;
    viewState.searchText = "";
    check("Total: 1 / 3");
    viewState.iconFamily = "fruit";
    check("Search results: 0 / 1 / 3");
    viewState.showOnlyRecentIcons = false;
    viewState.showOnlyFavoriteIcons = false;
    viewState.iconFamily = "all";
    check("Total: 3");
    viewState.iconCategory = "food";
    check("Search results: 1 / 3");

    const source = fs.readFileSync(path.join(root, "media", "animationsView.js"), "utf8");
    const collection = source.slice(source.indexOf("const collection ="), source.indexOf("// ---------- Categories ----------"));
    const animations = [
      { id: "spin", label: "Spin", categories: ["motion"], keywords: [] },
      { id: "fade", label: "Fade", categories: ["opacity"], keywords: [] },
      { id: "bounce", label: "Bounce", categories: ["motion"], keywords: [] },
    ];
    const context = {
      animations, favoriteIds: new Set(["spin", "fade", "missing"]), recents: ["fade", "missing"],
      state: { showOnlyFavorites: true, showOnlyRecents: false, category: "all", searchText: "", sortByFeature: true },
      findAnimation: (id) => animations.find((item) => item.id === id),
      dom: { search: {}, total: output }, showResultCount: toolbar.exports.showResultCount,
      cardList: { render(items, options) { options.before(); } },
      setState: (key, value) => { context.state[key] = value; },
      ...search,
    };
    const animationRefresh = source.slice(source.indexOf("const refresh ="), source.indexOf("/** Builds the cards again"));
    vm.runInNewContext(`${collection}\n${animationRefresh}\nthis.refresh = refresh;`, context);
    const checkAnimations = (expected) => {
      context.refresh(false);
      assert.equal(output.textContent, expected);
    };
    checkAnimations("Total: 2 / 3");
    context.state.category = "motion";
    checkAnimations("Search results: 1 / 2 / 3");
    context.state.category = "all";
    context.state.searchText = "missing";
    checkAnimations("Search results: 0 / 2 / 3");
    context.state.showOnlyRecents = true;
    context.state.searchText = "";
    checkAnimations("Total: 1 / 3");
    context.state.category = "motion";
    checkAnimations("Search results: 0 / 1 / 3");
    context.state.showOnlyRecents = false;
    context.state.showOnlyFavorites = false;
    context.state.category = "all";
    checkAnimations("Total: 3");
    context.state.category = "opacity";
    checkAnimations("Search results: 1 / 3");
  });

  test("both view templates place the result count after the search row", () => {
    const f = fixture();
    const webview = { cspSource: "test", asWebviewUri: (uri) => uri.toString() };
    const iconHtml = f.load("src\\IconView_Sidebar\\WebView.ts").default(webview, f.uri(root), [], {
      iconFamily: "all", iconSize: 32, searchText: "", copySnippetAs: "svg", viewType: "compact", showIconName: true,
    }, []);
    const animationHtml = f.load("src\\AnimationView_Sidebar\\WebView.ts").getAnimationsView(webview, f.uri(root));
    for (const html of [iconHtml, animationHtml]) {
      assert.equal((html.match(/id="total-icons"/g) ?? []).length, 1);
      assert.match(html, /<\/div>\s*<output id="total-icons" class="search-results-count" for="search-icon-textbox"><\/output>/);
    }
  });

  test("narrow controls start collapsed but retain manual expansion until the breakpoint changes", () => {
    const output = { exports: {} };
    const media = { matches: true, addEventListener(_, listener) { this.change = listener; } };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "toolbar.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: () => ({}), matchMedia: () => media });
    const attributes = {};
    const toggle = {
      setAttribute: (key, value) => { attributes[key] = value; },
      getAttribute: (key) => attributes[key],
      addEventListener(_, listener) { this.click = listener; },
    };
    const options = { hidden: false };
    const { bindCollapse, showCollapsed } = output.exports;
    bindCollapse(toggle, options);
    assert.equal(options.hidden, true);
    toggle.click();
    assert.equal(options.hidden, false);
    showCollapsed(toggle, options, false);
    assert.equal(options.hidden, false);
    media.matches = false;
    media.change();
    assert.equal(options.hidden, false);
    media.matches = true;
    media.change();
    assert.equal(options.hidden, true);
    toggle.click();
    assert.equal(attributes["aria-expanded"], "true");
  });

  test("both views expose sorting directly in their title menu", () => {
    const { commands, menus, submenus } = require("../package.json").contributes;
    assert.equal(submenus?.some(({ id }) => id === "font-awesome.sort") ?? false, false);
    const entries = menus["view/title"].filter(({ command }) => /(?:sortAnimations|SortBy)/.test(command ?? ""));
    assert.equal(entries.length, 12);
    assert(entries.every(({ command }) => /Sort By: (Featured|Alphabetical|Randomize)$/.test(commands.find((item) => item.command === command).title)));
  });

  test("both title menus group infrequent actions without hiding their toggles", () => {
    const { commands, menus, submenus } = require("../package.json").contributes;
    const title = menus["view/title"];
    const manage = [
      ["icons-view", "manageIcons", ["downloadZip", "editIconMeta", "editAnimations", "addCustomIconsFolder", "manageIconFamilies", "clearRecentIcons", "clearFavorites"]],
      ["animations-view", "manageAnimations", ["editAnimations", "clearAnimationRecents", "clearAnimationFavorites"]],
    ];
    for (const [view, name, actions] of manage) {
      const id = `font-awesome.${name}`;
      assert(submenus.some((item) => item.id === id));
      assert.equal(title.find((item) => item.submenu === id).when, `view == font-awesome.${view}`);
      assert.deepEqual(menus[id].map((item) => item.command), actions.map((action) => `font-awesome.${action}`));
      assert(menus[id].every((item) => commands.some((command) => command.command === item.command)));
      const firstClear = menus[id].find((item) => item.command.includes("clear"));
      assert.notEqual(firstClear.group.split("@")[0], menus[id][0].group.split("@")[0]);
    }
    const help = "font-awesome.settingsAndHelp";
    assert(submenus.some((item) => item.id === help));
    assert.equal(title.find((item) => item.submenu === help).when,
      "view == font-awesome.icons-view || view == font-awesome.animations-view");
    assert.deepEqual(menus[help].map((item) => item.command), ["font-awesome.openSettings", "font-awesome.openWalkthrough"]);
    for (const action of ["showIconName", "hideIconName", "showAnimationName", "hideAnimationName", "togglePlayAllAnimations", "disablePlayAllAnimations"]) {
      assert(title.some((item) => item.command === `font-awesome.${action}`));
    }
    for (const [, , actions] of manage) {
      for (const action of actions) assert(!title.some((item) => item.command === `font-awesome.${action}`));
    }
    const preferences = "font-awesome.preferences";
    assert(submenus.some((item) => item.id === preferences));
    assert.equal(title.find((item) => item.submenu === preferences).when,
      "view == font-awesome.icons-view || view == font-awesome.animations-view");
    for (const { command } of menus[preferences]) assert(!title.some((item) => item.command === command));
  });

  test("animation favorites synchronize with the icons dropdown and its persisted toggle", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const view = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const sent = [];
    view._view = { webview: { postMessage: (message) => { sent.push(message); return Promise.resolve(true); } } };
    f.view._icons = view;
    await f.view.onDidReceiveMessage({ type: "SET_FAVORITES", payload: { value: ["spin"] } });
    assert.deepEqual(sent.at(-1).value, { ids: ["spin"], only: false });
    await view.setFavoriteAnimationsOnly(true);
    assert.equal(f.global.get("favoriteAnimationsOnly"), true);
    assert.equal(f.contexts.get("favoriteAnimationsOnly"), true);
    assert.deepEqual(sent.at(-1).value, { ids: ["spin"], only: true });
    await f.view.clearCollection(true);
    assert.deepEqual(sent.at(-1).value, { ids: [], only: true });
    await view.setFavoriteAnimationsOnly(false);
    assert.equal(sent.at(-1).value.only, false);
  });

  test("favorite animation filtering preserves the current animation and supplies a disabled empty hint", () => {
    class Element {
      constructor() { this.children = []; this.dataset = {}; this.style = {}; }
      append(...items) { this.children.push(...items); }
      setAttribute() {}
    }
    class Option extends Element {
      constructor(label = "", value = "") { super(); this.label = label; this.value = value; }
    }
    const button = new Element();
    const select = new Element();
    select.querySelector = () => button;
    select.replaceChildren = (...children) => { select.children = children; };
    const document = {
      getElementById: () => select,
      createElement: (tag) => tag === "option" ? new Option() : new Element(),
      adoptedStyleSheets: [],
      documentElement: { dataset: {} },
    };
    const viewState = { iconAnimation: "spin", favoriteAnimationsOnly: false };
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "animations.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports, document, HTMLOptionElement: Option, Option,
      CSSStyleSheet: class { replaceSync(value) { this.value = value; this.writes = (this.writes ?? 0) + 1; } },
      require: (name) => name.includes("state") ? { viewState } : { cleanSvg: () => new Element() },
    });
    const { setAnimations, setAnimationFavorites, selectedAnimation } = output.exports;
    setAnimations([{ id: "none", label: "No Animation" }, { id: "spin", label: "Spin", previewCss: "spin-css", optionPreviewCss: "spin-option" }, { id: "beat", label: "Beat", optionPreviewCss: "beat-option" }]);
    const writes = document.adoptedStyleSheets[0].writes;
    assert.equal(document.adoptedStyleSheets[1].value, "\nspin-option\nbeat-option");
    assert.equal(select.children.find((option) => option.value === "spin").children[0].dataset.animationPreview, "spin");
    assert.equal(select.children.find((option) => option.value === "none").children[0].dataset.animationPreview, undefined);
    setAnimationFavorites(["beat"], true);
    assert.deepEqual(select.children.filter((option) => option instanceof Option && !option.hidden).map((option) => option.value), ["none", "@sync", "beat"]);
    assert.equal(select.children.find((option) => option.value === "spin").hidden, true);
    assert.equal(select.value, "spin");
    assert.equal(selectedAnimation().id, "spin");
    setAnimationFavorites([], true);
    const hint = select.children.find((option) => option.disabled);
    assert.match(hint.label, /favorite animations.*Animations view/i);
    assert.equal(select.value, "spin");
    setAnimationFavorites([], false);
    assert.equal(select.children.find((option) => option.value === "spin").hidden, undefined);
    assert.equal(document.adoptedStyleSheets[0].writes, writes, "favorite changes must not replace the animation stylesheet");
    setAnimations([{ id: "spin", label: "Spin", previewCss: "updated-spin-css" }]);
    assert.equal(document.adoptedStyleSheets[0].value, "updated-spin-css");
    assert.equal(document.adoptedStyleSheets[0].writes, writes + 1);
    assert.equal(document.adoptedStyleSheets[1].value, "");

    viewState.iconAnimation = "@sync";
    viewState.syncedAnimation = "beat";
    setAnimations([{ id: "none", label: "No Animation" }, { id: "spin", label: "Spin", previewCss: "spin-css" }, { id: "beat", label: "Beat", previewCss: "beat-css" }]);
    assert.equal(select.value, "@sync");
    assert.equal(selectedAnimation().id, "beat");
    assert.equal(document.adoptedStyleSheets[0].value, "beat-css");
    viewState.syncedAnimation = "removed";
    assert.equal(selectedAnimation().id, "spin");
  });

  test("selecting an animation card updates the synced animation of the icons view", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const view = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, []);
    const sent = [];
    view._view = { webview: { postMessage: (message) => { sent.push(message); return Promise.resolve(true); } } };
    f.view._icons = view;
    view.setViewState("iconAnimation", "@sync");
    await f.view.onDidReceiveMessage({ type: "SET_VIEW_STATE", payload: { key: "selectedId", value: "beat" } });
    assert.deepEqual(sent.at(-1), { type: "UpdateSyncedAnimation", value: "beat" });
    assert.equal(view.viewState.syncedAnimation, "beat");
    assert.equal(view.selectedAnimation.id, "beat");
  });

  test("icons view repeats entrance and exit previews so the icon does not stay hidden", () => {
    const f = fixture();
    const { getAnimationData } = f.load("src\\IconView_Sidebar\\WebView.ts");
    const once = f.items.find(({ categories }) => categories?.includes("exit"));
    const [, option] = getAnimationData([once]);
    for (const css of [option.previewCss, option.optionPreviewCss, option.comparisonCss]) {
      assert.match(css, /animation-iteration-count: infinite/);
    }
  });

  test("dropdown previews use isolated hover targets and keyframes for each animation", () => {
    const f = fixture();
    const { getAnimationData } = f.load("src\\IconView_Sidebar\\WebView.ts");
    const items = f.items.filter(({ id }) => ["spin", "beat"].includes(id));
    const [none, ...options] = getAnimationData(items);
    assert.equal(none.optionPreviewCss, undefined);
    for (const option of options) {
      assert.match(option.optionPreviewCss, new RegExp(`html:not\\(\\.reduce-motion\\) \\.combo-popup--rich \\.combo-option:hover > svg\\[data-animation-preview="${option.id}"\\]`));
      assert.match(option.optionPreviewCss, new RegExp(`@keyframes dropdown-${option.id}_`));
      assert.match(option.optionPreviewCss, /prefers-reduced-motion: no-preference/);
      assert.doesNotMatch(option.optionPreviewCss, /--icon-animation-space/);
    }
  });

  test("animation favorites update cards in place and only rerender a changed favorites filter", () => {
    const source = fs.readFileSync(path.join(root, "media", "animationsView.js"), "utf8");
    const helper = source.match(/const syncFavorites = \(items\) => \{[\s\S]*?\n\};/)[0];
    const cards = [{ dataset: { animation: "spin" } }, { dataset: { animation: "beat" } }];
    const renders = [];
    const updates = [];
    const context = {
      favoriteIds: new Set(), state: { showOnlyFavorites: false },
      dom: { list: { children: cards } },
      setFavorites(items) { context.favoriteIds = new Set(items); },
      findAnimation: (id) => ({ id, label: id }),
      showFavorite: (card, label, favorite) => updates.push({ card, favorite }),
      showRecentAction() {},
      refresh: (_, options) => renders.push(options),
    };
    vm.runInNewContext(`${helper}\nthis.syncFavorites = syncFavorites;`, context);
    context.syncFavorites(["spin"]);
    assert.equal(renders.length, 0);
    assert.equal(updates[0].favorite, true);
    assert.equal(updates[1].favorite, false);
    context.state.showOnlyFavorites = true;
    context.syncFavorites(["spin"]);
    assert.equal(renders.length, 0, "the persisted echo must not rerender cards");
    context.syncFavorites([]);
    assert.equal(renders.length, 1);
    assert.equal(renders[0].animate, false);
    assert.equal(renders[0].preserveFocus, true);
  });

  test("newer card renders supersede delayed category transitions", () => {
    const output = { exports: {} };
    const pending = [];
    const document = {
      addEventListener() {}, querySelector: () => null,
      createDocumentFragment: () => ({ append() {} }),
      documentElement: { scrollTo() {} },
      startViewTransition: (update) => {
        const transition = { update, skipped: false, skipTransition() { this.skipped = true; }, ready: Promise.resolve(), finished: new Promise(() => {}) };
        pending.push(transition);
        return transition;
      },
    };
    const window = { addEventListener() {}, innerHeight: 700, scrollY: 0 };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "cardList.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports, document, window,
      require: () => ({ reducedMotion: () => false }),
      getComputedStyle: () => ({ display: "block", getPropertyValue: () => "" }),
      IntersectionObserver: class { observe() {} disconnect() {} },
      ResizeObserver: class { observe() {} },
    });
    const list = { clientWidth: 100, className: "", children: [], style: {}, classList: { add() {}, remove() {} }, replaceChildren() {}, append() {} };
    const cards = output.exports.createCardList({ list, tooltip: { hide() {} } });
    const applied = [];
    cards.render([], { after: () => applied.push("initial") });
    cards.render([], { after: () => applied.push("old") });
    cards.render([], { after: () => applied.push("new") });
    assert.equal(pending[0].skipped, true);
    pending[1].update();
    pending[0].update();
    assert.deepEqual(applied, ["initial", "new"]);
    cards.render([], { after: () => applied.push("stale") });
    cards.render([], { animate: false, after: () => applied.push("direct") });
    pending[2].update();
    assert.deepEqual(applied, ["initial", "new", "direct"]);
  });

  test("selecting a preview outside the filtered cards clears the old card selection", () => {
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "cardList.js"), "utf8"), { format: "cjs" }).code;
    const document = { addEventListener() {}, querySelector: () => null };
    const window = { addEventListener() {}, innerHeight: 700 };
    vm.runInNewContext(code, {
      module: output, exports: output.exports, document, window,
      require: () => ({ reducedMotion: () => true }),
      IntersectionObserver: class { observe() {} disconnect() {} },
      ResizeObserver: class { observe() {} },
    });
    const list = { clientWidth: 100 };
    const cards = output.exports.createCardList({ list });
    const selected = new Set();
    const attributes = {};
    const card = {
      classList: { add: (value) => selected.add(value), remove: (value) => selected.delete(value) },
      setAttribute: (name, value) => { attributes[name] = value; },
    };
    cards.select(card);
    assert(selected.has("selected"));
    cards.select(null);
    assert(!selected.has("selected"));
    assert.equal(attributes["aria-selected"], "false");
    cards.select(card);
    assert(selected.has("selected"));
    assert.equal(attributes["aria-selected"], "true");
  });

  test("comparison context actions are card-only and ordered before copy actions", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const entries = manifest.contributes.menus["webview/context"];
    const compare = entries.filter(({ command }) => command === "font-awesome.selectForCompare");
    const save = entries.find(({ command }) => command === "font-awesome.saveIcon");
    assert.equal(compare.length, 2);
    assert(compare.every(({ when }) => when.includes("comparisonCard")));
    assert(compare.some(({ when, group }) => when.includes("icons-view") && group === "1_save@2"));
    assert(compare.some(({ when, group }) => when.includes("animations-view") && group === "1_save@1"));
    assert.equal(save.group, "1_save@1");
  });

  test("editing animations adds new defaults without overwriting existing or unsaved entries", async () => {
    const f = fixture();
    const catalog = JSON.parse(fs.readFileSync(path.join(root, "media", "animate.json"), "utf8"));
    const complete = JSON.parse(f.animations.addMissingDefaults('{"spin":{"hidden":true}}', catalog));
    assert.deepEqual(complete.spin, { hidden: true });
    assert.deepEqual(Object.keys(complete).sort(), Object.keys(catalog).sort());
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fa-animations-"));
    try {
      const defaultsFile = path.join(directory, "defaults.json");
      const userDir = path.join(directory, "user");
      fs.mkdirSync(userDir);
      const userFile = path.join(userDir, "animate.json");
      const entry = (value) => ({ css: { ".animate-demo": { animation: value } } });
      const defaults = { demo: entry("new 1s"), added: entry("added 1s"), hidden: entry("hidden 1s") };
      fs.writeFileSync(defaultsFile, JSON.stringify(defaults));
      const disk = JSON.stringify({ demo: entry("custom 1s"), hidden: { hidden: true } }, null, 2);
      fs.writeFileSync(userFile, disk);
      let text = disk.replace("custom 1s", "unsaved 2s");
      const document = { uri: f.uri(userFile), isDirty: true, getText: () => text, positionAt: (offset) => offset };
      let shown;
      let edits = 0;
      f.vscode.Range = class { constructor(start, end) { this.start = start; this.end = end; } };
      f.vscode.WorkspaceEdit = class { replace(uri, range, replacement) { this.replacement = replacement; } };
      f.vscode.workspace.openTextDocument = async () => document;
      f.vscode.workspace.applyEdit = async (edit) => { edits++; text = edit.replacement; return true; };
      f.vscode.window.showTextDocument = async (doc, options) => { shown = { doc, options }; };
      f.vscode.window.showWarningMessage = async () => undefined;
      const store = new f.animations.AnimationStore(defaultsFile, f.uri(userDir));
      await store.edit("added");
      assert.deepEqual(JSON.parse(text), { demo: entry("unsaved 2s"), hidden: { hidden: true }, added: defaults.added });
      assert.equal(fs.readFileSync(userFile, "utf8"), disk);
      assert.equal(shown.options.selection.start, text.indexOf('"added"'));
      await store.edit();
      assert.equal(edits, 1);
      defaults.demo.categories = ["attention"];
      defaults.demo.keywords = ["pulse", "beat"];
      fs.writeFileSync(defaultsFile, JSON.stringify(defaults));
      await store.edit();
      assert.deepEqual(JSON.parse(text).demo, { ...entry("unsaved 2s"), categories: ["attention"], keywords: ["pulse", "beat"] });
      await store.edit();
      assert.equal(edits, 2);
      document.isDirty = false;
      fs.writeFileSync(userFile, JSON.stringify({ demo: { ...entry("disk 3s"), categories: [], keywords: ["custom"] }, added: defaults.added, hidden: { hidden: true } }));
      await store.edit();
      assert.equal(JSON.parse(text).demo.css[".animate-demo"].animation, "disk 3s");
      assert.deepEqual(JSON.parse(text).demo.categories, []);
      assert.deepEqual(JSON.parse(text).demo.keywords, ["custom"]);
      document.isDirty = true;
      text = "{ invalid";
      await store.edit();
      assert.equal(text, "{ invalid");
      assert(f.errors.some((error) => typeof error === "string" && error.includes("Could not add missing default animations")));
      assert.equal(shown.doc, document);
      text = disk;
      f.vscode.workspace.applyEdit = async () => false;
      await store.edit();
      assert.equal(text, disk);
      assert(f.errors.some((error) => typeof error === "string" && error.includes("document could not be updated")));
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test("missing animation metadata is backfilled without replacing explicit metadata or hidden entries", () => {
    const { animations } = fixture();
    const defaults = { demo: { categories: ["attention"], keywords: ["beat"] }, hidden: { categories: ["exit"], keywords: ["hide"] } };
    const source = '{"demo": { "css": {}, "keywords": [] }, "hidden": {"hidden": true}}';
    const result = animations.addMissingDefaults(source, defaults);
    assert.deepEqual(JSON.parse(result), { demo: { categories: ["attention"], css: {}, keywords: [] }, hidden: { hidden: true } });
    assert.equal(animations.addMissingDefaults(result, defaults), result);
  });

  test("icon comparison keeps the newest request and survives webview recreation while loading", async () => {
    const f = fixture();
    const pending = new Map();
    f.stubs["iconFiles.ts"].withSvg = (icon) => new Promise((resolve) => pending.set(icon.name, resolve));
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const icons = ["first", "second"].map((name) => ({ name, family: "test", categories: ["shapes"], keywords: [] }));
    const view = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, icons);
    const sent = [];
    view._view = { webview: { postMessage: (message) => { sent.push(message); return Promise.resolve(true); } } };
    const input = (name) => ({ icon: { name, family: "test" }, label: name, size: 32, inverted: false, animationId: "none", pauseOnHover: false });
    const first = view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: input("first") } });
    const second = view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: input("second") } });
    pending.get("second")({ ...icons[1], svg });
    await second;
    pending.get("first")({ ...icons[0], svg });
    await first;
    assert.equal(view._comparison.label, "second");
    assert.deepEqual(view._comparison.icon.categories, ["shapes"]);
    assert.equal(view._comparison.icon.svg, svg);
    assert.equal(sent.at(-1).value.label, "second");

    const loading = view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: input("first") } });
    view._view = { webview: { postMessage: (message) => { sent.push(message); return Promise.resolve(true); } } };
    pending.get("first")({ ...icons[0], svg });
    await loading;
    assert.equal(sent.at(-1).value.label, "first");
    const cancelled = view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: input("second") } });
    await view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: null } });
    pending.get("second")({ ...icons[1], svg });
    await cancelled;
    assert.equal(view._comparison, undefined);
  });

  test("comparison snapshots preserve animation settings and are isolated from later changes", async () => {
    const f = fixture();
    const sent = [];
    f.view._view = { webview: { postMessage: (message) => { sent.push(message); return Promise.resolve(true); } } };
    const input = {
      svg, label: "Spin", size: 48, inverted: true, animationId: "spin",
      controls: { duration: 2, direction: "reverse" }, pauseOnHover: true,
    };
    await f.view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: input } });
    const snapshot = sent.at(-1).value;
    assert.equal(snapshot.size, 48);
    assert.equal(snapshot.animationLabel, "Spin");
    assert.equal(snapshot.inverted, true);
    assert.equal(snapshot.pauseOnHover, true);
    assert.equal(snapshot.animationDetails.id, "spin");
    assert.match(snapshot.animationDetails.css, /animation-duration:\s*2s/);
    assert.match(snapshot.previewCss, /html \.comparison-icon > svg/);
    assert.match(snapshot.previewCss, /comparison-/);
    assert.match(snapshot.previewCss, /animation-duration:\s*2s/);
    assert.match(snapshot.previewCss, /animation-direction:\s*reverse/);
    assert.doesNotMatch(snapshot.previewCss, /\.selected-icon-image/);

    await f.view.setState("controls", { duration: 5 });
    assert.equal(f.view._comparison.previewCss, snapshot.previewCss);
    assert.equal(f.view._comparison.animationLabel, "Spin");
    await f.view.onDidReceiveMessage({ type: "WEBVIEW_READY" });
    assert.equal(sent.findLast(({ type }) => type === "Init").value.comparison, snapshot);
    assert.equal(f.workspace.values.has("animationsView.comparison"), false);
    assert.equal(f.global.values.has("animationsView.comparison"), false);

    await f.view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: null } });
    assert.equal(f.view._comparison, undefined);
    assert.equal(sent.at(-1).value, undefined);
  });

  test("both comparison views sync preview properties without replacing the pinned identity", async () => {
    const f = fixture();
    const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
    const pinned = { name: "pinned", family: "test", categories: [], keywords: [] };
    const icons = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, [pinned]);
    const iconMessages = [];
    const animationMessages = [];
    icons._view = { webview: { postMessage: (message) => { iconMessages.push(message); return Promise.resolve(true); } } };
    f.view._view = { webview: { postMessage: (message) => { animationMessages.push(message); return Promise.resolve(true); } } };
    const initial = { size: 32, inverted: false, animationId: "spin", pauseOnHover: true };
    await icons.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: { ...initial, icon: pinned, label: "Pinned" } } });
    await f.view.onDidReceiveMessage({ type: "SET_COMPARISON", payload: { value: { ...initial, svg, label: "Spin", controls: {} } } });
    const iconSnapshot = icons._comparison;
    const animationSnapshot = f.view._comparison;
    const next = f.items.find(({ id }) => id !== "spin");
    const change = { size: 80, inverted: true, animationId: next.id, controls: { duration: 3 } };
    const sync = (view, value) => view.onDidReceiveMessage({ type: "SYNC_COMPARISON", payload: { value } });

    await sync(icons, change);
    await sync(f.view, change);
    assert.equal(icons._comparison, iconSnapshot);
    assert.equal(f.view._comparison, animationSnapshot);

    f.stubs["Settings.ts"].Settings.syncComparison = true;
    await sync(icons, change);
    await sync(f.view, change);
    for (const snapshot of [icons._comparison, f.view._comparison]) {
      assert.equal(snapshot.size, 80);
      assert.equal(snapshot.inverted, true);
      assert.equal(snapshot.svg, svg);
      assert.equal(snapshot.pauseOnHover, true);
    }
    assert.equal(icons._comparison.icon.name, "pinned");
    assert.equal(icons._comparison.animationLabel, next.label);
    assert.equal(icons._comparison.label, "Pinned");
    assert.equal(f.view._comparison.animationDetails.id, "spin");
    assert.equal(f.view._comparison.label, "Spin");
    assert.equal(f.view._comparison.previewCss, animationSnapshot.previewCss);
    assert.equal(f.view._comparison.previewSpace, animationSnapshot.previewSpace);
    assert.equal(f.view._comparison.animationLabel, animationSnapshot.animationLabel);
    assert.equal(f.view._comparison.animationDetails, animationSnapshot.animationDetails);
    assert.equal(iconMessages.at(-1).type, "SetComparison");
    assert.equal(animationMessages.at(-1).type, "SetComparison");

    await sync(icons, { ...change, animationId: "none" });
    assert.equal(icons._comparison.previewCss, "");
    assert.equal(icons._comparison.snippetAnimation, undefined);
    await sync(f.view, { ...change, animationId: "none" });
    assert.equal(f.view._comparison.previewCss, animationSnapshot.previewCss);
    assert.equal(f.view._comparison.animationDetails.id, "spin");
    f.stubs["Settings.ts"].Settings.syncComparison = false;
    await sync(f.view, { ...change, size: 20, inverted: false });
    assert.equal(f.view._comparison.size, 80);
    assert.equal(f.view._comparison.inverted, true);
    assert.deepEqual(f.errors, []);
  });

  test("comparison sync is an unchecked setting in both view title menus", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    assert.equal(manifest.contributes.configuration.properties["font-awesome.settings.syncComparison"].default, false);
    const command = manifest.contributes.commands.find(({ command }) => command === "font-awesome.toggleSyncComparison");
    assert(!command.title.includes("✓"));
    const checked = manifest.contributes.commands.find(({ command }) => command === "font-awesome.disableSyncComparison");
    assert(checked.title.startsWith("✓"));
    const menu = manifest.contributes.menus["font-awesome.preferences"].find(({ command }) => command === "font-awesome.toggleSyncComparison");
    assert.match(menu.when, /font-awesome\.icons-view/);
    assert.match(menu.when, /font-awesome\.animations-view/);
    assert.match(menu.when, /!syncComparison/);
    const checkedMenu = manifest.contributes.menus["font-awesome.preferences"].find(({ command }) => command === checked.command);
    assert.match(checkedMenu.when, /icons-view && syncComparison/);
    assert.match(checkedMenu.when, /animations-view && syncComparison/);
  });

  test("comparison input rejects invalid sizes and supports a static snapshot", () => {
    const { load } = fixture();
    const { readComparisonInput, makeComparison } = load("src\\comparison.ts");
    const input = { svg, label: "Icon", size: 32, inverted: false, animationId: "none", pauseOnHover: false };
    const snapshot = makeComparison(readComparisonInput(input));
    assert.equal(snapshot.previewCss, "");
    assert.equal(snapshot.animationLabel, "No Animation");
    assert.throws(() => readComparisonInput({ ...input, size: 151 }), /Invalid comparison/);
    assert.throws(() => readComparisonInput({ ...input, svg: "" }), /Invalid comparison/);
  });

  test("comparison sizes scale together and closing invalidates pending selections", async () => {
    const classes = () => ({ toggle() {} });
    const style = () => ({ values: {}, setProperty(key, value) { this.values[key] = value; } });
    const header = { classList: classes() };
    const group = { clientWidth: 128, style: style(), closest: () => header };
    let finishAnimation;
    let reduced = true;
    const preview = {
      classList: classes(), setAttribute() {},
      animate: () => ({ finished: new Promise((resolve) => { finishAnimation = resolve; }), cancel() {} }),
    };
    const icon = { style: style(), setAttribute() {} };
    const close = { addEventListener(_, handler) { this.click = handler; } };
    const current = { getAttribute: () => "Save icon", setAttribute() {}, getClientRects: () => [], focus() {} };
    const fallback = { focus() { this.focused = true; } };
    const elements = { "preview-group": group, "comparison-preview": preview, "comparison-icon": icon, "comparison-close": close, "selected-icon-image": current, "icon-options-toggle": fallback };
    const document = { adoptedStyleSheets: [], getElementById: (id) => elements[id] };
    const output = { exports: {} };
    const code = require("esbuild").transformSync(fs.readFileSync(path.join(root, "media", "comparison.js"), "utf8"), { format: "cjs" }).code;
    vm.runInNewContext(code, {
      module: output, exports: output.exports, document,
      require: (name) => name === "./motion.js" ? { reducedMotion: () => reduced } : { setSvg(element, markup) { element.svg = markup; } },
      CSSStyleSheet: class { replaceSync(value) { this.css = value; } },
      ResizeObserver: class { observe() {} },
    });
    const messages = [];
    const currentPreview = { size: 60, inverted: false, animationId: "spin", animationLabel: "Spin", previewCss: "spin preview", previewSpace: 2 };
    const comparisonChanges = [];
    const comparison = output.exports.createComparison((type, payload) => messages.push({ type, payload }), () => 60, () => currentPreview, (value) => comparisonChanges.push(value));
    comparison.show({ svg, label: "Pinned", size: 150, inverted: true, pauseOnHover: false, previewSpace: 1.45, previewCss: "" });
    assert.equal(parseFloat(group.style.values["--comparison-pinned-size"]), 44);
    assert.equal(parseFloat(group.style.values["--comparison-current-size"]), 17.6);
    comparison.sync();
    assert.equal(messages.length, 0);
    comparison.setSync(true);
    assert.equal(messages.at(-1).type, "SYNC_COMPARISON");
    assert.equal(messages.at(-1).payload.value.size, currentPreview.size);
    assert.equal(comparison.snapshot.size, 60);
    assert.equal(comparison.snapshot.inverted, false);
    assert.equal(comparison.snapshot.previewCss, "spin preview");
    assert.equal(comparison.sheet.css, "spin preview");
    assert.equal(comparison.snapshot.svg, svg);
    assert.equal(comparison.snapshot.label, "Pinned");
    assert.equal(group.style.values["--comparison-current-size"], group.style.values["--comparison-pinned-size"]);
    comparison.sync();
    assert.equal(messages.length, 1);
    currentPreview.size = 20;
    currentPreview.inverted = true;
    comparison.sync(false);
    assert.equal(comparison.snapshot.size, 20);
    assert.equal(messages.length, 1);
    comparison.sync();
    assert.equal(comparison.snapshot.size, 20);
    assert.equal(comparison.snapshot.inverted, true);
    assert.equal(messages.length, 2);
    comparison.setSync(false);
    currentPreview.size = 40;
    comparison.sync();
    assert.equal(messages.length, 2);
    assert.equal(comparison.snapshot.size, 20);
    delete currentPreview.animationId;
    delete currentPreview.previewCss;
    delete currentPreview.previewSpace;
    delete currentPreview.animationLabel;
    comparison.setSync(true);
    assert.equal(comparison.snapshot.size, 40);
    assert.equal(comparison.snapshot.previewCss, "spin preview");
    assert.equal(comparison.snapshot.previewSpace, 2);
    assert.equal(comparison.snapshot.animationLabel, "Spin");
    assert.equal(comparison.sheet.css, "spin preview");
    comparison.setSync(false);
    messages.length = 0;
    const first = comparison.begin();
    const second = comparison.begin();
    comparison.commit(first, { label: "old" });
    comparison.commit(second, { label: "new" });
    close.click();
    comparison.commit(second, { label: "late" });
    assert.equal(messages.length, 2);
    assert.equal(messages[0].payload.value.label, "new");
    assert.equal(messages[1].payload.value, null);
    assert.equal(preview.hidden, true);
    assert.equal(fallback.focused, true);
    assert.equal(comparisonChanges.at(-1), undefined, "closing must notify the card list to clear its marker");

    reduced = false;
    const snapshot = { svg, label: "Pinned", size: 60, inverted: false, pauseOnHover: false, previewSpace: 1.45, previewCss: "" };
    comparison.show(snapshot);
    close.click();
    comparison.show(undefined);
    assert.equal(preview.hidden, false);
    assert.equal(close.disabled, true);
    comparison.show({ ...snapshot, label: "Replacement" });
    assert.equal(comparisonChanges.at(-1).label, "Replacement", "replacing must notify the card list");
    finishAnimation();
    await Promise.resolve();
    assert.equal(preview.hidden, false);
    assert.equal(comparison.snapshot.label, "Replacement");
    close.click();
    finishAnimation();
    await Promise.resolve();
    assert.equal(preview.hidden, true);
    assert.equal(close.disabled, false);
  });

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
    const catalog = JSON.parse(fs.readFileSync(path.join(root, "media", "animate.json"), "utf8"));
    for (const [id, entry] of Object.entries(catalog)) {
      for (const field of ["categories", "keywords"]) {
        assert(Array.isArray(entry[field]) && entry[field].length > 0, `${id}: missing ${field}`);
        assert(entry[field].every((value) => typeof value === "string" && value.trim()), `${id}: invalid ${field}`);
      }
    }
    for (const item of items) {
      assert(item.keywords.length >= 3, item.id);
      assert(animations.toPreviewCss(item), item.id);
    }
    assert(items.find(({ id }) => id === "spin").keywords.includes("rotate"));
    assert(items.find(({ id }) => id === "fade-out").keywords.includes("disappear"));
    assert(items.find(({ id }) => id === "slide-in-left").keywords.includes("west"));
  });

  test("progress effects preview and apply to SVG snippets from different icon families", () => {
    const { items, animations, load } = fixture();
    const { getSnippet } = load("src\\iconSnippets.ts");
    const ids = [
      "circular-progress-indeterminate", "circular-progress-determinate", "circular-progress-track", "circular-progress-indeterminate-track",
      "linear-progress-indeterminate", "linear-progress-query", "linear-progress-determinate", "linear-progress-buffer",
    ];
    for (const id of ids) {
      const animation = items.find((item) => item.id === id);
      assert(animation, `${id}: missing from catalog`);
      for (const family of ["lucide", "Font Awesome 7 - solid"]) {
        assert(getSnippet({ name: "sample", family, svg }, "svg", animation).includes(`class="${animation.className}"`), `${id}: ${family}`);
      }
      const preview = animations.toPreviewCss(animation, { target: ".test-icon", keyframePrefix: "test-" });
      assert(preview.includes(".test-icon"), id);
      assert(preview.includes(`@keyframes test-${id}`), id);
      assert(preview.includes("mask-image:"), id);
      assert(animations.toCss(animations.controlledCss(animation, { duration: 2 })).includes("animation-duration: 2s;"), id);
    }
  });

  test("circular indeterminate progress keeps its leading edge fixed while shrinking", () => {
    const { items } = fixture();
    for (const id of ["circular-progress-indeterminate", "circular-progress-indeterminate-track"]) {
      const animation = items.find((item) => item.id === id);
      const frames = animation.css[`@keyframes ${id}`];
      const keyframePrefix = id.includes("track") ? "--circular-track" : "--circular-progress";
      const angleKey = `${keyframePrefix}-angle`;
      const arcKey = `${keyframePrefix}-arc`;
      const edge = (frame) => parseFloat(frame[angleKey]) + 3.6 * parseFloat(frame[arcKey]);
      assert.equal(edge(frames["50%"]), edge(frames["100%"]), `${id}: leading edge should stay fixed`);
      assert(parseFloat(frames["50%"][arcKey]) > parseFloat(frames["100%"][arcKey]), `${id}: arc should shrink`);
      assert.match(animation.css[`.animate-${id}`].animation, /\blinear\b/, `${id}: should use linear timing`);
    }
  });

  test("animation collections persist separately, deduplicate, and retain at most 20 recents", async () => {
    const f = fixture();
    const iconStore = new (f.load("src\\IconCollectionStore.ts").default)(f.uri("icon-storage"), "favorites", Infinity, f.global);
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

  test("collections and global preferences read only their current storage locations", async () => {
    const f = fixture();
    await f.workspace.update("favoriteIcons", [{ name: "heart", family: "test" }]);
    await f.workspace.update("viewType", "roomy");
    const iconStore = new (f.load("src\\IconCollectionStore.ts").default)(f.uri("icon-storage"), "favorites", Infinity, f.global);
    await iconStore.init();
    assert.deepEqual(iconStore.items, []);
    assert.equal(f.storage.getValue("viewType", "compact"), "compact");
    await f.global.update("font-awesome.favoriteIcons", [{ name: "star", family: "test" }]);
    await f.global.update("viewType", "cheatsheet");
    await iconStore.init();
    assert.equal(iconStore.items[0].name, "star");
    assert.equal(f.storage.getValue("viewType", "compact"), "cheatsheet");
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

  test("playback options are independent and only pause changes copied CSS", async () => {
    const f = fixture();
    await f.view.setOption("playAll", false);
    await f.view.setOption("pauseOnHover", true);
    await f.view.copy("spin");
    assert(f.vscode.copied.includes(":hover"));
    await f.view.setOption("pauseOnHover", false);
    await f.view.setOption("playAll", true);
    await f.view.copy("spin");
    assert(!f.vscode.copied.includes(":hover"));
    await f.view.flushCollections();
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

  test("animation title filters match icon-view artwork and fill only while active", async () => {
    const f = fixture();
    const { commands, menus } = require("../package.json").contributes;
    const iconOf = (id) => commands.find(({ command }) => command === `font-awesome.${id}`).icon;
    for (const [animation, icon] of [
      ["toggleAnimationFavorites", "showOnlyFavoriteIcons"],
      ["hideAnimationFavorites", "showAllIcons"],
      ["toggleAnimationRecents", "showRecentIcons"],
      ["hideAnimationRecents", "hideRecentIcons"],
    ]) {
      assert.deepEqual(iconOf(animation), iconOf(icon));
      const artwork = iconOf(animation);
      if (typeof artwork === "object") {
        for (const file of Object.values(artwork)) assert(fs.existsSync(path.join(root, file)));
      }
    }
    const entries = menus["view/title"].filter(({ command }) =>
      /font-awesome\.(?:toggle|hide)Animation(?:Favorites|Recents)$/.test(command));
    const visible = () => entries.filter(({ when }) => {
      const key = when.includes("showOnlyFavoriteAnimations") ? "showOnlyFavoriteAnimations" : "showOnlyRecentAnimations";
      return when.includes(`!${key}`) ? !f.contexts.get(key) : f.contexts.get(key);
    }).map(({ command }) => command.replace("font-awesome.", "")).sort();
    assert.deepEqual(visible(), ["toggleAnimationFavorites", "toggleAnimationRecents"]);
    await f.view.toggleCollection("showOnlyFavorites");
    assert.deepEqual(visible(), ["hideAnimationFavorites", "toggleAnimationRecents"]);
    await f.view.toggleCollection("showOnlyRecents");
    assert.deepEqual(visible(), ["hideAnimationRecents", "toggleAnimationFavorites"]);
    await f.view.toggleCollection("showOnlyRecents");
    assert.deepEqual(visible(), ["toggleAnimationFavorites", "toggleAnimationRecents"]);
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

  test("animation sort menu checks exactly the selected option and restores it", async () => {
    const f = fixture();
    const { commands, menus } = require("../package.json").contributes;
    const entries = menus["view/title"].filter(({ command, when }) => command?.startsWith("font-awesome.sortAnimations") && when.includes("font-awesome.animations-view"));
    const title = (command) => commands.find((item) => item.command === command).title;
    const visible = () => entries.filter(({ when }) => when.split("||").some((clause) => clause.split("&&").slice(1).every((term) => {
      const key = term.trim();
      return key.startsWith("!") ? !f.contexts.get(key.slice(1)) : !!f.contexts.get(key);
    })));
    const check = (selected) => {
      const options = visible();
      assert.equal(options.length, 3);
      assert.deepEqual(options.filter(({ command }) => title(command).startsWith("✓")).map(({ command }) => command), [selected]);
    };

    check("font-awesome.sortAnimationsByFeatureChecked");
    await f.view.setOption("sortByFeature", false);
    check("font-awesome.sortAnimationsAlphabeticallyChecked");
    await f.view.setOption("sortByRandom", true);
    check("font-awesome.sortAnimationsRandomlyChecked");
    const View = f.load("src\\AnimationView_Sidebar\\index.ts").AnimationsView;
    new View(f.uri(root), f.storage, f.catalog, f.icons, f.favorites, f.recent);
    check("font-awesome.sortAnimationsRandomlyChecked");
    await f.view.setOption("sortByFeature", true);
    check("font-awesome.sortAnimationsByFeatureChecked");
    assert.equal(f.global.get("animationsView.sortByFeature"), true);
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
      const entries = [...menus["view/title"], ...menus["font-awesome.preferences"]]
        .filter((item) => item.command === command || item.command === checkedCommand);
      const visible = () => entries.filter((item) => item.when.endsWith(`!${context}`) ? !f.contexts.get(context) : f.contexts.get(context));
      assert.equal(visible().length, 1);
      assert.equal(visible()[0].command, checkedCommand);
      await f.view.togglePlayback(key);
      assert.equal(f.contexts.get(context), false);
      assert.equal(visible().length, 1);
      assert.equal(visible()[0].command, command);
      await f.view.setOption(key, true);
      assert.equal(f.contexts.get(context), true);
      assert.equal(visible()[0].command, checkedCommand);
    }
  });

  test("new playback defaults and view preferences persist independently", async () => {
    const f = fixture();
    const { commands, menus } = require("../package.json").contributes;
    for (const [key, context, on, off, inverted] of [
      ["showTransitions", "animationPreferReducedMotion", "disableAnimationReducedMotion", "enableAnimationReducedMotion", true],
      ["showHover", "animationShowHover", "showAnimationHover", "hideAnimationHover", false],
    ]) {
      const entries = menus["font-awesome.preferences"].filter(({ command }) => command === `font-awesome.${on}` || command === `font-awesome.${off}`);
      const visible = () => entries.filter(({ when }) => when.endsWith(`!${context}`) ? !f.contexts.get(context) : f.contexts.get(context));
      assert.equal(visible().length, 1);
      assert.equal(visible()[0].command, `font-awesome.${off}`);
      assert.equal(commands.find(({ command }) => command === visible()[0].command).title.startsWith("✓"), !inverted);
      await f.view.setOption(key, false);
      assert.equal(visible().length, 1);
      assert.equal(visible()[0].command, `font-awesome.${on}`);
      assert.equal(commands.find(({ command }) => command === visible()[0].command).title.startsWith("✓"), inverted);
    }
    assert.equal(f.view.state.playAll, true);
    assert.equal(f.view.state.pauseOnHover, true);
    await f.view.setOption("showTransitions", false);
    await f.view.setOption("showHover", false);
    assert.equal(f.view.state.playAll, true);
    assert.equal(f.view.state.pauseOnHover, true);
    assert.equal(f.contexts.get("animationPreferReducedMotion"), true);
    assert.equal(f.contexts.get("animationShowHover"), false);
    assert(f.view.getCards().find(({ id }) => id === "spin").previewCss.includes("animation"));
    await f.view.setOption("playAll", false);
    await f.view.setOption("pauseOnHover", false);
    const View = f.load("src\\AnimationView_Sidebar\\index.ts").AnimationsView;
    const restored = new View(f.uri(root), f.storage, f.catalog, f.icons, f.favorites, f.recent);
    assert.equal(restored.state.playAll, false);
    assert.equal(restored.state.pauseOnHover, false);
  });

  test("reduced motion menu checkmarks correspond to disabled transitions in both views", () => {
    const { commands, menus } = require("../package.json").contributes;
    for (const [view, context, enable, disable] of [
      ["icons-view", "preferReducedMotion", "enableIconReducedMotion", "disableIconReducedMotion"],
      ["animations-view", "animationPreferReducedMotion", "enableAnimationReducedMotion", "disableAnimationReducedMotion"],
    ]) {
      for (const [command, enabled] of [[enable, false], [disable, true]]) {
        const id = `font-awesome.${command}`;
        const title = commands.find((entry) => entry.command === id).title;
        const menu = menus["font-awesome.preferences"].find((entry) => entry.command === id && entry.when.includes(view));
        assert(title.includes("Prefer Reduced Motion"));
        assert.equal(title.startsWith("✓"), enabled);
        assert(menu.when.endsWith(`${enabled ? "" : "!"}${context}`));
      }
    }
  });

  test("reduced motion setting respects configuration scope", async () => {
    const values = { preferReducedMotion: { defaultValue: false } };
    const writes = [];
    const config = {
      inspect: (key) => values[key],
      get: (key) => values[key].workspaceValue ?? values[key].globalValue ?? values[key].defaultValue,
      update: async (key, value, target) => writes.push({ key, value, target }),
    };
    const vscode = {
      workspace: { getConfiguration: () => config },
      ConfigurationTarget: { Workspace: "workspace", Global: "global" },
    };
    const output = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(path.join(root, "src", "Settings.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: () => vscode });
    const { Settings } = output.exports;
    assert.equal(Settings.preferReducedMotion, false);
    values.preferReducedMotion.globalValue = true;
    assert.equal(Settings.preferReducedMotion, true);
    values.preferReducedMotion.workspaceValue = false;
    assert.equal(Settings.preferReducedMotion, false);
    await Settings.setPreferReducedMotion(true);
    assert.equal(writes[0].target, "workspace");
    assert.equal(writes[0].key, "preferReducedMotion");
    assert.equal(writes[0].value, true);
    delete values.preferReducedMotion.workspaceValue;
    await Settings.setPreferReducedMotion(false);
    assert.equal(writes[1].target, "global");
  });

  test("control visibility preserves legacy global and workspace settings without overwriting them", async () => {
    const values = {
      displayControlsInTitle: { globalValue: true },
      showIconViewLayout: { defaultValue: true },
      showAnimationViewLayout: { defaultValue: true },
      showIconAnimationDropdown: { defaultValue: true },
      showIconWholeWordButton: { defaultValue: true },
    };
    const writes = [];
    const config = {
      inspect: (key) => values[key],
      update: async (key, value, target) => {
        writes.push({ key, value, target });
        values[key] ??= {};
        values[key][target === "workspace" ? "workspaceValue" : "globalValue"] = value;
      },
    };
    const vscode = {
      workspace: { getConfiguration: () => config },
      ConfigurationTarget: { Workspace: "workspace", Global: "global" },
    };
    const output = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(path.join(root, "src", "Settings.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: () => vscode });
    const { Settings } = output.exports;
    assert.equal(Settings.controlVisible("showIconViewLayout"), false);
    assert.equal(Settings.controlVisible("showAnimationViewLayout"), false);
    assert.equal(Settings.controlVisible("showIconWholeWordButton"), true);
    assert.equal(Settings.controlVisible("showIconAnimationDropdown"), true);
    await Settings.setControlVisible("showIconViewLayout", true);
    assert.deepEqual(writes.at(-1), { key: "showIconViewLayout", value: true, target: "global" });
    assert.equal(Settings.controlVisible("showIconViewLayout"), true);
    assert.equal(Settings.controlVisible("showAnimationViewLayout"), false);
    values.displayControlsInTitle.workspaceValue = true;
    assert.equal(Settings.controlVisible("showIconViewLayout"), false);
    await Settings.setControlVisible("showIconViewLayout", true);
    assert.deepEqual(writes.at(-1), { key: "showIconViewLayout", value: true, target: "workspace" });
    assert.equal(Settings.controlVisible("showIconViewLayout"), true);
    assert.equal(Settings.controlVisible("showAnimationViewLayout"), false);
    await Settings.setControlVisible("showIconWholeWordButton", false);
    assert.equal(writes.at(-1).target, "global");
    assert.deepEqual(values.displayControlsInTitle, { globalValue: true, workspaceValue: true });
  });

  test("setting writes run one at a time, skip unchanged controls and report a refused write", async () => {
    let dirty = false;
    let active = 0;
    let overlapped = false;
    const writes = [];
    const errors = [];
    const config = {
      inspect: () => ({ defaultValue: true }),
      update: async (key) => {
        overlapped ||= ++active > 1;
        await new Promise((resolve) => setImmediate(resolve));
        active--;
        if (dirty) throw new Error("the file has unsaved changes");
        writes.push(key);
      },
    };
    const vscode = {
      workspace: { getConfiguration: () => config },
      ConfigurationTarget: { Workspace: "workspace", Global: "global" },
      window: { showErrorMessage: async (message) => { errors.push(message); } },
    };
    const output = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(path.join(root, "src", "Settings.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: () => vscode });
    const { Settings } = output.exports;
    assert.equal(await Settings.setControlVisible("showIconViewLayout", true), true);
    assert.deepEqual(writes, []);
    await Promise.all([Settings.setSettings("first", 1), Settings.setSettings("second", 2)]);
    assert.equal(overlapped, false);
    assert.deepEqual(writes, ["first", "second"]);
    dirty = true;
    assert.equal(await Settings.setSettings("third", 3), false);
    assert.match(errors[0], /third.*unsaved changes/);
    dirty = false;
    assert.equal(await Settings.setSettings("fourth", 4), true);
  });

  test("MCP tool settings are independent", () => {
    const values = {
      enableMcpIconTools: { defaultValue: true },
      enableMcpAnimationTools: { defaultValue: true },
    };
    const config = {
      inspect: (key) => values[key],
      get: (key) => values[key].workspaceValue ?? values[key].globalValue ?? values[key].defaultValue,
    };
    const output = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(path.join(root, "src", "Settings.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText;
    vm.runInNewContext(code, { module: output, exports: output.exports, require: () => ({ workspace: { getConfiguration: () => config } }) });
    const { Settings } = output.exports;
    assert.equal(Settings.enableMcpIconTools, true);
    assert.equal(Settings.enableMcpAnimationTools, true);
    values.enableMcpIconTools.globalValue = false;
    assert.equal(Settings.enableMcpIconTools, false);
    assert.equal(Settings.enableMcpAnimationTools, true);
    values.enableMcpAnimationTools.workspaceValue = false;
    values.enableMcpIconTools.workspaceValue = true;
    assert.equal(Settings.enableMcpIconTools, true);
    assert.equal(Settings.enableMcpAnimationTools, false);
    values.enableMcpIconTools.workspaceValue = false;
    values.enableMcpAnimationTools.workspaceValue = true;
    assert.equal(Settings.enableMcpIconTools, false);
    assert.equal(Settings.enableMcpAnimationTools, true);
  });

  test("MCP view title toggles show independent checked states", () => {
    const { commands, menus } = require("../package.json").contributes;
    const extension = fs.readFileSync(path.join(root, "src", "extension.ts"), "utf8");
    for (const [view, name, key, context] of [
      ["icons-view", "Icon", "enableMcpIconTools", "mcpIconToolsEnabled"],
      ["animations-view", "Animation", "enableMcpAnimationTools", "mcpAnimationToolsEnabled"],
    ]) {
      for (const [verb, checked] of [["enable", false], ["disable", true]]) {
        const command = `font-awesome.${verb}Mcp${name}Tools`;
        const definition = commands.find((item) => item.command === command);
        const entry = menus["font-awesome.preferences"].find((item) => item.command === command);
        assert.equal(definition.title.startsWith("✓"), checked);
        assert(entry.when.includes(`view == font-awesome.${view}`));
        assert(entry.when.endsWith(`${checked ? "" : "!"}${context}`));
        assert(extension.includes(`setSettingToggle('${key}', ${!checked},`));
      }
      assert(extension.includes(`'setContext', '${context}'`));
    }
  });

  test("MCP inspector starts with an explicit default animation catalog", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "fa-mcp-inspector-"));
    try {
      const file = path.join(temp, "state.json");
      const result = require("node:child_process").spawnSync(process.execPath, [path.join(root, "scripts", "mcp-inspector-state.cjs"), file], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      const state = JSON.parse(fs.readFileSync(file, "utf8"));
      assert.deepEqual(state.enabledTools, { icons: true, animations: true });
      assert.equal(state.animations.length, fixture().items.length);
      assert.match(state.animations.find((item) => item.id === "beat").css, /@keyframes beat/);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  test("metadata uses the family-level object format", () => {
    const output = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(path.join(root, "src", "iconFiles.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(code, { module: output, exports: output.exports, require, __dirname: path.join(root, "src"), console, Buffer });
    const { parseMetaFile, toMetaRecords } = output.exports;
    assert.throws(() => parseMetaFile([{ name: "heart" }], "test"), /expected an object/);
    const records = toMetaRecords({ family: "test", icons: [{ name: "heart", family: "other" }] }, "_meta.json", () => 0);
    assert.equal(records[0].family, "test");
  });

  test("MCP discovery and requests use the current protocol", async () => {
    const source = fs.readFileSync(path.join(root, "src", "mcp", "server.ts"), "utf8");
    const handler = source.slice(source.indexOf("const handle = async"), source.indexOf('\nlet buffer = ""'));
    const code = ts.transpileModule(`${handler}\nglobalThis.handle = handle;`, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const responses = [];
    const context = {
      META_PROTOCOL_VERSION: "io.modelcontextprotocol/protocolVersion",
      META_SERVER_INFO: "io.modelcontextprotocol/serverInfo",
      SERVER_INFO: {}, SUPPORTED_VERSIONS: ["2026-07-28"], UNSUPPORTED_PROTOCOL_VERSION: -32022,
      CAPABILITIES: {}, instructionsFor: () => "", readEnabledTools: async () => ({ icons: true, animations: true }),
      catalog: { getEnabledView: async () => { throw new Error("tools/list must not load the catalog"); } },
      toolDefinitions: () => [{ name: "fa_search_icons" }],
      reply: (id, result) => responses.push({ id, result }),
      fail: (id, code) => responses.push({ id, code }),
      console,
    };
    vm.runInNewContext(code, context);
    await context.handle({ id: 1, method: "server/discover" });
    await context.handle({ id: 2, method: "initialize", params: { protocolVersion: "2025-11-25" } });
    await context.handle({ id: 3, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } });
    assert.equal(responses[0].result.supportedVersions[0], "2026-07-28");
    assert.equal(responses[1].code, -32022);
    assert.equal(responses[2].result.tools[0].name, "fa_search_icons");
  });

  test("MCP state follows effective animation catalog changes", async () => {
    const f = fixture();
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "fa-mcp-sync-"));
    let changeAnimations;
    let changeConfiguration;
    let provider;
    let definitionsChanged = 0;
    try {
      f.stubs["utilities.ts"].isBuiltInIcon = () => false;
      f.stubs["Settings.ts"].Settings.disabledIconFamilies = [];
      f.vscode.EventEmitter = class { event() {} fire() { definitionsChanged++; } dispose() {} };
      f.vscode.Disposable = class { constructor(dispose) { this.dispose = dispose; } };
      f.vscode.workspace.onDidChangeConfiguration = (listener) => { changeConfiguration = listener; return { dispose() {} }; };
      f.vscode.lm = { registerMcpServerDefinitionProvider: (_, value) => { provider = value; return { dispose() {} }; } };
      f.vscode.McpStdioServerDefinition = class {};
      f.stubs["Settings.ts"].Settings.enableMcpIconTools = true;
      f.stubs["Settings.ts"].Settings.enableMcpAnimationTools = true;
      const store = {
        items: [f.items.find((item) => item.id === "beat")],
        onDidChange: (listener) => { changeAnimations = listener; return { dispose() {} }; },
      };
      const icons = { catalog: [], whenLoaded: Promise.resolve(), onDidChangeCatalog: () => ({ dispose() {} }) };
      const context = {
        globalStorageUri: f.uri(temp), extensionUri: f.uri(root), subscriptions: [],
        extension: { packageJSON: { version: "1" } },
      };
      f.load("src\\mcp\\IconsMcpServer.ts").registerIconsMcpServer(context, icons, store);
      await provider.provideMcpServerDefinitions();
      const stateFile = path.join(temp, "mcp-state.json");
      let state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      assert.equal(state.animations[0].id, "beat");
      assert.match(state.animations[0].previewCss, /gallery-beat/);
      assert.deepEqual(state.enabledTools, { icons: true, animations: true });
      f.stubs["Settings.ts"].Settings.enableMcpIconTools = false;
      changeConfiguration({ affectsConfiguration: (key) => key.endsWith(".enableMcpIconTools") });
      for (let attempt = 0; attempt < 30 && !definitionsChanged; attempt++) await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(definitionsChanged, 1);
      state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      assert.deepEqual(state.enabledTools, { icons: false, animations: true });
      assert.equal((await provider.provideMcpServerDefinitions()).length, 1);
      f.stubs["Settings.ts"].Settings.enableMcpAnimationTools = false;
      changeConfiguration({ affectsConfiguration: (key) => key.endsWith(".enableMcpAnimationTools") });
      for (let attempt = 0; attempt < 30 && definitionsChanged < 2; attempt++) await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(definitionsChanged, 2);
      assert.equal((await provider.provideMcpServerDefinitions()).length, 0);
      state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      assert.deepEqual(state.enabledTools, { icons: false, animations: false });
      store.items = [{ ...store.items[0], id: "custom", label: "Custom" }];
      changeAnimations();
      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
        if (state.animations[0].id === "custom") break;
      }
      assert.deepEqual(state.animations.map((item) => item.id), ["custom"]);
      for (const subscription of context.subscriptions) subscription.dispose?.();
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  test("MCP keyword discovery uses the cached index without reading SVG snippets", async () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "fa-mcp-discovery-"));
    try {
      const iconsDir = path.join(temp, "icons");
      fs.mkdirSync(iconsDir);
      fs.mkdirSync(path.join(iconsDir, "test"));
      fs.writeFileSync(path.join(iconsDir, "test", "heart.svg"), svg);
      fs.writeFileSync(path.join(iconsDir, "test.json"), JSON.stringify({ family: "test", icons: [{ name: "heart", label: "Heart", keywords: ["affection"], categories: ["emotions"] }] }));
      const stateFile = path.join(temp, "state.json");
      fs.writeFileSync(stateFile, JSON.stringify({ disabledFamilies: [], customIcons: [] }));
      const cache = path.join(temp, "index.json");
      const f = fixture();
      delete f.stubs["iconFiles.ts"];
      const { IconCatalog } = f.load("src\\mcp\\catalog.ts");
      for (let pass = 0; pass < 2; pass++) {
        const catalog = new IconCatalog(iconsDir, stateFile, cache);
        catalog.loadIconWithSvg = async () => { throw new Error("Discovery must not read SVG snippets"); };
        const found = await catalog.discover({ name: "affection", family: "all", category: "all", snippetType: "name", offset: 0, limit: 5 });
        assert.equal(found.icons[0].name, "heart");
        assert.equal(found.icons[0].label, "Heart");
        assert.equal(found.icons[0].snippet, undefined);
        assert.equal(fs.existsSync(cache), true);
      }
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  test("MCP animation tools use the synchronized catalog and the existing icon gallery", async () => {
    const { spawn } = require("node:child_process");
    const readline = require("node:readline");
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "fa-mcp-animation-"));
    let child;
    try {
      const { animations, items } = fixture();
      const beat = items.find((item) => item.id === "beat");
      const makeEntry = animations.toMcpAnimation;
      const stateFile = path.join(temp, "state.json");
      const state = {
        version: 1, disabledFamilies: [],
        enabledTools: { icons: true, animations: true },
        customIcons: [...["heart", "star", "home", "bell", "user"], ...Array.from({ length: 65 }, (_, index) => `tile-${String(index).padStart(2, "0")}`)]
          .map((name) => ({ name, label: name, family: "test", svg, keywords: name === "heart" ? ["affection", "love"] : [] })),
        animations: items.map(makeEntry),
      };
      fs.writeFileSync(stateFile, JSON.stringify(state));
      const iconsDir = path.join(temp, "icons");
      fs.mkdirSync(iconsDir);
      const server = path.join(temp, "server.cjs");
      await require("esbuild").build({ entryPoints: [path.join(root, "src", "mcp", "server.ts")], outfile: server, bundle: true, platform: "node", format: "cjs", logLevel: "silent" });
      child = spawn(process.execPath, [server, "--icons-dir", iconsDir, "--state-file", stateFile], { stdio: ["pipe", "pipe", "pipe"] });
      const pending = new Map();
      let nextId = 0;
      let stderr = "";
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.on("exit", () => { for (const { reject } of pending.values()) reject(new Error(`MCP server exited: ${stderr}`)); });
      readline.createInterface({ input: child.stdout }).on("line", (line) => {
        const response = JSON.parse(line);
        const waiting = pending.get(response.id);
        if (waiting) {
          pending.delete(response.id);
          if (response.error) waiting.reject(new Error(response.error.message));
          else waiting.resolve(response.result);
        }
      });
      const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }) + "\n");
      });
      const tool = (name, args) => call("tools/call", { name, arguments: args });
      const definitions = (await call("tools/list")).tools;
      assert(definitions.some((item) => item.name === "fa_search_animations"));
      assert(definitions.find((item) => item.name === "fa_show_icons").inputSchema.properties.animation);
      assert(definitions.find((item) => item.name === "fa_show_icons").inputSchema.properties.items);
      assert.equal(definitions.find((item) => item.name === "fa_show_icons").inputSchema.properties.items.maxItems, undefined);
      assert(definitions.some((item) => item.name === "fa_get_icons"));
      assert(definitions.some((item) => item.name === "fa_get_animations"));
      assert.match((await call("server/discover")).instructions, /Reuse already fetched discovery and snippet results/);
      assert.match((await call("server/discover")).instructions, /do not make separate gallery calls/i);

      state.enabledTools = { icons: false, animations: true };
      fs.writeFileSync(stateFile, JSON.stringify(state));
      assert.deepEqual((await call("tools/list")).tools.map((item) => item.name), ["fa_search_animations", "fa_get_animations"]);
      assert.doesNotMatch((await call("server/discover")).instructions, /fa_search_icons/);
      await assert.rejects(tool("fa_search_icons", { name: "heart" }), /Tool is disabled/);
      await assert.rejects(tool("fa_get_icons", { name: "heart", family: "test" }), /Tool is disabled/);
      assert.match((await tool("fa_search_animations", { name: "beat" })).content[0].text, /id: beat/);
      state.enabledTools = { icons: true, animations: false };
      fs.writeFileSync(stateFile, JSON.stringify(state));
      assert(!(await call("tools/list")).tools.some((item) => item.name === "fa_search_animations"));
      assert.doesNotMatch((await call("server/discover")).instructions, /fa_search_animations/);
      await assert.rejects(tool("fa_search_animations", { name: "beat" }), /Tool is disabled/);
      await assert.rejects(tool("fa_get_animations", { name: "beat" }), /Tool is disabled/);
      assert.equal((await tool("fa_show_icons", { name: "heart", family: "test" })).structuredContent.icons[0].name, "heart");
      state.enabledTools = { icons: false, animations: false };
      fs.writeFileSync(stateFile, JSON.stringify(state));
      assert.equal((await call("tools/list")).tools.length, 0);
      await assert.rejects(tool("fa_show_icons", { name: "heart" }), /Tool is disabled/);
      state.enabledTools = { icons: true, animations: true };
      fs.writeFileSync(stateFile, JSON.stringify(state));

      const found = await tool("fa_search_animations", { name: "heartbeat" });
      assert.match(found.content[0].text, /id: beat/);
      assert.equal(found.structuredContent.animations[0].css, undefined);
      assert.doesNotMatch(found.content[0].text, /@keyframes/);
      const animationSnippet = await tool("fa_get_animations", { name: found.structuredContent.animations[0].id });
      assert(animationSnippet.content[0].text.includes(animations.toCss(beat.css)));
      assert.match(animationSnippet.content[0].text, /Apply class: animate-beat/);
      assert.equal((await tool("fa_get_animations", { name: "heartbeat" })).isError, true);
      assert.match((await tool("fa_search_animations", {})).content[0].text, /offset 5/);
      assert.equal((await tool("fa_search_animations", { offset: -1 })).isError, true);
      assert.match((await tool("fa_search_animations", { name: "no-such-animation" })).content[0].text, /No animations found/);

      const discoveredIcons = await tool("fa_search_icons", { name: "affection" });
      assert.equal(discoveredIcons.structuredContent.icons[0].name, "heart");
      assert.equal(discoveredIcons.structuredContent.icons[0].snippet, undefined);
      assert.equal(discoveredIcons.structuredContent.icons[0].svg, undefined);
      assert.doesNotMatch(discoveredIcons.content[0].text, /<svg/);
      const snippets = await tool("fa_get_icons", { items: discoveredIcons.structuredContent.icons.map(({ name, family }) => ({ name, family })) });
      assert.equal(snippets.structuredContent.icons[0].snippet, svg);
      assert.equal((await tool("fa_get_icons", { name: "affection", family: "test" })).isError, true);
      assert.equal((await tool("fa_get_icons", { name: "hear", family: "test" })).isError, true);
      assert.equal((await tool("fa_get_icons", { name: "heart", family: "wrong" })).isError, true);
      assert.equal((await tool("fa_get_icons", { name: "heart", family: "all" })).isError, true);
      const plain = await tool("fa_show_icons", { name: "heart", family: "test" });
      assert.equal(plain.structuredContent.animation, undefined);
      assert.equal(plain.structuredContent.icons[0].name, "heart");
      const animated = await tool("fa_show_icons", { name: "heart", family: "test", animation: "beat" });
      assert.equal(animated.structuredContent.icons[0].animation.id, "beat");
      assert.match(animated.structuredContent.icons[0].animation.previewCss, /prefers-reduced-motion: no-preference/);
      assert.match(animated.structuredContent.icons[0].animation.previewCss, /gallery-beat/);
      assert.equal((await tool("fa_show_icons", { name: "heart", family: "test", animation: "unknown" })).isError, true);
      for (const animation of ["", "  ", null]) {
        const staticIcon = await tool("fa_show_icons", { name: "heart", family: "test", animation });
        assert.equal(staticIcon.structuredContent.icons[0].name, "heart");
        assert.equal(staticIcon.structuredContent.animation, undefined);
        const staticItems = await tool("fa_show_icons", { family: "test", animation: "beat", items: [{ name: "heart", animation }, { name: "star" }] });
        assert.equal(staticItems.structuredContent.icons[0].animation, undefined);
        assert.equal(staticItems.structuredContent.icons[1].animation.id, "beat");
      }
      assert.equal((await tool("fa_show_icons", { name: "heart", family: "test", animation: 123 })).isError, true);
      assert.equal((await tool("fa_show_icons", { family: "test", items: [{ name: "heart", animation: false }] })).isError, true);

      const choices = items.map(makeEntry).filter((entry) => entry.previewCss).slice(0, 5);
      assert.equal(choices.length, 5);
      const animationBatch = await tool("fa_get_animations", { names: choices.map((entry) => entry.id) });
      assert.deepEqual(animationBatch.structuredContent.animations.map((entry) => entry.id), choices.map((entry) => entry.id));
      const requests = ["heart", "star", "home", "bell", "user"].map((name, index) => ({ name, family: "test", animation: choices[index].id }));
      const batch = await tool("fa_show_icons", { items: requests });
      assert.equal(batch.structuredContent.icons.length, 5);
      assert.deepEqual(batch.structuredContent.icons.map((icon) => icon.name), requests.map((item) => item.name));
      assert.deepEqual(batch.structuredContent.icons.map((icon) => icon.animation.id), choices.map((item) => item.id));
      assert.equal(new Set(batch.structuredContent.icons.map((icon) => icon.animation.id)).size, 5);
      const mixed = await tool("fa_show_icons", { family: "test", items: [{ name: "heart", animation: choices[0].id }, { name: "star" }] });
      assert.equal(mixed.structuredContent.icons[1].animation, undefined);
      assert.equal((await tool("fa_show_icons", { items: [] })).isError, true);
      const combined = await tool("fa_show_icons", { items: requests, animation: choices[0].id });
      assert.deepEqual(combined.structuredContent.icons.map((icon) => icon.name), requests.map((item) => item.name));
      assert.deepEqual(combined.structuredContent.icons.map((icon) => icon.animation.id), choices.map((item) => item.id));
      const inherited = await tool("fa_show_icons", { items: [{ name: "heart" }, { name: "star", animation: choices[1].id }], family: "test", animation: choices[0].id });
      assert.deepEqual(inherited.structuredContent.icons.map((icon) => icon.animation.id), choices.slice(0, 2).map((item) => item.id));
      const discoveredTiles = await tool("fa_search_icons", { name: "tile", limit: 65 });
      assert.equal(discoveredTiles.structuredContent.icons.length, 65);
      const selections = discoveredTiles.structuredContent.icons.map(({ name, family }) => ({ name, family }));
      assert.equal((await tool("fa_get_icons", { items: selections })).structuredContent.icons.length, 65);
      assert.equal((await tool("fa_show_icons", { items: selections })).structuredContent.icons.length, 65);
      assert.equal((await tool("fa_show_icons", { name: "tile", family: "test" })).isError, true);
      assert.equal((await tool("fa_show_icons", { name: "heart", family: "wrong" })).isError, true);
      assert.equal((await tool("fa_show_icons", { family: "test", items: [{ name: "heart" }, { name: "no-such-icon" }] })).isError, true);
      assert.match((await tool("fa_show_icons", { family: "test", items: [{ name: "heart" }, { name: "star", animation: "unknown" }] })).content[0].text, /Item 2.*unknown animation/);

      state.animations = [{ ...makeEntry(beat), id: "custom-beat", label: "Custom Beat", keywords: ["unique-keyword"] }];
      fs.writeFileSync(stateFile, JSON.stringify(state));
      assert.match((await tool("fa_search_animations", { name: "unique-keyword" })).content[0].text, /id: custom-beat/);
      assert.equal((await tool("fa_get_animations", { name: "beat" })).isError, true);
      assert.equal((await tool("fa_show_icons", { name: "heart", family: "test", animation: "beat" })).isError, true);
      assert.equal((await tool("fa_show_icons", { name: "heart", family: "test", animation: "custom-beat" })).structuredContent.icons[0].animation.id, "custom-beat");
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = new Promise((resolve) => child.once("exit", resolve));
        child.stdin.end();
        await exited;
      }
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  test("the MCP gallery applies preview CSS only to explicitly animated icons", () => {
    const gallery = fixture().load("src\\mcp\\gallery.ts").GALLERY_HTML;
    const source = gallery.slice(gallery.indexOf("  function render(result)"), gallery.indexOf("\n  window.addEventListener", gallery.indexOf("  function render(result)")));
    const element = () => ({
      children: [], appendChild(child) { this.children.push(child); },
      attachShadow() { return this.shadow = element(); }, querySelector() { return null; },
    });
    const grid = element();
    const context = {
      grid, title: {}, summary: {}, hideTip() {}, document: { createElement: element },
      cleanSvg: () => element(), text: element, copyButton: element, buildTip: element, attachTip() {},
    };
    vm.runInNewContext(source, context);
    const data = { query: "heart", offset: 0, totalMatches: 1, remaining: 0, icons: [{ name: "heart", svg }] };
    context.render({ structuredContent: data });
    assert.equal(grid.children[0].children[0].shadow, undefined);
    grid.children = [];
    data.animation = { label: "Beat", previewCss: "@keyframes gallery-beat {}" };
    context.render({ structuredContent: data });
    const shadow = grid.children[0].children[0].shadow;
    assert.match(shadow.children[0].textContent, /@keyframes gallery-beat/);
    assert.match(context.title.textContent, /Beat/);
    grid.children = [];
    delete data.animation;
    data.query = "Selected icons";
    data.selection = true;
    data.icons = [
      { name: "heart", svg, animation: { label: "Beat", previewCss: "@keyframes gallery-beat {}" } },
      { name: "star", svg, animation: { label: "Spin", previewCss: "@keyframes gallery-spin {}" } },
      { name: "home", svg },
    ];
    context.render({ structuredContent: data });
    assert.match(grid.children[0].children[0].shadow.children[0].textContent, /gallery-beat/);
    assert.doesNotMatch(grid.children[0].children[0].shadow.children[0].textContent, /gallery-spin/);
    assert.match(grid.children[1].children[0].shadow.children[0].textContent, /gallery-spin/);
    assert.equal(grid.children[2].children[0].shadow, undefined);
    assert.equal(context.title.textContent, "Selected icons");
  });

  test("MCP resources use documented file extensions", async () => {
    const source = fs.readFileSync(path.join(root, "src", "mcp", "server.ts"), "utf8");
    const body = source.slice(source.indexOf("const decodePart ="), source.indexOf("\nconst getPrompt ="));
    const code = ts.transpileModule(`${body}\nglobalThis.readResource = readResource;`, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = {
      GALLERY_URI: "gallery", GALLERY_MIME_TYPE: "text/html", GALLERY_HTML: "", TOOL_SHOW: "show",
      RESOURCE_SCHEME: "fontawesome-icons:", SNIPPET_TYPES: ["svg"], SNIPPET_MIME_TYPES: { svg: "image/svg+xml" },
      catalog: { listCategory: async () => [], getIcon: async () => ({ svg: "<svg/>", snippetTypes: ["svg"] }) },
    };
    vm.runInNewContext(code, context);
    assert.equal((await context.readResource("fontawesome-icons:///test/all.json")).contents[0].mimeType, "application/json");
    assert.equal((await context.readResource("fontawesome-icons:///test/all/heart.svg")).contents[0].text, "<svg/>");
    await assert.rejects(context.readResource("fontawesome-icons:///test/all"), /Unknown resource/);
    await assert.rejects(context.readResource("fontawesome-icons:///test/all/heart/svg"), /Unknown resource/);
  });
}
