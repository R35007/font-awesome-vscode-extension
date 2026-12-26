import { viewState, iconKey, icons, setViewState, getSnippet, hasSnippet, loadSvg, peekSvg } from "./state.js";
import { allCategories, categoriesByFamily, compareLabels, filterAndSort, findIconByKey } from "./filter.js";
import { reducedMotion } from "./motion.js";
import { selectedAnimation } from "./animations.js";
import { setSvg } from "./sanitize.js";

const CHUNK_SIZE = 100;
// Windowed views keep this many viewport heights of cards rendered above and below the visible area.
const OVERSCAN_VIEWPORTS = 1;
// The staggered view drops the cards that are further than this below the viewport.
const TAIL_VIEWPORTS = 3;
const MIN_TAIL_PX = 1500;
// Cards laid out first to learn the column count; also the row height used until real rows are measured.
const PROBE_SIZE = 120;
const FALLBACK_STRIDE = 60;
const CARD_CACHE_LIMIT = 1500;
const MAX_RESTORED_CARDS = 1500;
// Every named card is captured as two textures and animated by the compositor; too many make the transition stall.
const MAX_ANIMATED_CARDS = 60;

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

// While a view transition runs, the page under the pointer is hit-tested as the root element, which has no
// data-vscode-context, so a right-click showed Cut / Copy / Paste instead of our menu. A right-button press
// therefore ends the running transition and the selection it causes is not animated.
let contextPress = false;
let contextPressTimer;
document.addEventListener(
  "pointerdown",
  (event) => {
    clearTimeout(contextPressTimer);
    contextPress = event.button === 2;
    if (!contextPress) return;
    document.activeViewTransition?.skipTransition();
    previewTransition?.skipTransition();
    contextPressTimer = setTimeout(() => (contextPress = false), 1000);
  },
  true
);

