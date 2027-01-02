// The page of the Animations view, built from the same parts as the icon view. The extension sends the cards with their
// CSS, already adjusted by the controls.
import { createCardList } from "./cardList.js";
import { createTooltip, tooltipDetails, tooltipCode, bindTooltip, bindPreviewTooltips } from "./tooltip.js";
import { debounce, showView, bindViewSelect, showDisplayControls, showCollapsed, bindCollapse, bindSearchRow, bindScrollToTop, bindIconSize, enterIconSize, showResultCount, showMode, bindMode, snippetWrapUpdate } from "./toolbar.js";
import { sanitize, normalize, sortBySearch, compareLabels } from "./search.js";
import { shuffled } from "./shuffle.js";
import { createBadges } from "./badges.js";
import { startLoader } from "./loader.js";
import { enhanceSelect } from "./combobox.js";
import { cleanSvg, setSvg } from "./sanitize.js";
import { favoriteMarkup, showFavorite } from "./favorites.js";
import { recentMarkup, showRecentAction } from "./recent.js";
import { createComparison } from "./comparison.js";

const stopLoader = startLoader();

const vscode = acquireVsCodeApi();
const post = (type, payload) => vscode.postMessage({ type, payload });

const $ = (id) => document.getElementById(id);
const dom = {
  list: $("icons-list"),
  options: $("icon-options"),
  search: $("search-icon-textbox"),
  total: $("total-icons"),
  wholeWordBtn: $("match-whole-word-btn"),
  viewSelect: $("view-select"),
  invertBtn: $("invert-bg-btn"),
  previewIconBtn: $("preview-icon-btn"),
  optionsToggle: $("icon-options-toggle"),
  emptyState: $("empty-state"),
  emptyIcon: $("empty-state-icon"),
  editBtn: $("edit-animations-btn"),
  tooltip: $("icon-tooltip"),
  scrollToTop: $("scroll-to-top"),
  category: $("animation-category"),
  badges: $("selected-icon-category-badges"),
  badgesToggle: $("category-badges-toggle"),
  image: $("selected-icon-image"),
  mode: $("snippet-mode"),
  snippetType: $("snippet-type"),
  slider: $("icon-size-slider"),
  iconSize: $("icon-size"),
};
const controls = [...document.querySelectorAll("[data-control]")];

let state = { controls: {}, searchText: "" };
let animations = [];
let animationsById = new Map();
let selectedIcon;
let iconHover = true;
let favorites = [];
let favoriteIds = new Set();
let recents = [];
let pointerPress = false;
let displayControls = { layout: true, invert: true, wholeWord: true, extra: true, mode: true, snippet: true, size: true };
const comparison = createComparison(post, () => state.iconSize, () => ({
  size: state.iconSize,
  inverted: state.isInverted,
}), (snapshot) => cardList.setCompared(snapshot?.animationDetails?.id));

const setState = (key, value) => {
  state[key] = value;
  post("SET_VIEW_STATE", { key, value });
  if (["iconSize", "isInverted"].includes(key)) comparison.sync();
};

const findAnimation = (id) => animationsById.get(id);
const setFavorites = (items) => {
  favorites = items;
  favoriteIds = new Set(items);
};

/** The selected animation, or the first one when it is not in the list. */
const selected = () => findAnimation(state.selectedId) ?? animations[0];

// ---------- Cards ----------

const tooltip = createTooltip(dom.tooltip);

const updateCardTitle = (card, label) => {
  if (iconHover) card.removeAttribute("title");
  else card.title = label;
};

const animationContext = (animation, extra) => ({
  webviewSection: "animation",
  animationId: animation?.id,
  hasAnimationSnippet: !!animation,
  hasAnimationKeyframes: !!animation?.hasKeyframes,
  preventDefaultContextMenuItems: true,
  ...extra,
});

const createCard = (animation) => {
  const card = document.createElement("li");
  card.className = "icon-item animation-card";
  card.role = "option";
  card.ariaLabel = animation.label;
  card.setAttribute("aria-keyshortcuts", "F");
  card.dataset.animation = animation.id;
  card.dataset.vscodeContext = JSON.stringify(animationContext(animation, { comparisonCard: true }));
  card.innerHTML = `<div class="icon"></div><div class="icon-name"></div>${favoriteMarkup}${recentMarkup}`;
  card.querySelector(".icon-name").textContent = animation.label;
  const svg = (state.useSelectedIcon && cleanSvg(selectedIcon?.svg)) || cleanSvg(animation.icon);
  if (svg) card.firstElementChild.append(svg);
  return card;
};

