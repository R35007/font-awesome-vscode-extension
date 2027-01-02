const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { transformSync } = require("esbuild");
const { fixture, root } = require("./animations.test.cjs");

const iconKey = ({ family, name }) => `${family}\0${name}`;
const sampleIcons = [
  { name: "cat", label: "Cat", family: "solid", categories: ["animals"] },
  { name: "cat-house", label: "Cat House", family: "solid", categories: ["buildings", "animals"] },
  { name: "cat-face", label: "Cat Face", family: "solid", categories: ["animals"] },
  { name: "wild-cat", label: "Wild Cat", family: "regular", categories: ["animals"] },
  { name: "home", label: "Home", family: "solid", categories: ["buildings"], keywords: ["cat"] },
  { name: "house", label: "House", family: "regular", categories: ["buildings"], keywords: ["cat"] },
];

function loadMedia(file, imports, globals = {}, suffix = "") {
  const output = { exports: {} };
  const source = fs.readFileSync(path.join(root, "media", file), "utf8") + suffix;
  const code = transformSync(source, { format: "cjs" }).code;
  vm.runInNewContext(code, {
    module: output, exports: output.exports,
    require: (name) => {
      assert.ok(name in imports, `Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return output.exports;
}

function filterFixture(overrides = {}) {
  const icons = sampleIcons.map((icon) => ({ ...icon }));
  const viewState = {
    iconFamily: "all", iconCategory: "all", searchText: "",
    sortByFeature: true, sortByRandom: true, randomizeShuffle: "all",
    favoriteIcons: [], recentIcons: [], ...overrides,
  };
  let random = 0;
  const filter = loadMedia("filter.js", {
    "./state.js": { icons, viewState, iconKey },
    "./search.js": loadMedia("search.js", {}),
    "./shuffle.js": loadMedia("shuffle.js", {}, { Math: { random: () => random, floor: Math.floor } }),
  });
  const names = () => Array.from(filter.filterAndSort(), (icon) => icon.name);
  return { icons, viewState, filter, names, setRandom: (value) => { random = value; } };
}

test("icon context copy options follow the available snippets as SVGs load", () => {
  const { getSnippet, hasSnippet, SNIPPET_TYPES } = fixture().load("src\\iconSnippets.ts");
  const source = fs.readFileSync(path.join(root, "media", "render.js"), "utf8");
  const code = source.slice(source.indexOf("export const setIconContext"), source.indexOf("let previewRevision"));
  const svgs = new Map();
  const context = {
    dom: { snippetType: { options: SNIPPET_TYPES.map((value) => ({ value })) } },
    peekSvg: (icon) => icon.svg ?? svgs.get(icon.name),
    hasSnippet,
  };
  vm.createContext(context);
  vm.runInContext(code.replace("export const setIconContext", "globalThis.setIconContext"), context);
  const card = { dataset: {} };
  const icon = { name: "sample", family: "custom", class: "custom-icon" };
  const menu = () => JSON.parse(card.dataset.vscodeContext);

  context.setIconContext(card, icon, true);
  assert.equal(menu().hasIconSnippet_name, true);
  assert.equal(menu().hasIconSnippet_class, true);
  assert.equal(menu().hasIconSnippet_svg, false);
  assert.equal(menu().hasIconSnippet_vue, false);
  assert.equal(menu().comparisonCard, true);

  svgs.set(icon.name, "<svg></svg>");
  context.setIconContext(card, icon, true);
  for (const type of SNIPPET_TYPES) {
    assert.equal(menu()[`hasIconSnippet_${type}`], !!getSnippet({ ...icon, svg: svgs.get(icon.name) }, type), type);
  }
  context.setIconContext(card, { name: "other", family: "Font Awesome 7 - solid", svg: "" });
  assert.equal(menu().hasIconSnippet_vue, true);
  assert.equal(menu().hasIconSnippet_svg, false);
  assert.equal(menu().hasIconSnippet_html, true);
  assert.equal(menu().previewIcon, true);
  context.setIconContext(card, null);
  assert(SNIPPET_TYPES.every((type) => !menu()[`hasIconSnippet_${type}`]));
});

test("each icon copy menu entry is gated by its matching context flag", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const { SNIPPET_TYPES } = fixture().load("src\\iconSnippets.ts");
  const entries = manifest.contributes.menus["webview/context"];
  for (const type of SNIPPET_TYPES) {
    const item = entries.find(({ command }) => command === `font-awesome.copyIconSnippet.${type}`);
    assert(item);
    assert.match(item.when, new RegExp(`\\bhasIconSnippet_${type}\\b`));
  }
});

test("selected preview updates copy availability only for the latest SVG request", async () => {
  const source = fs.readFileSync(path.join(root, "media", "render.js"), "utf8");
  const code = source.slice(source.indexOf("let previewRevision"), source.indexOf("// ---------- Favorites"));
  const pending = new Map();
  const contexts = [];
  const image = { dataset: {}, classList: { remove() {} } };
  const state = { selectedIcon: { name: "first" } };
  const globals = {
    viewState: state, dom: { image }, badges: { show() {} },
    document: { addEventListener() {} },
    setIconContext: (_, icon) => contexts.push(icon),
    peekSvg: () => undefined,
    loadSvg: (icon) => new Promise((resolve) => pending.set(icon.name, resolve)),
    setSvg: (_, svg) => { image.svg = svg; },
  };
  vm.createContext(globals);
  vm.runInContext(code.replace("export const showSelected", "globalThis.showSelected"), globals);
  globals.showSelected();
  state.selectedIcon = { name: "second" };
  globals.showSelected();
  pending.get("first")("<svg id='first'></svg>");
  await Promise.resolve();
  assert.equal(image.svg, undefined);
  pending.get("second")("<svg id='second'></svg>");
  await Promise.resolve();
  assert.equal(image.svg, "<svg id='second'></svg>");
  assert.equal(contexts.at(-1).name, "second");
  assert.equal(contexts.at(-1).svg, image.svg);
});

test("random order is cached between renders and changes on shuffle and catalog reload", () => {
  const f = filterFixture();
  const first = f.names();
  assert.notDeepEqual(first, f.icons.map((icon) => icon.name));
  assert.deepEqual(f.names(), first);
  f.filter.shuffleEntries();
  const next = f.names();
  assert.notDeepEqual(next, first);
  assert.deepEqual([...next].sort(), [...first].sort());
  f.setRandom(0.9);
  f.filter.rebuildIndex();
  assert.notDeepEqual(f.names(), next);
  f.icons.length = 0;
  f.filter.rebuildIndex();
  f.filter.shuffleEntries();
  assert.deepEqual(f.names(), []);
  f.icons.push(sampleIcons[0]);
  f.filter.rebuildIndex();
  f.filter.shuffleEntries();
  assert.deepEqual(f.names(), ["cat"]);
});

test("family and category scope retain groups and respect selected filters without duplicates", () => {
  const f = filterFixture({ randomizeShuffle: "family" });
  assert.deepEqual(Array.from(f.filter.filterAndSort(), (icon) => icon.family), [
    "regular", "regular", "solid", "solid", "solid", "solid",
  ]);
  f.viewState.iconFamily = "solid";
  assert.deepEqual([...f.names()].sort(), ["cat", "cat-face", "cat-house", "home"]);
  f.viewState.iconFamily = "all";
  f.viewState.randomizeShuffle = "category";
  const grouped = Array.from(f.filter.filterAndSort());
  assert.deepEqual(grouped.slice(0, 4).map((icon) => icon.name).sort(), ["cat", "cat-face", "cat-house", "wild-cat"]);
  assert.deepEqual(grouped.slice(4).map((icon) => icon.name).sort(), ["home", "house"]);
  assert.equal(new Set(grouped.map(iconKey)).size, sampleIcons.length);
  f.viewState.iconCategory = "buildings";
  assert.deepEqual([...f.names()].sort(), ["cat-house", "home", "house"]);
  f.filter.shuffleEntries();
  assert.deepEqual([...f.names()].sort(), ["cat-house", "home", "house"]);
});

test("search priority outranks shuffle and grouping while equal-priority matches reshuffle", () => {
  for (const randomizeShuffle of ["all", "family", "category"]) {
    const f = filterFixture({ searchText: "cat", randomizeShuffle });
    const verify = () => {
      const names = f.names();
      assert.equal(names[0], "cat");
      assert.deepEqual(names.slice(1, 3).sort(), ["cat-face", "cat-house"]);
      assert.equal(names[3], "wild-cat");
      assert.deepEqual(names.slice(4).sort(), ["home", "house"]);
      return names;
    };
    const first = verify();
    assert.deepEqual(verify(), first);
    f.setRandom(0.9);
    f.filter.shuffleEntries();
    assert.notDeepEqual(verify(), first);
    f.viewState.matchWholeWord = true;
    assert.deepEqual(f.names(), ["cat"]);
  }
});

test("the title whole-word action filters using the current pending search", () => {
  const f = filterFixture({ searchText: "old", matchWholeWord: false });
  const source = fs.readFileSync(path.join(root, "media", "events.js"), "utf8");
  const start = source.indexOf('case "SetWholeWord":');
  const end = source.indexOf('case "SetIconAnimation":', start);
  const results = [];
  const dom = { search: { value: "  cat  " }, wholeWordBtn: { setAttribute() {} } };
  vm.runInNewContext(`switch (type) { ${source.slice(start, end)} }`, {
    type: "SetWholeWord", value: true, dom, viewState: f.viewState,
    setViewState: (key, value) => { f.viewState[key] = value; },
    refresh: () => results.push(f.names()),
  });
  assert.deepEqual(results, [["cat"]]);
});

test("favorites and recents respect filters in random mode; normal sorting remains unchanged", () => {
  const f = filterFixture({
    favoriteIcons: sampleIcons.slice(0, 3),
    recentIcons: [sampleIcons[5], sampleIcons[0], sampleIcons[4]],
    showOnlyFavoriteIcons: true,
  });
  assert.deepEqual([...f.names()].sort(), ["cat", "cat-face", "cat-house"]);
  f.viewState.showOnlyFavoriteIcons = false;
  f.viewState.showOnlyRecentIcons = true;
  assert.deepEqual([...f.names()].sort(), ["cat", "home", "house"]);
  f.viewState.sortByRandom = false;
  assert.deepEqual(f.names(), ["house", "cat", "home"]);
  f.viewState.showOnlyRecentIcons = false;
  f.viewState.sortByFeature = false;
  assert.deepEqual(f.names(), ["cat", "cat-face", "cat-house", "home", "house", "wild-cat"]);
  f.viewState.sortByFeature = true;
  f.viewState.searchText = "cat";
  assert.equal(f.names()[0], "cat");
});

test("feature sort orders families alphabetically and restores featured category order", () => {
  const f = filterFixture({ sortByRandom: false });
  f.icons.length = 0;
  f.icons.push(
    { name: "zoo", label: "Zoo", family: "Font Awesome", categories: ["animals"] },
    { name: "web", label: "Web", family: "ant-design", categories: ["web"] },
    { name: "ant", label: "Ant", family: "ant-design", categories: ["animals"] },
    { name: "ape", label: "Ape", family: "ant-design", categories: ["animals"] },
  );
  f.filter.rebuildIndex();
  assert.deepEqual(f.names(), ["ant", "ape", "web", "zoo"]);
  f.viewState.iconFamily = "ant-design";
  assert.deepEqual(f.names(), ["ant", "ape", "web"]);
  f.viewState.iconFamily = "all";
  f.viewState.iconCategory = "animals";
  assert.deepEqual(f.names(), ["ant", "ape", "zoo"]);
});

test("Font Awesome 7 featured order starts with address-card", () => {
  const f = filterFixture({ sortByRandom: false });
  f.icons.length = 0;
  for (const family of ["Font Awesome 7 - regular", "Font Awesome 7 - solid"]) {
    const meta = JSON.parse(fs.readFileSync(path.join(root, "icons", family, "_meta.json"), "utf8"));
    f.icons.push(...meta.icons.map((icon) => ({ ...icon, label: icon.name, family })));
  }
  f.filter.rebuildIndex();
  for (const family of ["Font Awesome 7 - regular", "Font Awesome 7 - solid"]) {
    f.viewState.iconFamily = family;
    assert.equal(f.names()[0], "address-card", family);
  }
  f.viewState.iconFamily = "all";
  assert.equal(f.names()[0], "address-card");
});

test("alphabetical sort uses icon names across families, including search and favorites", () => {
  const f = filterFixture({ sortByFeature: false, sortByRandom: false });
  f.icons.splice(0, f.icons.length,
    { name: "zebra", label: "Aardvark", family: "ant-design", categories: ["animals"] },
    { name: "Apple", label: "Zebra", family: "Font Awesome", categories: ["animals"] },
    { name: "bear", label: "Bear", family: "bootstrap", categories: ["animals"] },
  );
  f.filter.rebuildIndex();
  const expected = ["Apple", "bear", "zebra"];
  assert.deepEqual(f.names(), expected);
  f.viewState.searchText = "animals";
  assert.deepEqual(f.names(), expected);
  f.viewState.searchText = "";
  f.viewState.favoriteIcons = [...f.icons];
  f.viewState.showOnlyFavoriteIcons = true;
  assert.deepEqual(f.names(), expected);
  f.viewState.iconCategory = "animals";
  assert.deepEqual(f.names(), expected);
});

test("alphabetical sort breaks matching icon name ties by family", () => {
  const f = filterFixture({ sortByFeature: false, sortByRandom: false });
  f.icons.splice(0, f.icons.length,
    { name: "0", label: "Zero", family: "Font Awesome 7", categories: ["numbers"] },
    { name: "1", label: "One", family: "ant-design", categories: ["numbers"] },
    { name: "0", label: "Zero", family: "bootstrap", categories: ["numbers"] },
    { name: "0", label: "Zero", family: "ant-design", categories: ["numbers"] },
    { name: "Apple", label: "Apple", family: "Font Awesome 7", categories: ["numbers"] },
    { name: "apple", label: "Apple", family: "bootstrap", categories: ["numbers"] },
  );
  f.filter.rebuildIndex();
  const order = () => Array.from(f.filter.filterAndSort(), (icon) => `${icon.name}:${icon.family}`);
  const expected = ["0:ant-design", "0:bootstrap", "0:Font Awesome 7", "1:ant-design", "apple:bootstrap", "Apple:Font Awesome 7"];
  assert.deepEqual(order(), expected);
  f.viewState.iconCategory = "numbers";
  assert.deepEqual(order(), expected);
  f.viewState.searchText = "0";
  assert.deepEqual(order(), expected.slice(0, 3));
  f.viewState.searchText = "";
  f.viewState.favoriteIcons = [...f.icons];
  f.viewState.showOnlyFavoriteIcons = true;
  assert.deepEqual(order(), expected);
});

test("alphabetical sort orders real Font Awesome 6 icons before version 7", () => {
  const f = filterFixture({ sortByFeature: false, sortByRandom: false });
  f.icons.length = 0;
  for (const family of ["Font Awesome 7 - solid", "font-awesome-6"]) {
    const meta = JSON.parse(fs.readFileSync(path.join(root, "icons", family, "_meta.json"), "utf8"));
    const icon = meta.icons.find(({ name }) => name === "0");
    assert.ok(icon, `Missing 0 icon in ${family}`);
    f.icons.push({ ...icon, label: icon.name, family });
  }
  f.filter.rebuildIndex();
  const families = () => Array.from(f.filter.filterAndSort(), (icon) => icon.family);
  assert.deepEqual(families(), ["font-awesome-6", "Font Awesome 7 - solid"]);
  f.viewState.searchText = "0";
  assert.deepEqual(families(), ["font-awesome-6", "Font Awesome 7 - solid"]);
});

test("webview shuffle messages reorder immediately and ignore shuffle outside random mode", () => {
  const f = filterFixture();
  const rendered = [];
  let receive;
  const render = { refresh: () => rendered.push(f.names()) };
  const events = loadMedia("events.js", {
    "./state.js": { viewState: f.viewState, iconKey },
    "./loader.js": {}, "./catalog.js": {}, "./filter.js": f.filter,
    "./render.js": render, "./animations.js": {}, "./tooltip.js": {},
    "./toolbar.js": {}, "./comparison.js": { createComparison: () => ({}) },
  }, {
    document: { documentElement: { classList: { toggle() {} } } },
    window: { addEventListener: (_, listener) => { receive = listener; } },
  }, "\nexport { bindExtensionMessages };");
  events.bindExtensionMessages();
  const before = f.names();
  receive({ data: { type: "ShuffleIcons" } });
  assert.equal(rendered.length, 1);
  assert.notDeepEqual(rendered[0], before);
  receive({ data: { type: "SetIconSort", value: { sortByRandom: false, sortByFeature: false, randomizeShuffle: "all" } } });
  const alphabetical = f.names();
  receive({ data: { type: "ShuffleIcons" } });
  assert.equal(rendered.length, 2);
  assert.deepEqual(f.names(), alphabetical);
  receive({ data: { type: "SetIconSort", value: { sortByRandom: true, sortByFeature: false, randomizeShuffle: "family" } } });
  assert.equal(rendered.length, 3);
  assert.notDeepEqual(f.names(), alphabetical);
  const grouped = f.names();
  receive({ data: { type: "SetIconSort", value: { sortByRandom: true, sortByFeature: false, randomizeShuffle: "family" } } });
  assert.deepEqual(f.names(), grouped);
  receive({ data: { type: "SetIconSort", value: { sortByRandom: true, sortByFeature: false, randomizeShuffle: "category" } } });
  assert.deepEqual(f.names().slice(0, 4).sort(), ["cat", "cat-face", "cat-house", "wild-cat"]);
});

test("host reshuffles on reopening and reload without replacing the ready webview", async () => {
  const f = fixture();
  f.stubs["Settings.ts"].Settings.randomizeShuffle = "all";
  const IconsView = f.load("src\\IconView_Sidebar\\index.ts").IconsView;
  const view = new IconsView(f.uri(root), f.storage, f.favorites, f.recent, f.catalog, sampleIcons);
  const messages = [];
  let visibilityChanged;
  let htmlChanges = 0;
  const webviewView = {
    visible: true,
    webview: { postMessage: async (message) => { messages.push(message); return true; }, onDidReceiveMessage() {} },
    onDidDispose() {},
    onDidChangeVisibility: (listener) => { visibilityChanged = listener; },
  };
  view.showPage = () => { htmlChanges++; view._pageReady = false; };
  await f.storage.setValue("sortByRandom", true);
  assert.equal(f.global.get("sortByRandom"), true);
  await view.resolveWebviewView(webviewView);
  assert.equal(htmlChanges, 1);
  view._pageReady = true;
  webviewView.visible = false;
  visibilityChanged();
  assert.equal(messages.length, 0);
  webviewView.visible = true;
  visibilityChanged();
  assert.deepEqual(messages.map((message) => message.type), ["SetIconSort", "ShuffleIcons"]);
  f.stubs["Settings.ts"].Settings.randomizeShuffle = "category";
  view.syncSort();
  assert.equal(messages.at(-1).value.randomizeShuffle, "category");
  view.shuffleIcons();
  view.scheduleRender = () => {};
  await view.refreshView(sampleIcons, false);
  assert.equal(messages.filter((message) => message.type === "ShuffleIcons").length, 3);
  assert.equal(htmlChanges, 1);
  await f.storage.setValue("sortByRandom", false);
  view.shuffleIcons();
  assert.equal(messages.filter((message) => message.type === "ShuffleIcons").length, 3);
  await view.resolveWebviewView(webviewView);
  assert.equal(htmlChanges, 2);
});

test("animations shuffle on demand, keep search priority, and group by category scope", () => {
  const source = fs.readFileSync(path.join(root, "media", "animationsView.js"), "utf8");
  const animations = ["zoom", "spin", "spin-fast", "fast-spin", "fade"].map((id) => ({
    id, label: id, keywords: [], categories: [id === "fade" || id === "zoom" ? "b" : "a"],
  }));
  let random = 0;
  const context = {
    animations,
    state: { category: "all", searchText: "", sortByFeature: true, sortByRandom: true, randomizeShuffle: "all" },
    ...loadMedia("search.js", {}),
    ...loadMedia("shuffle.js", {}, { Math: { random: () => random, floor: Math.floor } }),
  };
  const slice = source.slice(source.indexOf("let randomRanks"), source.indexOf("// ---------- Categories ----------"));
  vm.runInNewContext(`${slice}\nthis.filtered = filtered; this.shuffle = shuffleAnimations;`, context);
  const ids = () => Array.from(context.filtered(animations), ({ id }) => id);

  context.shuffle();
  const first = ids();
  assert.deepEqual(ids(), first);
  random = 0.9;
  context.shuffle();
  assert.notDeepEqual(ids(), first);

  context.state.searchText = "spin";
  assert.deepEqual(ids().slice(0, 2), ["spin", "spin-fast"]);
  assert.equal(ids()[2], "fast-spin");

  context.state.searchText = "";
  context.state.randomizeShuffle = "category";
  assert.deepEqual(ids().slice(3).sort(), ["fade", "zoom"]);
});

test("choosing another animation sort turns random off and shuffle reaches only a ready page", async () => {
  const f = fixture();
  f.stubs["Settings.ts"].Settings.randomizeShuffle = "all";
  const messages = [];
  f.view._view = { webview: { postMessage: async (message) => { messages.push(message); return true; } } };
  f.view.shuffle();
  await f.view.setOption("sortByRandom", true);
  assert.equal(f.contexts.get("animationSortByRandom"), true);
  assert.equal(f.global.get("animationsView.sortByRandom"), true);
  f.view.shuffle();
  assert.deepEqual(messages.map(({ type }) => type), ["UpdateState"]);
  f.view._pageReady = true;
  f.view.shuffle();
  assert.equal(messages.at(-1).type, "ShuffleAnimations");
  await f.view.setOption("sortByFeature", false);
  assert.equal(f.contexts.get("animationSortByRandom"), false);
  assert.equal(messages.at(-1).value.sortByRandom, false);
  f.view.shuffle();
  assert.equal(messages.at(-1).type, "UpdateState");
});

test("shuffle buttons point at icon files that exist", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  for (const name of ["shuffleIcons", "shuffleAnimations"]) {
    const { icon } = manifest.contributes.commands.find(({ command }) => command === `font-awesome.${name}`);
    for (const file of [icon.light, icon.dark]) assert.ok(fs.existsSync(path.join(root, file)), file);
  }
});

test("view title exposes shuffle only in random mode and exactly one checked sort", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const menus = manifest.contributes.menus["view/title"];
  const visible = (when, state) => when.split(" || ").some((part) =>
    part.split(" && ").every((term) => term.startsWith("view == ")
      ? term.slice(8) === state.view : term.startsWith("!") ? !state[term.slice(1)] : !!state[term]));
  for (const [sortByFeature, sortByRandom, checked] of [
    [true, false, "hideSortByFeature"],
    [false, false, "hideSortByAlphabetical"],
    [true, true, "hideSortByRandom"],
    [false, true, "hideSortByRandom"],
  ]) {
    const state = { view: "font-awesome.icons-view", sortByFeature, sortByRandom };
    const active = menus.filter((menu) => visible(menu.when || "", state));
    assert.equal(active.some((menu) => menu.command === "font-awesome.shuffleIcons"), sortByRandom);
    assert.deepEqual(active.filter((menu) => /hideSortBy/.test(menu.command)).map((menu) => menu.command), [`font-awesome.${checked}`]);
  }
  assert.equal(visible(menus.find((menu) => menu.command === "font-awesome.shuffleIcons").when, {
    view: "font-awesome.animations-view", sortByRandom: true,
  }), false);
});
