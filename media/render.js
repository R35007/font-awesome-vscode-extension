import { viewState, iconKey, icons, setViewState, getSnippet, hasSnippet, loadSvg, peekSvg } from "./state.js";
import { allCategories, categoriesByFamily, compareLabels, filterAndSort, findIconByKey } from "./filter.js";
import { selectedAnimation } from "./animations.js";
import { setSvg } from "./sanitize.js";
import { createCardList, canAnimate } from "./cardList.js";
import { createTooltip, tooltipDetails, tooltipCode } from "./tooltip.js";
import { createBadges } from "./badges.js";

const star = '<svg aria-hidden="true" data-prefix="fal" data-icon="star" role="img" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 512" class="svg-inline--fa fa-star fa-w-18 fa-7x"><path fill="currentColor" d="M528.1 171.5L382 150.2 316.7 17.8c-11.7-23.6-45.6-23.9-57.4 0L194 150.2 47.9 171.5c-26.2 3.8-36.7 36.1-17.7 54.6l105.7 103-25 145.5c-4.5 26.3 23.2 46 46.4 33.7L288 439.6l130.7 68.7c23.2 12.2 50.9-7.4 46.4-33.7l-25-145.5 105.7-103c19-18.5 8.5-50.8-17.7-54.6zM405.8 317.9l27.8 162L288 403.5 142.5 480l27.8-162L52.5 203.1l162.7-23.6L288 32l72.8 147.5 162.7 23.6-117.7 114.8z" class=""></path></svg>';
const starFilled = '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 512"><path d="M316.9 18C311.6 7 300.4 0 288.1 0s-23.4 7-28.8 18L195 150.3 51.4 171.5c-12 1.8-22 10.2-25.7 21.7s-.7 24.2 7.9 32.7L137.8 329 113.2 474.7c-2 12 3 24.2 12.9 31.3s23 8 33.8 2.3l128.3-68.5 128.3 68.5c10.8 5.7 23.9 4.9 33.8-2.3s14.9-19.3 12.9-31.3L438.5 329 542.7 225.9c8.6-8.5 11.7-21.2 7.9-32.7s-13.7-19.9-25.7-21.7L381.2 150.3 316.9 18z"/></svg>';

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
  viewBtn: $("view-toggle-btn"),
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

const setIconContext = (element, icon) => {
  const context = { webviewSection: "icon", preventDefaultContextMenuItems: true };
  for (const { value } of dom.snippetType.options) {
    context[`hasIconSnippet_${value}`] = !!icon && hasSnippet(icon, value);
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
    if (revision === previewRevision) setSvg(dom.image, svg);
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
  card.querySelector(".fav-btn").title = favorite ? "Remove from favorites" : "Add to favorites";
  card.ariaLabel = `${label} (${card.dataset.iconFamily})${favorite ? ", favorite" : ""}`;
  card.classList.toggle("favorite", favorite);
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

export const showTooltip = (card, svgLoaded = false) => {
  const icon = findIcon(card.dataset.iconName, card.dataset.iconFamily);
  if (!icon) return;
  const content = tooltipDetails(icon.label, tooltipRows(icon));

  // Snippet types that are not already listed above get a collapsed accordion with the content.
  const type = viewState.copySnippetAs;
  const svg = peekSvg(icon);
  if (svg === undefined && !svgLoaded && !["name", "class", "unicode"].includes(type)) {
    // The snippet is built from the svg, so the tooltip is shown again once the svg is there.
    loadSvg(icon).then(() => tooltip.isFor(card) && showTooltip(card, true));
  }
  const snippet = svg === undefined ? "" : getSnippet({ ...icon, svg }, type, selectedAnimation());
  if (snippet && !["name", "class", "unicode"].includes(type)) {
    content.push(tooltipCode(`Snippet (${type})`, snippet.length > SNIPPET_PREVIEW_LIMIT ? `${snippet.slice(0, SNIPPET_PREVIEW_LIMIT)}…` : snippet));
  }

  tooltip.show(card, ...content);
};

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
  card.innerHTML = `<div class="icon"></div><div class="icon-name"></div><span class="fav-btn" aria-hidden="true">${star}${starFilled}</span>`;
  card.querySelector(".icon-name").textContent = icon.label;
  const image = card.firstElementChild;
  const svg = peekSvg(icon);
  if (svg !== undefined) setSvg(image, svg);
  else {
    image.classList.add("icon--loading");
    loadSvg(icon).then((loaded) => {
      setSvg(image, loaded);
      image.classList.replace("icon--loading", "icon--reveal");
    });
  }
  setIconContext(card, icon);
  return card;
};

const updateCard = (card, icon) => {
  const key = iconKey(icon);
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
export const refresh = (selectFirst, preserveFocus = false) => {
  const result = filterAndSort();
  cardList.render(result, {
    preserveFocus,
    fallbackFocus: dom.search,
    before: () => {
      dom.totalIcons.textContent = result.length;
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