const updateCard = (card, animation) => {
  card.dataset.vscodeContext = JSON.stringify(animationContext(animation, { comparisonCard: true }));
  updateCardTitle(card, animation.label);
  showFavorite(card, animation.label, favoriteIds.has(animation.id));
  showRecentAction(card, state.showOnlyRecents);
  return animation.id === selected()?.id;
};

let animationSheets = [];
let layoutActive = false;
const cardList = createCardList({
  list: dom.list, keyOf: ({ id }) => id, createCard, updateCard, tooltip,
  onLayoutActivity: (active) => {
    if (layoutActive === active) return;
    layoutActive = active;
    for (const sheet of animationSheets) sheet.disabled = active;
  },
});

let randomRanks = new Map();
const randomRank = ({ id }) => randomRanks.get(id) ?? randomRanks.size;
const shuffleAnimations = () => {
  const previous = animations.toSorted((a, b) => randomRank(a) - randomRank(b));
  randomRanks = new Map(shuffled(previous).map(({ id }, index) => [id, index]));
};
// Animations have no families, so only the category scope forms groups.
const randomGroup = ({ categories }) => state.randomizeShuffle === "category" && state.category === "all" ? categories.toSorted(compareLabels)[0] ?? "" : "";

const collection = () => state.showOnlyRecents ? recents.flatMap((id) => findAnimation(id) ?? []) : state.showOnlyFavorites ? animations.filter(({ id }) => favoriteIds.has(id)) : animations;

const filtered = (source) => {
  const inCategory = state.category === "all" ? source : source.filter(({ categories }) => categories.includes(state.category));
  const query = sanitize(state.searchText.trim());
  const sort = (list) => state.showOnlyRecents || state.sortByFeature ? list : list.toSorted((a, b) => compareLabels(a.label, b.label));
  // Shuffled before searching, so the search priority stays and only equal matches follow the random order.
  const ordered = state.sortByRandom
    ? inCategory.toSorted((a, b) => compareLabels(randomGroup(a), randomGroup(b)) || randomRank(a) - randomRank(b))
    : inCategory;
  if (!query) return state.sortByRandom ? ordered : sort(ordered);
  const matches = ordered
    .map((animation) => ({ animation, name: sanitize(animation.id), label: sanitize(animation.label), nameText: normalize(animation.id), labelText: normalize(animation.label) }))
    .filter(({ animation, name, label }) => {
      const texts = [name, label, ...animation.categories.map(sanitize), ...animation.keywords.map(sanitize)];
      return texts.some((text) => (state.matchWholeWord ? query === text : text.includes(query)));
    });
  const byRelevance = state.sortByRandom || (!state.showOnlyRecents && state.sortByFeature);
  const result = (byRelevance ? sortBySearch(matches, state.searchText) : matches).map(({ animation }) => animation);
  return state.sortByRandom ? result : sort(result);
};

// ---------- Categories ----------

const badges = createBadges(dom.badges, dom.badgesToggle, (category) => setCategory(category));
const showBadges = () => badges.show(selected()?.categories);
const showSelected = () => {
  const animation = selected();
  setSvg(dom.image, state.useSelectedIcon && selectedIcon?.svg || animation?.icon);
  dom.image.dataset.animation = animation?.id ?? "";
  dom.image.dataset.vscodeContext = JSON.stringify(animationContext(animation, { previewIcon: !!animation }));
  dom.image.style.setProperty("--icon-animation-space", animation?.previewSpace ?? 1.45);
  dom.image.classList.toggle("selected-icon-image--inverted", state.isInverted);
};

/** Lists the categories of the animations. The saved one may not exist anymore, e.g. after an edit of the file. */
const renderCategoryOptions = () => {
  const categories = [...new Set(animations.flatMap((animation) => animation.categories))].sort();
  if (state.category !== "all" && !categories.includes(state.category)) setState("category", "all");
  dom.category.replaceChildren(
    dom.category.querySelector(":scope > button"),
    new Option("All", "all"),
    ...categories.map((category) => new Option(category.charAt(0).toUpperCase() + category.slice(1), category))
  );
  dom.category.value = state.category;
};

const setCategory = (category) => {
  setState("category", category);
  dom.category.value = category;
  refresh(false);
};

