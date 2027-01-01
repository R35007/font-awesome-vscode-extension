import { viewState, iconKey, icons, catalogReady, setViewState, getSnippet, hasSnippet, loadSvg, peekSvg } from "./state.js";
import { allCategories, categoriesByFamily, compareLabels, filterAndSort, findIconByKey, collectionCount } from "./filter.js";
import { selectedAnimation } from "./animations.js";
import { setSvg } from "./sanitize.js";
import { createCardList, canAnimate } from "./cardList.js";
import { showResultCount } from "./toolbar.js";
import { createTooltip, tooltipDetails, tooltipCode } from "./tooltip.js";
import { createBadges } from "./badges.js";
import { favoriteMarkup, showFavorite } from "./favorites.js";
import { recentMarkup, showRecentAction } from "./recent.js";


const $ = (id) => document.getElementById(id);

export const dom = {
  list: $("icons-list"),
  emptyState: $("empty-state"),
  emptyIcon: $("empty-state-icon"),
  addFolderBtn: $("add-custom-folder-btn"),
  family: $("icon-family"),
  category: $("icon-category"),
  categoryCount: $("category-count"),
  styleCount: $("style-count"),
  totalIcons: $("total-icons"),
  slider: $("icon-size-slider"),
  sizeDecrease: $("icon-size-decrease"),
  sizeIncrease: $("icon-size-increase"),
  badges: $("selected-icon-category-badges"),
  badgesToggle: $("category-badges-toggle"),
  image: $("selected-icon-image"),
  viewSelect: $("view-select"),
  wholeWordBtn: $("match-whole-word-btn"),
  invertBtn: $("invert-bg-btn"),
  animation: $("icon-animation"),
  iconSize: $("icon-size"),
  mode: $("snippet-mode"),
  snippetType: $("snippet-type"),
  search: $("search-icon-textbox"),
  options: $("icon-options"),
  optionsToggle: $("icon-options-toggle"),
  scrollToTop: $("scroll-to-top"),
  tooltip: $("icon-tooltip")
};

export const tooltip = createTooltip(dom.tooltip);

let onBadgePick = () => {};
export const badges = createBadges(dom.badges, dom.badgesToggle, (category) => onBadgePick(category));
export const bindBadgePick = (handler) => {
  onBadgePick = handler;
};

// Paints the slider track up to the current value.
export const updateSliderFill = () => {
  const { min, max, value } = dom.slider;
  dom.slider.style.setProperty("--fill", (value - min) / (max - min));
};

// ---------- Selected icon ----------

export const setIconContext = (element, icon, comparisonCard = false) => {
  const context = { webviewSection: "icon", comparisonCard, previewIcon: !comparisonCard && !!icon, preventDefaultContextMenuItems: true };
  const source = icon && { ...icon, svg: peekSvg(icon) ?? "" };
  for (const { value } of dom.snippetType.options) {
    context[`hasIconSnippet_${value}`] = !!source && hasSnippet(source, value);
  }
  element.dataset.vscodeContext = JSON.stringify(context);
};

let previewTransition = null;
let previewRevision = 0;

// A right-button press opens the context menu, so the selection it causes is not animated (see cardList.js).
let contextPress = false;
let contextPressTimer;
document.addEventListener(
  "pointerdown",
  (event) => {
    clearTimeout(contextPressTimer);
    contextPress = event.button === 2;
    if (!contextPress) return;
    previewTransition?.skipTransition();
    contextPressTimer = setTimeout(() => (contextPress = false), 1000);
  },
  true
);

export const showSelected = (animate = false) => {
  const icon = viewState.selectedIcon;
  const revision = ++previewRevision;

  badges.show(icon.categories);

  setIconContext(dom.image, icon);
  const updateImage = (svg) => {
    if (revision === previewRevision) {
      setSvg(dom.image, svg);
      setIconContext(dom.image, { ...icon, svg });
    }
  };

  previewTransition?.skipTransition();
  previewTransition = null;
  // The svg of a built-in icon is read from its file; the preview of the previous icon stays until it arrives.
  const known = peekSvg(icon);
  if (known === undefined) {
    dom.image.classList.remove("selected-icon-image--transitioning");
    loadSvg(icon).then((svg) => updateImage(svg));
    return;
  }
  if (!animate || contextPress || !canAnimate() || !dom.image.getClientRects().length || !dom.image.querySelector("svg")) {
    dom.image.classList.remove("selected-icon-image--transitioning");
    updateImage(known);
    return;
  }

  dom.image.classList.add("selected-icon-image--transitioning");
  previewTransition = document.startViewTransition(() => updateImage(known));
  previewTransition.ready.catch((error) => {
    if (error.name !== "AbortError") console.error("Icon preview transition could not start", error);
  });
  previewTransition.finished.catch((error) => {
    if (error.name !== "AbortError") console.error("Icon preview transition failed", error);
  }).finally(() => {
    if (revision !== previewRevision) return;
    previewTransition = null;
    dom.image.classList.remove("selected-icon-image--transitioning");
  });
};

// ---------- Favorites ----------