export const showSelected = (animate = false) => {
  const icon = viewState.selectedIcon;
  const revision = ++previewRevision;

  const categories = [...(icon.categories ?? [])].sort().map((category) =>
    Object.assign(document.createElement("button"), { type: "button", className: "badge", textContent: category })
  );
  const summary = Object.assign(document.createElement("span"), { textContent: `Categories : ${categories.length} ` });
  const list = Object.assign(document.createElement("div"), { className: "badge-list" });
  list.append(summary, ...categories);
  dom.badges.replaceChildren(list, dom.badgesToggle);
  updateBadgesToggle();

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

// ---------- Category badges (one line, "Show more" / "Show less") ----------

const badgesList = () => dom.badges.querySelector(".badge-list");

export const updateBadgesToggle = () => {
  const list = badgesList();
  const expanded = dom.badges.classList.contains("expanded");
  const overflowing = !!list && list.scrollHeight > list.clientHeight + 1;
  const toggle = dom.badgesToggle;

  toggle.hidden = !expanded && !overflowing;
  toggle.textContent = expanded ? "Show less" : "•••";
  toggle.setAttribute("aria-expanded", expanded);
  toggle.setAttribute("aria-label", expanded ? "Show fewer categories" : "Show more categories");
  toggle.title = expanded ? "Show less" : "Show more";
};

export const setBadgesExpanded = (expanded) => {
  dom.badges.classList.toggle("expanded", expanded);
  updateBadgesToggle();
};

export const isBadgeHidden = (badge) => {
  const list = badgesList();
  return !dom.badges.classList.contains("expanded") && badge.offsetTop >= list.clientHeight;
};

new ResizeObserver(updateBadgesToggle).observe(dom.badges);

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

const TOOLTIP_ANCHOR = "--tip-anchor";
const SNIPPET_PREVIEW_LIMIT = 4000;
let tooltipCard = null;
let anchorCard = null;

const tooltipRows = (icon) => [
  ["Name", icon.name],
  ["Class", icon.class],
  ["Unicode", icon.unicode && `U+${icon.unicode.toUpperCase()}`],
  ["Family", icon.family],
  ["Categories", icon.categories?.join(", ")]
].filter(([, value]) => value);

export const showTooltip = (card, svgLoaded = false) => {
  const icon = findIcon(card.dataset.iconName, card.dataset.iconFamily);
  if (!icon) return;
  hideTooltip();
  dom.tooltip.style.positionArea = "";
  dom.tooltip.style.positionTryFallbacks = "";
  dom.tooltip.style.removeProperty("--tip-available-height");
  dom.tooltip.classList.remove(
    "icon-tooltip--bottom-left",
    "icon-tooltip--bottom-right",
    "icon-tooltip--top-left",
    "icon-tooltip--top-right"
  );

  const title = Object.assign(document.createElement("strong"), { textContent: icon.label });
  const details = document.createElement("dl");
  for (const [term, value] of tooltipRows(icon)) {
    details.append(
      Object.assign(document.createElement("dt"), { textContent: term }),
      Object.assign(document.createElement("dd"), { textContent: value })
    );
  }
  dom.tooltip.replaceChildren(title, details);

  // Snippet types that are not already listed above get a collapsed accordion with the content.
  const type = viewState.copySnippetAs;
  const svg = peekSvg(icon);
  if (svg === undefined && !svgLoaded && !["name", "class", "unicode"].includes(type)) {
    // The snippet is built from the svg, so the tooltip is shown again once the svg is there.
    loadSvg(icon).then(() => tooltipCard === card && showTooltip(card, true));
  }
  const snippet = svg === undefined ? "" : getSnippet({ ...icon, svg }, type, selectedAnimation());
  if (snippet && !["name", "class", "unicode"].includes(type)) {
    const accordion = document.createElement("details");
    const code = Object.assign(document.createElement("code"), {
      textContent: snippet.length > SNIPPET_PREVIEW_LIMIT ? `${snippet.slice(0, SNIPPET_PREVIEW_LIMIT)}…` : snippet
    });
    accordion.append(
      Object.assign(document.createElement("summary"), { textContent: `Snippet (${type})` }),
      Object.assign(document.createElement("pre"), { tabIndex: 0 })
    );
    accordion.querySelector("pre").append(code);
    dom.tooltip.append(accordion);
  }

  tooltipCard = card;
  // The previous anchor is kept until now so the tooltip keeps its position while fading out.
  if (anchorCard) anchorCard.style.anchorName = "";
  anchorCard = card;
  card.style.anchorName = TOOLTIP_ANCHOR;
  card.setAttribute("aria-describedby", dom.tooltip.id);
  dom.tooltip.showPopover();

  const rect = card.getBoundingClientRect();
  const alignTooltip = (side, horizontal) => {
    dom.tooltip.style.positionArea = "none";
    dom.tooltip.style.positionTryFallbacks = "none";
    dom.tooltip.classList.add(`icon-tooltip--${side}-${horizontal}`);
  };
  const alignTooltipForOverflow = (width, side) => {
    const centeredLeft = rect.left + rect.width / 2 - width / 2;
    if (centeredLeft + width > document.documentElement.clientWidth - 8) {
      alignTooltip(side, "left");
    } else if (centeredLeft < 8) {
      alignTooltip(side, "right");
    }
  };

  const accordion = dom.tooltip.querySelector("details");
  if (accordion) {
    accordion.open = true;
    const expandedHeight = dom.tooltip.offsetHeight;
    const expandedWidth = dom.tooltip.getBoundingClientRect().width;
    accordion.open = false;
    const above = Math.max(0, rect.top - 6);
    const below = Math.max(0, window.innerHeight - rect.bottom - 6);
    const useBelow = below >= expandedHeight || below >= above;
    dom.tooltip.style.positionArea = `${useBelow ? "bottom" : "top"} span-all`;
    dom.tooltip.style.positionTryFallbacks = "none";
    dom.tooltip.style.setProperty("--tip-available-height", `${useBelow ? below : above}px`);
    alignTooltipForOverflow(expandedWidth, useBelow ? "bottom" : "top");
  } else {
    const isBelow = dom.tooltip.getBoundingClientRect().top >= rect.bottom;
    alignTooltipForOverflow(dom.tooltip.getBoundingClientRect().width, isBelow ? "bottom" : "top");
  }
};

export const isTooltipFor = (card) => tooltipCard === card;

export const hideTooltip = () => {
  if (!tooltipCard) return;
  tooltipCard.removeAttribute("aria-describedby");
  tooltipCard = null;
  dom.tooltip.hidePopover();
};

// ---------- Icon cards ----------

const cards = new Map();
let selectedCard = null;
let tabStopCard = null;

const setCardTabStop = (card, active) => {
  card.tabIndex = active ? 0 : -1;
};

/** The list is a single tab stop (roving tabindex): arrow keys move inside it. */
export const setTabStop = (card) => {
  if (tabStopCard === card) return;
  if (tabStopCard) setCardTabStop(tabStopCard, false);
  tabStopCard = card;
  if (card) setCardTabStop(card, true);
};

const ensureTabStop = () => {
  const stop = [selectedCard, tabStopCard].find((card) => card?.parentNode === dom.list) ?? dom.list.firstElementChild;
  setTabStop(stop);
};

export const getListCards = () => [...dom.list.children];

const updateCardTitle = (card) => {
  if (viewState.showIconHover) card.removeAttribute("title");
  else card.title = card.dataset.iconName;
};

export const updateIconTitles = () => {
  for (const card of dom.list.children) updateCardTitle(card);
};

const getCard = (icon) => {
  const key = iconKey(icon);
  let card = cards.get(key);
  if (!card) {
    card = document.createElement("li");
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
    cards.set(key, card);
  }
  updateCardTitle(card);
  // Cached cards may still carry the tab stop from an earlier render.
  setCardTabStop(card, false);
  renderFavorite(card, icon.label, favoriteKeys.has(key));
  const selected = key === iconKey(viewState.selectedIcon);
  card.classList.toggle("selected", selected);
  card.ariaSelected = selected;
  if (selected) selectedCard = card;
  return card;
};

export const selectCard = (card) => {
  if (selectedCard === card) return;
  selectedCard?.classList.remove("selected");
  selectedCard?.setAttribute("aria-selected", "false");
  card.classList.add("selected");
  card.setAttribute("aria-selected", "true");
  selectedCard = card;
  rememberLayoutAnchor();
};

let queue = [];
let cursor = 0;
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

const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && appendChunk(), {
  rootMargin: "200px"
});