const showEmptyState = (empty) => {
  if (empty && dom.emptyState.hidden) setSvg(dom.emptyIcon, animations[Math.floor(Math.random() * animations.length)]?.icon);
  dom.emptyState.hidden = !empty;
};

/** Filters and renders the cards. `selectFirst` also selects the first match and scrolls to top. */
const refresh = (selectFirst, options) => {
  const source = collection();
  const result = filtered(source);
  cardList.render(result, {
    ...options,
    fallbackFocus: dom.search,
    before: () => {
      const inCollection = state.showOnlyRecents || state.showOnlyFavorites;
      dom.list.classList.toggle("icons-list--collection", inCollection);
      showResultCount(dom.total, result.length, animations.length, inCollection ? source.length : undefined);
      if (result.length && !result.some(({ id }) => id === state.selectedId)) setState("selectedId", result[0].id);
      if (!selectFirst || !result[0]) return;
      document.documentElement.scrollTo({ top: 0, behavior: "instant" });
      setState("selectedId", result[0].id);
    },
    after: () => {
      showEmptyState(!result.length);
      showBadges();
      showSelected();
    },
  });
};

/** Builds the cards again, e.g. when their icon or CSS changed. Their animations start over. */
const redraw = () => {
  cardList.clearCache();
  refresh(false, { preserveFocus: true, animate: false });
};

const setAnimations = (list) => {
  animations = list;
  animationsById = new Map(list.map((animation) => [animation.id, animation]));
  renderCategoryOptions();
  // Constructed style sheets need no exception in the content security policy. One per animation, so a broken one stays alone.
  animationSheets = list.map(({ previewCss }) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(previewCss);
    sheet.disabled = layoutActive;
    return sheet;
  });
  document.adoptedStyleSheets = [comparison.sheet, ...animationSheets];
};

// ---------- Tooltip and card events ----------

const showAnimationTooltip = (card, animation, size, animationLabel) => {
  if (!animation) return;
  const rows = [["Name", animation.id], ["Class", animation.className], ["Font Awesome", animation.faClass], ["Categories", animation.categories.join(", ")]];
  if (size !== undefined) rows.push(["Size", `${size}px`]);
  if (animationLabel) rows.push(["Animation", animationLabel]);
  tooltip.show(card, ...tooltipDetails(animation.label, rows), tooltipCode("CSS", animation.css));
};

const showTooltip = (card) => showAnimationTooltip(card, findAnimation(card.dataset.animation));
const group = document.getElementById("preview-group");
const comparisonIcon = document.getElementById("comparison-icon");
const tips = bindTooltip({ list: dom.list, tooltip, showCard: showTooltip, isEnabled: () => iconHover, additionalRoots: [group] });
const syncPreviewTitles = bindPreviewTooltips({
  tips, tooltip, current: dom.image, comparison: comparisonIcon,
  isEnabled: () => iconHover,
  showCurrent: (target) => showAnimationTooltip(target, selected(), state.iconSize, selected()?.label),
  showComparison: (target) => {
    const snapshot = comparison.snapshot;
    if (snapshot?.animationDetails) showAnimationTooltip(target, snapshot.animationDetails, snapshot.size, snapshot.animationLabel);
  },
});
document.getElementById("comparison-close").addEventListener("click", tips.hideTip);

const cardOf = ({ target }) => target.closest?.(".icon-item");

const select = (card) => {
  if (card.dataset.animation !== selected()?.id) {
    setState("selectedId", card.dataset.animation);
    showBadges();
    showSelected();
  }
  cardList.select(card);
};

/** Plays the animation of the card from the start, for animations that do not repeat forever. Some animate the shapes of the icon. */
const restart = (card) => {
  const svg = card.querySelector("svg");
  if (!svg) return;
  const animated = [svg, ...svg.querySelectorAll("*")];
  for (const element of animated) element.style.animation = "none";
  svg.getBoundingClientRect();
  for (const element of animated) element.style.animation = "";
};

/** Copies or inserts the selected animation snippet. */
const use = (id) => post(state.snippetMode === "insert" ? "INSERT" : "COPY_ANIMATION", { id, copyType: state.snippetType });

const activate = (card) => {
  restart(card);
  use(card.dataset.animation);
};

const syncFavorites = (items) => {
  const changed = items.length !== favoriteIds.size || items.some((id) => !favoriteIds.has(id));
  setFavorites(items);
  for (const card of dom.list.children) {
    const animation = findAnimation(card.dataset.animation);
    if (animation) {
      showFavorite(card, animation.label, favoriteIds.has(animation.id));
      showRecentAction(card, state.showOnlyRecents);
    }
  }
  if (changed && state.showOnlyFavorites) refresh(false, { preserveFocus: true, animate: false });
};