const favoriteKeys = new Set(viewState.favoriteIcons.map(iconKey));

const renderFavorite = (card, label, favorite) => {
  showFavorite(card, `${label} (${card.dataset.iconFamily})`, favorite);
  showRecentAction(card, viewState.showOnlyRecentIcons);
};

export const syncFavoriteIcons = (favorites) => {
  viewState.favoriteIcons = favorites;
  favoriteKeys.clear();
  favorites.forEach((icon) => favoriteKeys.add(iconKey(icon)));
  for (const card of dom.list.children) {
    const icon = findIcon(card.dataset.iconName, card.dataset.iconFamily);
    if (icon) renderFavorite(card, icon.label, favoriteKeys.has(iconKey(icon)));
  }
};

export const toggleFavorite = (card) => {
  const icon = findIcon(card.dataset.iconName, card.dataset.iconFamily);
  if (!icon) return;

  const key = iconKey(icon);
  const favorite = !favoriteKeys.has(key);
  if (favorite) {
    favoriteKeys.add(key);
    // Only a reference is kept; the icon itself is found again through the icons of the page.
    viewState.favoriteIcons.push({ name: icon.name, family: icon.family });
  } else {
    favoriteKeys.delete(key);
    viewState.favoriteIcons = viewState.favoriteIcons.filter((item) => iconKey(item) !== key);
  }
  setViewState("favoriteIcons", viewState.favoriteIcons);
  renderFavorite(card, icon.label, favorite);
  if (viewState.showOnlyFavoriteIcons && !viewState.showOnlyRecentIcons) refresh(false, true);
};

// ---------- Tooltip ----------

const SNIPPET_PREVIEW_LIMIT = 4000;

const tooltipRows = (icon) => [
  ["Name", icon.name],
  ["Class", icon.class],
  ["Unicode", icon.unicode && `U+${icon.unicode.toUpperCase()}`],
  ["Family", icon.family],
  ["Categories", icon.categories?.join(", ")]
];

export const showIconTooltip = (card, icon, { size, animationLabel, animation = selectedAnimation(), svgLoaded = false } = {}) => {
  if (!icon) return;
  const rows = tooltipRows(icon);
  if (size !== undefined) rows.push(["Size", `${size}px`]);
  if (animationLabel) rows.push(["Animation", animationLabel]);
  const content = tooltipDetails(icon.label, rows);

  // Snippet types that are not already listed above get a collapsed accordion with the content.
  const type = viewState.copySnippetAs;
  const svg = peekSvg(icon);
  if (svg === undefined && !svgLoaded && !["name", "class", "unicode"].includes(type)) {
    // The snippet is built from the svg, so the tooltip is shown again once the svg is there.
    loadSvg(icon).then(() => tooltip.isFor(card) && showIconTooltip(card, icon, { size, animationLabel, animation, svgLoaded: true }));
  }
  const snippet = svg === undefined ? "" : getSnippet({ ...icon, svg }, type, animation);
  if (snippet && !["name", "class", "unicode"].includes(type)) {
    content.push(tooltipCode(`Snippet (${type})`, snippet.length > SNIPPET_PREVIEW_LIMIT ? `${snippet.slice(0, SNIPPET_PREVIEW_LIMIT)}…` : snippet));
  }

  tooltip.show(card, ...content);
};

export const showTooltip = (card) => showIconTooltip(card, findIcon(card.dataset.iconName, card.dataset.iconFamily));

// ---------- Icon cards ----------

const updateCardTitle = (card) => {
  if (viewState.showIconHover) card.removeAttribute("title");
  else card.title = card.dataset.iconName;
};

const createCard = (icon) => {
  const card = document.createElement("li");
  card.className = "icon-item";
  card.role = "option";
  // An option cannot hold a button, so the star is only a mouse shortcut; the keyboard and screen readers use the F key.
  card.setAttribute("aria-keyshortcuts", "F");
  card.dataset.iconName = icon.name;
  card.dataset.iconFamily = icon.family;
  card.innerHTML = `<div class="icon"></div><div class="icon-name"></div>${favoriteMarkup}${recentMarkup}`;
  card.querySelector(".icon-name").textContent = icon.label;
  const image = card.firstElementChild;
  image.addEventListener("animationend", (event) => {
    if (event.target === image && event.animationName === "icon-reveal") image.classList.remove("icon--reveal");
  });
  const svg = peekSvg(icon);
  if (svg !== undefined) setSvg(image, svg);
  else {
    image.classList.add("icon--loading");
    loadSvg(icon).then((loaded) => {
      setSvg(image, loaded);
      image.classList.replace("icon--loading", "icon--reveal");
      setIconContext(card, { ...icon, svg: loaded }, true);
    });
  }
  setIconContext(card, icon, true);
  return card;
};

const updateCard = (card, icon) => {
  // Reinserted cached cards must not replay the loading reveal inside a view-transition snapshot.
  card.firstElementChild.classList.remove("icon--reveal");
  const key = iconKey(icon);
  setIconContext(card, icon, true);
  updateCardTitle(card);
  renderFavorite(card, icon.label, favoriteKeys.has(key));
  return key === iconKey(viewState.selectedIcon);
};