// The position is kept on the card so the keyboard can move by index while most cards are not in the DOM.
const placeCard = (card, index) => {
  card.setAttribute("aria-posinset", index + 1);
  card.setAttribute("aria-setsize", queue.length);
  return card;
};

const cardsFor = (from, to) => {
  const result = [];
  for (let index = from; index < to; index++) result.push(placeCard(getCard(queue[index]), index));
  return result;
};

// Cards that left the DOM are kept for reuse, but not without limit.
const pruneCards = () => {
  if (cards.size <= CARD_CACHE_LIMIT) return;
  for (const [key, card] of cards) if (!card.isConnected) cards.delete(key);
};

const appendChunk = (count = CHUNK_SIZE) => {
  observer.disconnect();
  const end = Math.min(cursor + count, queue.length);
  const fragment = document.createDocumentFragment();
  for (; cursor < end; cursor++) fragment.append(placeCard(getCard(queue[cursor]), cursor));
  dom.list.append(fragment);
  ensureTabStop();
  if (cursor < queue.length) observer.observe(dom.list.lastElementChild);
};

// ---------- Windowed rendering ----------
// The grid and list views hold only the rows near the viewport; spacers stand in for the rows that were removed.
// The staggered view cannot be windowed (its rows depend on the width of every card), so it only drops the
// cards far below the viewport.

let virtual = false;
let layoutKey = "";
let layoutWidth = 0;
let layoutHeight = 0;
let layoutViewportTop = 0;
let lastLayoutAnchor = null;
let cols = 1;
let rangeStart = 0; // virtual: the cards [rangeStart, rangeEnd) are in the DOM
let rangeEnd = 0;
let strides = []; // measured height + gap of every row that has been on screen
let measuredSum = 0;
let measuredRows = 0;
let avgStride = FALLBACK_STRIDE;

const rowStride = (row) => strides[row] ?? avgStride;
const rowGap = () => parseFloat(getComputedStyle(dom.list).rowGap) || 0;
const listTop = () => dom.list.getBoundingClientRect().top + window.scrollY;

const setSpacers = (top, bottom) => {
  dom.list.style.paddingTop = `${top}px`;
  dom.list.style.paddingBottom = `${bottom}px`;
};

const layoutKeyOf = () => {
  const { display } = getComputedStyle(dom.list);
  const iconBoxSize = getComputedStyle(dom.list).getPropertyValue("--icon-box-size");
  if (display !== "grid") return `${display}|${iconBoxSize}`;
  // Everything that changes the number of columns or the height of a row. The width alone does not: it is handled by remeasure().
  const classes = dom.list.className.replace(/\sicons-list--(transitioning|inverted)/g, "");
  const columns = getComputedStyle(dom.list).gridTemplateColumns.split(" ").length;
  return `grid|${columns}|${classes}|${iconBoxSize}`;
};

const measureRows = (firstRow, lastRow, gap) => {
  for (let row = firstRow; row < lastRow; row++) {
    const height = dom.list.children[(row - firstRow) * cols]?.offsetHeight;
    if (!height) continue;
    const stride = height + gap;
    measuredSum += stride - (strides[row] ?? 0);
    if (strides[row] === undefined) measuredRows++;
    strides[row] = stride;
  }
  if (measuredRows) avgStride = measuredSum / measuredRows;
};