const toggleFavorite = (card) => {
  const id = card.dataset.animation;
  syncFavorites(favoriteIds.has(id) ? favorites.filter((favorite) => favorite !== id) : [...favorites, id]);
  post("SET_FAVORITES", { value: favorites });
};

dom.list.addEventListener("click", (event) => {
  const card = cardOf(event);
  if (!card) return;
  if (event.target.closest(".fav-btn")) return toggleFavorite(card);
  if (event.target.closest(".recent-remove") && state.showOnlyRecents) {
    tips.hideTip();
    return post("REMOVE_RECENT", { id: card.dataset.animation });
  }
  tips.hideTip();
  select(card);
  activate(card);
});
// With "pause on hover", a card that was just clicked plays until the pointer comes back to it: it would be held at its first frame.
const playPicked = (card) => {
  card.classList.add("animation-card--picked");
  card.addEventListener("pointerleave", () => card.classList.remove("animation-card--picked"), { once: true });
};
dom.list.addEventListener("pointerdown", (event) => {
  if (event.button === 0 && event.target.closest(".fav-btn, .recent-remove")) event.preventDefault();
  pointerPress = true;
  setTimeout(() => (pointerPress = false));
  const card = cardOf(event);
  if (card && !event.target.closest(".fav-btn, .recent-remove")) playPicked(card);
});
dom.list.addEventListener("contextmenu", (event) => cardOf(event) && tips.hideTip());
dom.list.addEventListener("focusin", (event) => {
  const card = cardOf(event);
  if (!card) return;
  cardList.setTabStop(card);
  // Selecting during a press changes the badges and moves the cards, which loses the click.
  if (!pointerPress) select(card);
  if (card.matches(":focus-visible")) tips.scheduleTip(card, 100);
});
dom.list.addEventListener("keydown", (event) => {
  const card = cardOf(event);
  if (!card) return;
  if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    return toggleFavorite(card);
  }
  if (event.key === "Delete" && state.showOnlyRecents && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    tips.hideTip();
    return post("REMOVE_RECENT", { id: card.dataset.animation });
  }
  if (event.key === "Enter" || event.key === " ") {
    // Space would scroll the page otherwise.
    event.preventDefault();
    return activate(card);
  }
  cardList.navigate(event, card);
});

// ---------- Search row ----------

const showInverted = () => {
  dom.invertBtn.setAttribute("aria-pressed", state.isInverted);
  dom.list.classList.toggle("icons-list--inverted", state.isInverted);
  dom.image.classList.toggle("selected-icon-image--inverted", state.isInverted);
};

const showPreviewIcon = () => {
  dom.previewIconBtn.setAttribute("aria-pressed", state.useSelectedIcon);
  dom.previewIconBtn.title = state.useSelectedIcon && selectedIcon ? `Previewing on ${selectedIcon.label}` : "Preview on the selected icon";
};

const showNames = () => {
  showDisplayControls(dom.viewSelect, dom.invertBtn, dom.wholeWordBtn, dom.previewIconBtn, state.showName, displayControls, dom);
  dom.list.classList.toggle("icons-list--icon-only", !state.showName);
};

const refreshSearch = debounce(() => refresh(true));
dom.search.addEventListener("input", () => {
  setState("searchText", dom.search.value.toLowerCase().trim());
  refreshSearch();
});
dom.search.addEventListener("blur", () => {
  dom.search.value = dom.search.value.trim();
});

dom.wholeWordBtn.addEventListener("click", () => {
  dom.search.value = dom.search.value.trim();
  setState("searchText", dom.search.value.toLowerCase());
  setState("matchWholeWord", !state.matchWholeWord);
  dom.wholeWordBtn.setAttribute("aria-pressed", state.matchWholeWord);
  if (dom.search.value) refresh(false);
});

dom.invertBtn.addEventListener("click", () => {
  setState("isInverted", !state.isInverted);
  showInverted();
});

dom.previewIconBtn.addEventListener("click", () => {
  setState("useSelectedIcon", !state.useSelectedIcon);
  showPreviewIcon();
  redraw();
});