export const cardList = createCardList({ list: dom.list, keyOf: iconKey, createCard, updateCard, tooltip });
export const { syncLayout, captureLayoutAnchor, setTabStop, select: selectCard } = cardList;

export const updateIconTitles = () => {
  for (const card of dom.list.children) updateCardTitle(card);
};

let lastEmptyIcon;

// Only small icons that follow the text color are used, so the watermark matches the theme.
const isWatermarkSafe = (svg) =>
  typeof svg === "string" && svg.startsWith("<svg") && svg.length <= 6000 && svg.includes("currentColor") && !/<script|<foreignObject|<iframe|<object|<embed|\son\w+\s*=|javascript:/i.test(svg);

// The svg of the icons is loaded on demand, so a few random icons are asked at once and the first suitable one is used.
const WATERMARK_CANDIDATES = 12;
let watermarkRequest = 0;

const pickWatermarkIcon = async () => {
  const candidates = new Set();
  for (let attempt = 0; attempt < WATERMARK_CANDIDATES * 4 && candidates.size < WATERMARK_CANDIDATES; attempt++) {
    const icon = icons[Math.floor(Math.random() * icons.length)];
    if (icon && icon !== lastEmptyIcon) candidates.add(icon);
  }
  const loaded = await Promise.all([...candidates].map(async (icon) => ({ icon, svg: await loadSvg(icon) })));
  return loaded.find(({ svg }) => isWatermarkSafe(svg));
};

/** Shows a large watermark icon instead of an empty list. A new random icon is picked each time the empty state appears. */
const showEmptyState = (empty) => {
  if (empty && dom.emptyState.hidden) {
    const request = ++watermarkRequest;
    dom.emptyIcon.replaceChildren();
    pickWatermarkIcon().then((picked) => {
      if (request !== watermarkRequest || dom.emptyState.hidden) return;
      lastEmptyIcon = picked?.icon;
      setSvg(dom.emptyIcon, picked?.svg);
    });
  }
  dom.emptyState.hidden = !empty;
};

/** Filters, sorts and renders the icons. `selectFirst` also selects the first match and scrolls to top. */
export const refresh = (selectFirst, preserveFocus = false, animate = true) => {
  if (!catalogReady) return 0;
  const result = filterAndSort();
  cardList.render(result, {
    preserveFocus,
    animate,
    fallbackFocus: dom.search,
    before: () => {
      const inCollection = viewState.showOnlyRecentIcons || viewState.showOnlyFavoriteIcons;
      showResultCount(dom.totalIcons, result.length, icons.length, inCollection ? collectionCount() : undefined);
      if (!selectFirst || !result[0]) return;
      // Instant, so the jump to the top does not fight the view transition.
      document.documentElement.scrollTo({ top: 0, behavior: "instant" });
      setViewState("selectedIcon", result[0]);
      showSelected();
    },
    after: () => showEmptyState(!result.length)
  });
  return result.length;
};

// Dropdown labels start with a capital letter; the option values stay untouched.
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Lists the families of the icons the page holds. */
export const renderFamilyOptions = () => {
  dom.family.replaceChildren(
    dom.family.querySelector(":scope > button"),
    new Option("All", "all"),
    ...[...categoriesByFamily.keys()].map((family) => new Option(capitalize(family), family))
  );
  dom.family.value = viewState.iconFamily;
  dom.styleCount.textContent = categoriesByFamily.size;
};

/** The saved filters may not exist in the icons shown now (e.g. a family that was disabled). */
export const normalizeFilters = () => {
  if (viewState.iconFamily !== "all" && !categoriesByFamily.has(viewState.iconFamily)) {
    setViewState("iconFamily", "all");
    dom.family.value = "all";
  }
  const categories = viewState.iconFamily === "all" ? allCategories : categoriesByFamily.get(viewState.iconFamily);
  if (viewState.iconCategory !== "all" && !categories.includes(viewState.iconCategory.toLowerCase())) {
    setViewState("iconCategory", "all");
  }
};

export const renderCategoryOptions = () => {
  const families = viewState.iconFamily === "all" ? [...categoriesByFamily.keys()].sort(compareLabels) : [viewState.iconFamily];
  const categories = categoriesByFamily.get(viewState.iconFamily) ?? allCategories;
  if (viewState.iconCategory !== "all" && !categories.includes(viewState.iconCategory)) setViewState("iconCategory", "all");

  // Every category is listed under the family it belongs to.
  const groups = families.map((family) => {
    const group = document.createElement("optgroup");
    group.label = capitalize(family);
    group.append(
      ...(categoriesByFamily.get(family) ?? []).map((category) => {
        const option = new Option(capitalize(category), category);
        option.dataset.family = family;
        return option;
      })
    );
    return group;
  });

  dom.category.replaceChildren(dom.category.querySelector(":scope > button"), new Option("All", "all"), ...groups);
  dom.category.value = viewState.iconCategory;
  dom.categoryCount.textContent = categories.length;
};

export const findIcon = (name, family) => findIconByKey(iconKey({ name, family }));