const renderWindow = (force = false) => {
  const total = queue.length;
  if (!total) return;
  const gap = rowGap();
  const viewport = window.innerHeight;
  const rows = Math.ceil(total / cols);
  const bandTop = window.scrollY - listTop() - viewport * OVERSCAN_VIEWPORTS;
  const bandBottom = bandTop + viewport * (1 + 2 * OVERSCAN_VIEWPORTS);

  let firstRow = 0;
  let offset = 0;
  while (firstRow < rows - 1 && offset + rowStride(firstRow) <= bandTop) offset += rowStride(firstRow++);
  let lastRow = firstRow;
  let bottom = offset;
  while (lastRow < rows && (bottom < bandBottom || lastRow === firstRow)) bottom += rowStride(lastRow++);
  const start = firstRow * cols;
  const end = Math.min(total, lastRow * cols);
  if (!force && start === rangeStart && end === rangeEnd) return;

  // A card that stays is the reference: rows that were estimated and are now measured must not move it.
  const keepFrom = Math.max(start, rangeStart);
  const keepTo = Math.min(end, rangeEnd);
  let anchor = null;
  if (keepFrom < keepTo) {
    const kept = [...dom.list.children].slice(keepFrom - rangeStart, keepTo - rangeStart);
    anchor = kept.find((card) => card.getBoundingClientRect().bottom > 0) ?? kept.at(-1);
  }
  const anchorTop = anchor?.getBoundingClientRect().top;

  if (!anchor) {
    dom.list.replaceChildren(...cardsFor(start, end));
  } else {
    for (let index = rangeStart; index < keepFrom; index++) dom.list.firstElementChild.remove();
    for (let index = keepTo; index < rangeEnd; index++) dom.list.lastElementChild.remove();
    if (start < keepFrom) dom.list.prepend(...cardsFor(start, keepFrom));
    if (end > keepTo) dom.list.append(...cardsFor(keepTo, end));
  }
  rangeStart = start;
  rangeEnd = end;
  measureRows(firstRow, lastRow, gap);
  // New measurements change estimates above the window too; update spacers before anchoring.
  offset = 0;
  let after = 0;
  for (let row = 0; row < firstRow; row++) offset += rowStride(row);
  for (let row = lastRow; row < rows; row++) after += rowStride(row);
  setSpacers(offset, after);

  if (anchor) {
    const shift = anchor.getBoundingClientRect().top - anchorTop;
    if (Math.abs(shift) > 0.5) window.scrollBy({ top: shift, behavior: "instant" });
  }
  if (tooltipCard && !tooltipCard.isConnected) hideTooltip();
  pruneCards();
  ensureTabStop();
  rememberLayoutAnchor();
};

/** Renders the window from scratch. The first cards are laid out to learn the column count and the row height. */
const resetVirtual = (anchor, scrollTop) => {
  strides = [];
  measuredSum = 0;
  measuredRows = 0;
  avgStride = FALLBACK_STRIDE;
  rangeStart = 0;
  rangeEnd = Math.min(queue.length, PROBE_SIZE);
  setSpacers(0, 0);
  dom.list.replaceChildren(...cardsFor(0, rangeEnd));

  const [firstCard] = dom.list.children;
  if (!firstCard) {
    cols = 1;
    return;
  }
  const rowTop = firstCard.offsetTop;
  cols = 0;
  for (const card of dom.list.children) {
    if (card.offsetTop !== rowTop) break;
    cols++;
  }
  if (firstCard.offsetHeight) avgStride = firstCard.offsetHeight + rowGap();

  // The page must be tall enough before the scroll position is restored, or the browser clamps it.
  const rows = Math.ceil(queue.length / cols);
  setSpacers(0, (rows - Math.ceil(rangeEnd / cols)) * avgStride);
  const top = anchor ? listTop() + Math.floor(anchor.index / cols) * avgStride - anchor.top : scrollTop;
  document.documentElement.scrollTo({ top, behavior: "instant" });
  renderWindow();
  restoreLayoutAnchor(anchor);
};