bindMode(dom.mode, (mode) => setState("snippetMode", mode));
enhanceSelect(dom.snippetType);
dom.snippetType.addEventListener("change", () => setState("snippetType", dom.snippetType.value));
const setView = bindViewSelect(dom.viewSelect, cardList, (view) => setState("viewType", view));
bindCollapse(dom.optionsToggle, dom.options, (collapsed) => setState("collapsed", collapsed));

bindSearchRow(dom.search, dom.optionsToggle, snippetWrapUpdate(dom.mode, dom.snippetType, dom.options));
bindScrollToTop(dom.scrollToTop, dom.search, cardList);
dom.editBtn.addEventListener("click", () => post("STATUS_ACTION", { key: "editAnimations" }));
dom.image.addEventListener("pointerdown", () => playPicked(dom.image));
dom.image.addEventListener("click", () => {
  tips.hideTip();
  restart(dom.image);
  use(selected()?.id);
});
dom.image.addEventListener("contextmenu", tips.hideTip);
comparisonIcon.addEventListener("pointerdown", () => playPicked(comparisonIcon));
comparisonIcon.addEventListener("click", () => {
  const id = comparison.snapshot?.animationDetails?.id;
  if (!id) return;
  tips.hideTip();
  if (!findAnimation(id)) {
    use(id);
    return;
  }
  const card = [...dom.list.children].find((item) => item.dataset.animation === id);
  if (card) select(card);
  else {
    setState("selectedId", id);
    cardList.select(null);
    showBadges();
    showSelected();
  }
  restart(comparisonIcon);
  use(id);
});
comparisonIcon.addEventListener("contextmenu", tips.hideTip);

const updateComparisonContext = () => {
  const animation = findAnimation(comparison.snapshot?.animationDetails?.id);
  comparisonIcon.dataset.vscodeContext = JSON.stringify(animationContext(animation, { previewIcon: !!animation }));
};

const showComparison = (value) => {
  comparison.show(value);
  updateComparisonContext();
  syncPreviewTitles();
};

// ---------- Controls ----------

/** Which cards play, and whether the one under the pointer holds still. */
const showPreviewMode = () => {
  const { classList } = document.documentElement;
  classList.toggle("animate-all", state.playAll);
  classList.toggle("pause-on-hover", state.pauseOnHover);
};

const showPreferences = () => {
  document.documentElement.classList.toggle("no-view-transitions", !state.showTransitions);
  if (!state.showTransitions) document.activeViewTransition?.skipTransition();
  iconHover = state.showHover;
  for (const card of dom.list.children) updateCardTitle(card, card.ariaLabel);
  tips.setEnabled(iconHover);
  syncPreviewTitles();
};

const showControls = () => {
  for (const control of controls) control.value = state.controls[control.dataset.control] ?? "";
};

const applyControlValues = () =>
  setState("controls", Object.fromEntries(controls
    .filter((control) => control.value !== "")
    .map((control) => [control.dataset.control, control.type === "number" ? Number(control.value) : control.value])));

for (const control of controls) {
  if (control instanceof HTMLSelectElement) {
    enhanceSelect(control);
    control.addEventListener("change", applyControlValues);
    continue;
  }
  control.addEventListener("input", applyControlValues);
  // Shows the value that is used once a value outside the limits was typed.
  control.addEventListener("change", () => {
    if (control.value !== "") control.value = Math.min(Number(control.max), Math.max(Number(control.min), Number(control.value)));
  });
}

enhanceSelect(dom.category);
dom.category.addEventListener("change", () => {
  setState("category", dom.category.value);
  refresh(true);
});

// ---------- Messages ----------

/** Runs a change that can move the cards, keeping the view at the same place. */
const changeLayout = (change) => {
  const anchor = cardList.captureLayoutAnchor();
  change();
  cardList.syncLayout(anchor);
};

const setIconSize = (size) => dom.list.style.setProperty("--icon-size", `${size}px`);
const showIconSize = bindIconSize(dom, (size) => {
  cardList.resizeIcons(size);
  state.iconSize = size;
  comparison.sync(false);
  comparison.resize();
}, (size) => {
  post("SET_VIEW_STATE", { key: "iconSize", value: size });
  comparison.sync();
});

window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => cardList.syncLayout());