const trimTail = () => {
  const limit = Math.max(window.innerHeight * TAIL_VIEWPORTS, MIN_TAIL_PX);
  const lastCard = dom.list.lastElementChild;
  if (!lastCard || lastCard.getBoundingClientRect().top <= limit) return;

  const removed = [];
  for (let card = lastCard; card && card.getBoundingClientRect().top > limit; card = card.previousElementSibling) removed.push(card);
  // The first removed card starts a row, so the rows that stay are complete.
  if (removed.length === dom.list.childElementCount) return;
  if (removed.some((card) => card.contains(document.activeElement) || card === tooltipCard)) return;

  for (const card of removed) card.remove();
  cursor -= removed.length;
  observer.disconnect();
  observer.observe(dom.list.lastElementChild);
  pruneCards();
  ensureTabStop();
};

const viewportTop = () => Math.max(0, document.querySelector(".info-container")?.getBoundingClientRect().bottom ?? 0);
const viewportChanged = () => dom.list.clientWidth !== layoutWidth || window.innerHeight !== layoutHeight || viewportTop() !== layoutViewportTop;

const readLayoutAnchor = () => {
  const topEdge = viewportTop();
  const isVisible = (card) => {
    const { top, bottom } = card.getBoundingClientRect();
    return bottom > topEdge && top < window.innerHeight;
  };
  const selected = selectedCard?.parentNode === dom.list && isVisible(selectedCard) ? selectedCard : null;
  const card = selected ?? [...dom.list.children].find(isVisible);
  return card ? { index: Number(card.getAttribute("aria-posinset")) - 1, top: card.getBoundingClientRect().top, height: card.getBoundingClientRect().height, selected: !!selected } : null;
};

const rememberLayoutAnchor = () => {
  if (!viewportChanged()) lastLayoutAnchor = readLayoutAnchor();
};

export const captureLayoutAnchor = () => {
  // Resize events arrive after reflow, so use the last position from the previous viewport.
  if (viewportChanged() && lastLayoutAnchor) {
    const top = Math.max(viewportTop(), Math.min(lastLayoutAnchor.top, window.innerHeight - lastLayoutAnchor.height));
    return { ...lastLayoutAnchor, top };
  }
  return readLayoutAnchor();
};

const restoreLayoutAnchor = (anchor) => {
  if (!anchor) return;
  const index = virtual ? anchor.index - rangeStart : anchor.index;
  const card = dom.list.children[index];
  if (!card || Number(card.getAttribute("aria-posinset")) !== anchor.index + 1) return;
  const shift = card.getBoundingClientRect().top - anchor.top;
  if (Math.abs(shift) > 0.5) window.scrollBy({ top: shift, behavior: "instant" });
};

const resetStaggered = (anchor, scrollTop) => {
  dom.list.style.paddingTop = "";
  dom.list.style.paddingBottom = "";
  // Limit deep rebuilds unless needed to keep the selected card in view.
  const keep = anchor && (anchor.selected || anchor.index <= MAX_RESTORED_CARDS) ? anchor.index : 0;
  cursor = 0;
  dom.list.replaceChildren();
  appendChunk(keep + CHUNK_SIZE);
  document.documentElement.scrollTo({ top: anchor && !keep && anchor.index > 0 ? 0 : scrollTop, behavior: "instant" });
  if (anchor && (keep || anchor.index === 0)) restoreLayoutAnchor(anchor);
};

/** Call after anything that changes the layout of the list (view, icon size, names, width). */
export const syncLayout = (anchor) => {
  const key = layoutKeyOf();
  if (key === layoutKey && !viewportChanged()) return;
  if (anchor === undefined) anchor = captureLayoutAnchor();
  layoutWidth = dom.list.clientWidth;
  layoutHeight = window.innerHeight;
  layoutViewportTop = viewportTop();
  layoutKey = key;
  const scrollTop = window.scrollY;
  virtual = key.startsWith("grid");
  dom.list.style.overflowAnchor = virtual ? "none" : "";
  if (!queue.length) return;
  if (virtual) resetVirtual(anchor, scrollTop);
  else resetStaggered(anchor, scrollTop);
  rememberLayoutAnchor();
};

export const isVirtualList = () => virtual;

const focusIndex = (index) => {
  const target = Math.max(0, Math.min(queue.length - 1, index));
  if (target < rangeStart || target >= rangeEnd) {
    let offset = 0;
    for (let row = 0; row < Math.floor(target / cols); row++) offset += rowStride(row);
    document.documentElement.scrollTo({ top: listTop() + offset, behavior: "instant" });
    renderWindow();
  }
  dom.list.children[target - rangeStart]?.focus();
};

/** Moves the focus by index, since the neighbours of a card may not be in the DOM. Returns false for other keys. */
export const moveFocus = (card, key) => {
  const index = Number(card.getAttribute("aria-posinset")) - 1;
  const lastIndex = queue.length - 1;
  const targets = {
    ArrowRight: index + 1,
    ArrowLeft: index - 1,
    // A shorter last row is still reachable from the row above.
    ArrowDown: index + cols <= lastIndex ? index + cols : Math.floor(lastIndex / cols) > Math.floor(index / cols) ? lastIndex : index,
    ArrowUp: index - cols >= 0 ? index - cols : index,
    Home: 0,
    End: lastIndex
  };
  if (!(key in targets)) return false;
  focusIndex(targets[key]);
  return true;
};

let updateFrame = 0;
const scheduleUpdate = () => {
  if (updateFrame) return;
  updateFrame = requestAnimationFrame(() => {
    updateFrame = 0;
    if (!queue.length) return;
    syncLayout();
    if (virtual) renderWindow();
    else trimTail();
    rememberLayoutAnchor();
  });
};

window.addEventListener("scroll", scheduleUpdate, { passive: true });
window.addEventListener("resize", scheduleUpdate);
new ResizeObserver(() => {
  syncLayout();
  scheduleUpdate();
}).observe(dom.list);

/** Gives the cards on screen a unique view-transition-name so they move to their new place instead of just fading. */
const nameVisibleCards = () => {
  const viewport = window.innerHeight;
  let named = 0;
  for (const card of dom.list.children) {
    const { top, bottom } = card.getBoundingClientRect();
    if (bottom < 0) continue;
    if (top > viewport || named === MAX_ANIMATED_CARDS) break;
    card.style.viewTransitionName = `icon-${card.dataset.transitionId ??= ++transitionIds}`;
    named++;
  }
};

const clearCardNames = () => {
  for (const card of dom.list.children) card.style.viewTransitionName = "";
};

export const canAnimate = () => "startViewTransition" in document && !reducedMotion();

let transitionIds = 0;
let latestTransition = 0;
let rendered = false;

/** Runs a DOM update inside a view transition so the cards on screen glide to their new place. */
export const withTransition = (update) => {
  const id = ++latestTransition;
  clearCardNames();
  nameVisibleCards();
  // Suspends the per-card scroll animations, which are costly to keep in sync with every card while the layout changes.
  dom.list.classList.add("icons-list--transitioning");
  // A newer transition owns the names once it has started.
  document
    .startViewTransition(update)
    .finished.catch(() => {})
    .finally(() => {
      if (id !== latestTransition) return;
      clearCardNames();
      dom.list.classList.remove("icons-list--transitioning");
    });
};

/** Filters, sorts and renders the icons. `selectFirst` also selects the first match and scrolls to top. */
export const refresh = (selectFirst, preserveFocus = false) => {
  hideTooltip();
  const result = filterAndSort();
  const focused = preserveFocus && dom.list.contains(document.activeElement) ? document.activeElement : null;

  const apply = () => {
    const restoreFocus = focused && document.activeElement === focused;
    dom.totalIcons.textContent = result.length;

    if (selectFirst && result[0]) {
      // Instant, so the jump to the top does not fight the view transition.
      document.documentElement.scrollTo({ top: 0, behavior: "instant" });
      setViewState("selectedIcon", result[0]);
      showSelected();
    }

    const scrollTop = window.scrollY;
    queue = result;
    cursor = 0;
    selectedCard = null;
    tabStopCard = null;
    layoutKey = layoutKeyOf();
    layoutWidth = dom.list.clientWidth;
    layoutHeight = window.innerHeight;
    layoutViewportTop = viewportTop();
    lastLayoutAnchor = null;
    virtual = layoutKey.startsWith("grid");
    dom.list.style.overflowAnchor = virtual ? "none" : "";
    if (virtual) {
      resetVirtual(undefined, scrollTop);
    } else {
      dom.list.style.paddingTop = "";
      dom.list.style.paddingBottom = "";
      dom.list.replaceChildren();
      appendChunk();
    }
    if (restoreFocus) {
      if (dom.list.contains(focused)) setTabStop(focused.closest(".icon-item"));
      (dom.list.contains(focused) ? focused : dom.search).focus({ preventScroll: true });
    }
    showEmptyState(!result.length);
    rememberLayoutAnchor();
    if (transitioning) nameVisibleCards();
  };

  // The first render has nothing to animate from.
  const transitioning = rendered && canAnimate();
  rendered = true;

  if (transitioning) withTransition(apply);
  else apply();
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