window.addEventListener("message", ({ data }) => {
  const { type, value } = data ?? {};
  switch (type) {
    case "Init":
      state = value.state;
      displayControls = value.displayControls;
      setFavorites(value.favorites);
      recents = value.recents;
      iconHover = value.iconHover;
      showControls();
      dom.search.value = state.searchText;
      dom.wholeWordBtn.setAttribute("aria-pressed", state.matchWholeWord);
      showView(dom.viewSelect, dom.list, state.viewType);
      showInverted();
      showCollapsed(dom.optionsToggle, dom.options, state.collapsed);
      showPreviewIcon();
      showNames();
      showMode(dom.mode, state.snippetMode);
      dom.snippetType.value = state.snippetType;
      dom.badges.hidden = !state.showCategoryBadge;
      setIconSize(state.iconSize);
      showIconSize(state.iconSize);
      showPreferences();
      showPreviewMode();
      setAnimations(value.animations);
      shuffleAnimations();
      refresh(false);
      showComparison(value.comparison);
      comparison.setSync(value.syncComparison);
      stopLoader();
      break;
    case "SetDisplayControls":
      displayControls = value;
      showNames();
      break;
    case "SetWholeWord":
      dom.search.value = dom.search.value.trim();
      setState("searchText", dom.search.value.toLowerCase());
      state.matchWholeWord = value;
      dom.wholeWordBtn.setAttribute("aria-pressed", value);
      refresh(false);
      break;
    case "SetSelectedIconPreview":
      state.useSelectedIcon = value;
      showPreviewIcon();
      redraw();
      break;
    case "SetDisplayOption":
      state[value.key] = value.value;
      if (value.key === "viewType") setView(value.value);
      else if (value.key === "isInverted") {
        showInverted();
        comparison.sync();
      } else if (value.key === "snippetMode") showMode(dom.mode, value.value);
      else if (value.key === "snippetType") dom.snippetType.value = value.value;
      else if (value.key === "iconSize") enterIconSize(dom.slider, value.value);
      break;
    case "SelectForCompare": {
      const animation = findAnimation(value);
      if (!animation) {
        post("COMPARISON_ERROR");
        break;
      }
      const request = comparison.begin();
      const svg = state.useSelectedIcon && cleanSvg(selectedIcon?.svg) ? selectedIcon.svg : animation.icon;
      comparison.commit(request, {
        svg,
        label: animation.label,
        size: state.iconSize,
        inverted: state.isInverted,
        animationId: animation.id,
        controls: { ...state.controls },
        pauseOnHover: state.pauseOnHover,
      });
      break;
    }
    case "Reveal":
      if (!findAnimation(value)) {
        post("REVEAL_ERROR");
        break;
      }
      if (cardList.reveal(value)) break;
      setState("searchText", "");
      setState("category", "all");
      setState("showOnlyFavorites", false);
      setState("showOnlyRecents", false);
      dom.search.value = "";
      dom.category.value = "all";
      refresh(false, { animate: false });
      if (!cardList.reveal(value)) post("REVEAL_ERROR");
      break;
    case "SetComparison":
      showComparison(value);
      comparison.sync();
      break;
    case "ToggleSyncComparison":
      comparison.setSync(value);
      break;
    case "UpdateAnimations":
      setAnimations(value);
      redraw();
      updateComparisonContext();
      comparison.sync();
      break;
    case "ClearFilters":
      state.controls = {};
      state.searchText = "";
      state.category = "all";
      showControls();
      dom.search.value = "";
      setAnimations(value);
      cardList.clearCache();
      refresh(true);
      updateComparisonContext();
      comparison.sync();
      break;
    case "UpdateSelectedIcon": {
      const changed = selectedIcon?.svg !== value?.svg;
      selectedIcon = value;
      showPreviewIcon();
      showSelected();
      if (changed && state.useSelectedIcon) redraw();
      break;
    }
    case "UpdateFavorites":
      syncFavorites(value);
      break;
    case "UpdateRecents":
      recents = value;
      if (state.showOnlyRecents) refresh(false, { preserveFocus: true });
      break;
    case "ShuffleAnimations":
      if (!state.sortByRandom) break;
      shuffleAnimations();
      refresh(true, { preserveFocus: true, animate: false });
      break;
    case "UpdateState":
      if ((value.sortByRandom && !state.sortByRandom) || (value.randomizeShuffle && value.randomizeShuffle !== state.randomizeShuffle)) shuffleAnimations();
      Object.assign(state, value);
      showPreferences();
      changeLayout(() => {
        showNames();
        dom.badges.hidden = !state.showCategoryBadge;
        showPreviewMode();
        refresh(false, { preserveFocus: true });
      });
      break;
  }
});

post("WEBVIEW_READY");
