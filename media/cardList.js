// The list of cards of both views: windowed rendering, keeping the place when the layout changes, keyboard focus and
// view transitions.
import { reducedMotion } from "./motion.js";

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

export const canAnimate = () => "startViewTransition" in document && !reducedMotion();

// While a view transition runs, the page under the pointer is hit-tested as the root element, which has no
// data-vscode-context, so a right-click showed Cut / Copy / Paste instead of our menu. A right-button press
// therefore ends the running transition.
document.addEventListener("pointerdown", (event) => event.button === 2 && document.activeViewTransition?.skipTransition(), true);

const focusSibling = (element, sibling) => element?.[sibling]?.focus();

/** The card in the row above or below that is the closest to the middle of the card. The rows are read from the layout, so it works for the wrapped (staggered) view as well as the grids. */
const findVerticalNeighbor = (card, direction) => {
  const rect = card.getBoundingClientRect();
  const middle = rect.left + rect.width / 2;
  const sign = direction === "nextElementSibling" ? 1 : -1;
  let rowTop;
  let best = null;
  let bestDistance = Infinity;

  for (let item = card[direction]; item; item = item[direction]) {
    const itemRect = item.getBoundingClientRect();
    if ((itemRect.top - rect.top) * sign <= 1) continue;
    rowTop ??= itemRect.top;
    // The row has been passed once a card starts lower (or higher, going up) than its first card.
    if ((itemRect.top - rowTop) * sign > 1) break;
    const distance = Math.abs(itemRect.left + itemRect.width / 2 - middle);
    if (distance < bestDistance) {
      best = item;
      bestDistance = distance;
    }
  }
  return best;
};

/**
 * `createCard` builds the card of an item. `updateCard` brings a new or cached card up to date and returns true for the
 * selected one. The card that shows the `tooltip` is not removed.
 */
export const createCardList = ({ list, keyOf, createCard, updateCard, tooltip, onLayoutActivity }) => {
  const cards = new Map();
  const notifyLayoutActivity = () => onLayoutActivity?.(
    list.classList.contains("icons-list--resizing") || list.classList.contains("icons-list--transitioning")
  );
  let selectedCard = null;
  let tabStopCard = null;
  let comparedKey;

  const setCompared = (key) => {
    comparedKey = key;
    for (const [cardKey, card] of cards) card.classList.toggle("compared", cardKey === key);
  };

  const setCardTabStop = (card, active) => {
    card.tabIndex = active ? 0 : -1;
  };

  /** The list is a single tab stop (roving tabindex): arrow keys move inside it. */
  const setTabStop = (card) => {
    if (tabStopCard === card) return;
    if (tabStopCard) setCardTabStop(tabStopCard, false);
    tabStopCard = card;
    if (card) setCardTabStop(card, true);
  };

  const ensureTabStop = () => {
    const stop = [selectedCard, tabStopCard].find((card) => card?.parentNode === list) ?? list.firstElementChild;
    setTabStop(stop);
  };

  const getCard = (item) => {
    const key = keyOf(item);
    let card = cards.get(key);
    if (!card) {
      card = createCard(item);
      cards.set(key, card);
    }
    const selected = updateCard(card, item);
    card.classList.toggle("compared", key === comparedKey);
    // Cached cards may still carry the tab stop from an earlier render.
    setCardTabStop(card, false);
    card.classList.toggle("selected", selected);
    card.ariaSelected = selected;
    if (selected) selectedCard = card;
    return card;
  };

  const select = (card) => {
    if (selectedCard === card) return;
    selectedCard?.classList.remove("selected");
    selectedCard?.setAttribute("aria-selected", "false");
    card?.classList.add("selected");
    card?.setAttribute("aria-selected", "true");
    selectedCard = card;
    rememberLayoutAnchor();
  };

  let queue = [];
  let cursor = 0;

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
    list.append(fragment);
    ensureTabStop();
    if (cursor < queue.length) observer.observe(list.lastElementChild);
  };

  // ---------- Windowed rendering ----------
  // The compact, roomy and cheatsheet views hold only the rows near the viewport; spacers stand in for removed rows.
  // The staggered view cannot be windowed (its rows depend on the width of every card), so it only drops the
  // cards far below the viewport.

  let virtual = false;
  let layoutKey = "";
  let layoutWidth = 0;
  let layoutHeight = 0;
  let layoutViewportTop = 0;
  let lastLayoutAnchor = null;
  let anchorScrollY = 0;
  let resizeTimer;
  let cols = 1;
  let rangeStart = 0; // virtual: the cards [rangeStart, rangeEnd) are in the DOM
  let rangeEnd = 0;
  const strides = new Map(); // measured height + gap of every row that has been on screen
  let measuredSum = 0;
  let measuredRows = 0;
  let avgStride = FALLBACK_STRIDE;

  const rowStride = (row) => strides.get(row) ?? avgStride;
  const rowOffset = (row) => {
    let offset = row * avgStride;
    for (const [index, stride] of strides) if (index < row) offset += stride - avgStride;
    return offset;
  };
  const rowGap = () => parseFloat(getComputedStyle(list).rowGap) || 0;
  const listTop = () => list.getBoundingClientRect().top + window.scrollY;

  const setSpacers = (top, bottom) => {
    list.style.paddingTop = `${top}px`;
    list.style.paddingBottom = `${bottom}px`;
  };

  const layoutKeyOf = () => {
    const { display } = getComputedStyle(list);
    const iconBoxSize = getComputedStyle(list).getPropertyValue("--icon-box-size");
    if (display !== "grid") return `${display}|${iconBoxSize}`;
    // Everything that changes the number of columns or the height of a row. The width alone does not: it is handled by remeasure().
    const classes = list.className.replace(/\sicons-list--(transitioning|inverted|resizing)/g, "");
    const tracksPerCard = list.classList.contains("icons-list--cheatsheet") && !list.classList.contains("icons-list--icon-only") ? 2 : 1;
    const columns = getComputedStyle(list).gridTemplateColumns.split(" ").length / tracksPerCard;
    return `grid|${columns}|${classes}|${iconBoxSize}`;
  };

  const measureRows = (firstRow, lastRow, gap) => {
    for (let row = firstRow; row < lastRow; row++) {
      const height = list.children[(row - firstRow) * cols]?.offsetHeight;
      if (!height) continue;
      const stride = height + gap;
      measuredSum += stride - (strides.get(row) ?? 0);
      if (!strides.has(row)) measuredRows++;
      strides.set(row, stride);
    }
    if (measuredRows) avgStride = measuredSum / measuredRows;
  };

  const renderWindow = (force = false, resizing = false) => {
    const total = queue.length;
    if (!total) return;
    const gap = rowGap();
    const viewport = window.innerHeight;
    const rows = Math.ceil(total / cols);
    const bandTop = window.scrollY - listTop() - viewport * OVERSCAN_VIEWPORTS;
    const bandBottom = bandTop + viewport * (1 + 2 * OVERSCAN_VIEWPORTS);

    let firstRow = 0;
    let high = rows - 1;
    while (firstRow < high) {
      const middle = Math.ceil((firstRow + high) / 2);
      if (rowOffset(middle) <= bandTop) firstRow = middle;
      else high = middle - 1;
    }
    let offset = rowOffset(firstRow);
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
    if (!resizing && keepFrom < keepTo) {
      const kept = [...list.children].slice(keepFrom - rangeStart, keepTo - rangeStart);
      anchor = kept.find((card) => card.getBoundingClientRect().bottom > 0) ?? kept.at(-1);
    }
    const anchorTop = anchor?.getBoundingClientRect().top;

    if (resizing ? keepFrom >= keepTo : !anchor) {
      list.replaceChildren(...cardsFor(start, end));
    } else {
      for (let index = rangeStart; index < keepFrom; index++) list.firstElementChild.remove();
      for (let index = keepTo; index < rangeEnd; index++) list.lastElementChild.remove();
      if (start < keepFrom) list.prepend(...cardsFor(start, keepFrom));
      if (end > keepTo) list.append(...cardsFor(keepTo, end));
    }
    rangeStart = start;
    rangeEnd = end;
    measureRows(firstRow, lastRow, gap);
    // New measurements change estimates above the window too; update spacers before anchoring.
    offset = rowOffset(firstRow);
    setSpacers(offset, rowOffset(rows) - rowOffset(lastRow));

    if (anchor) {
      const shift = anchor.getBoundingClientRect().top - anchorTop;
      if (Math.abs(shift) > 0.5) window.scrollBy({ top: shift, behavior: "instant" });
    }
    if (tooltip.card && !tooltip.card.isConnected) tooltip.hide();
    pruneCards();
    ensureTabStop();
    if (!resizing) rememberLayoutAnchor();
  };

  /** Renders the window from scratch. The first cards are laid out to learn the column count and the row height. */
  const resetVirtual = (anchor, scrollTop) => {
    strides.clear();
    measuredSum = 0;
    measuredRows = 0;
    avgStride = FALLBACK_STRIDE;
    rangeStart = 0;
    rangeEnd = Math.min(queue.length, PROBE_SIZE);
    setSpacers(0, 0);
    list.replaceChildren(...cardsFor(0, rangeEnd));

    const [firstCard] = list.children;
    if (!firstCard) {
      cols = 1;
      return;
    }
    const rowTop = firstCard.offsetTop;
    cols = 0;
    for (const card of list.children) {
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
    const lastCard = list.lastElementChild;
    if (!lastCard || lastCard.getBoundingClientRect().top <= limit) return;

    const removed = [];
    for (let card = lastCard; card && card.getBoundingClientRect().top > limit; card = card.previousElementSibling) removed.push(card);
    // The first removed card starts a row, so the rows that stay are complete.
    if (removed.length === list.childElementCount) return;
    if (removed.some((card) => card.contains(document.activeElement) || card === tooltip.card)) return;

    for (const card of removed) card.remove();
    cursor -= removed.length;
    observer.disconnect();
    observer.observe(list.lastElementChild);
    pruneCards();
    ensureTabStop();
  };

  const viewportTop = () => Math.max(0, document.querySelector(".info-container")?.getBoundingClientRect().bottom ?? 0);
  const viewportChanged = () => list.clientWidth !== layoutWidth || window.innerHeight !== layoutHeight || viewportTop() !== layoutViewportTop;

  const readLayoutAnchor = () => {
    const topEdge = viewportTop();
    const isVisible = (card) => {
      const { top, bottom } = card.getBoundingClientRect();
      return bottom > topEdge && top < window.innerHeight;
    };
    const selected = selectedCard?.parentNode === list && isVisible(selectedCard) ? selectedCard : null;
    const card = selected ?? [...list.children].find(isVisible);
    return card ? { index: Number(card.getAttribute("aria-posinset")) - 1, top: card.getBoundingClientRect().top, height: card.getBoundingClientRect().height, selected: !!selected } : null;
  };

  const rememberLayoutAnchor = () => {
    if (!viewportChanged()) {
      lastLayoutAnchor = readLayoutAnchor();
      anchorScrollY = window.scrollY;
    }
  };

  const captureLayoutAnchor = () => {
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
    const card = list.children[index];
    if (!card || Number(card.getAttribute("aria-posinset")) !== anchor.index + 1) return;
    const shift = card.getBoundingClientRect().top - anchor.top;
    if (Math.abs(shift) > 0.5) window.scrollBy({ top: shift, behavior: "instant" });
  };

  const resetStaggered = (anchor, scrollTop) => {
    list.style.paddingTop = "";
    list.style.paddingBottom = "";
    // Limit deep rebuilds unless needed to keep the selected card in view.
    const keep = anchor && (anchor.selected || anchor.index <= MAX_RESTORED_CARDS) ? anchor.index : 0;
    cursor = 0;
    list.replaceChildren();
    appendChunk(keep + CHUNK_SIZE);
    document.documentElement.scrollTo({ top: anchor && !keep && anchor.index > 0 ? 0 : scrollTop, behavior: "instant" });
    if (anchor && (keep || anchor.index === 0)) restoreLayoutAnchor(anchor);
  };

  /** Call after anything that changes the layout of the list (view, icon size, names, width). */
  const syncLayout = (anchor) => {
    const key = layoutKeyOf();
    if (key === layoutKey && !viewportChanged()) return;
    // A taller or shorter info panel does not change the layout of the cards, and rebuilding them loses a click in progress.
    if (key === layoutKey && list.clientWidth === layoutWidth && window.innerHeight === layoutHeight) {
      layoutViewportTop = viewportTop();
      restoreLayoutAnchor(anchor);
      return;
    }
    if (anchor === undefined) anchor = captureLayoutAnchor();
    layoutWidth = list.clientWidth;
    layoutHeight = window.innerHeight;
    layoutViewportTop = viewportTop();
    layoutKey = key;
    const scrollTop = window.scrollY;
    virtual = key.startsWith("grid");
    list.style.overflowAnchor = virtual ? "none" : "";
    if (!queue.length) return;
    if (virtual) resetVirtual(anchor, scrollTop);
    else resetStaggered(anchor, scrollTop);
    rememberLayoutAnchor();
  };

  const resizeIcons = (size) => {
    activeTransition?.skipTransition();
    const anchor = lastLayoutAnchor && anchorScrollY === window.scrollY && !viewportChanged() ? lastLayoutAnchor : captureLayoutAnchor();
    clearTimeout(resizeTimer);
    list.classList.add("icons-list--resizing");
    notifyLayoutActivity();
    resizeTimer = setTimeout(() => {
      list.classList.remove("icons-list--resizing");
      notifyLayoutActivity();
    }, 150);
    list.style.setProperty("--icon-size", `${size}px`);
    const key = layoutKeyOf();
    layoutKey = key;
    layoutWidth = list.clientWidth;
    layoutHeight = window.innerHeight;
    layoutViewportTop = viewportTop();
    if (virtual && list.firstElementChild) {
      cols = Number(key.split("|")[1]);
      const start = Math.floor(rangeStart / cols) * cols;
      if (start < rangeStart) list.prepend(...cardsFor(start, rangeStart));
      rangeStart = start;
      strides.clear();
      measuredSum = 0;
      measuredRows = 0;
      avgStride = list.firstElementChild.offsetHeight + rowGap();
      // Keep the current window in place while its row heights are measured again.
      const top = anchor ? listTop() + Math.floor(anchor.index / cols) * avgStride - anchor.top : window.scrollY;
      const rows = Math.ceil(queue.length / cols);
      setSpacers(Math.floor(rangeStart / cols) * avgStride, (rows - Math.ceil(rangeEnd / cols)) * avgStride);
      document.documentElement.scrollTo({ top, behavior: "instant" });
      renderWindow(true, true);
      restoreLayoutAnchor(anchor);
    } else {
      restoreLayoutAnchor(anchor);
      scheduleUpdate();
    }
    rememberLayoutAnchor();
  };

  const focusIndex = (index) => {
    const target = Math.max(0, Math.min(queue.length - 1, index));
    if (target < rangeStart || target >= rangeEnd) {
      document.documentElement.scrollTo({ top: listTop() + rowOffset(Math.floor(target / cols)), behavior: "instant" });
      renderWindow();
    }
    list.children[target - rangeStart]?.focus();
  };

  /** Moves the focus by index, since the neighbours of a card may not be in the DOM. Returns false for other keys. */
  const moveFocus = (card, key) => {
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

  /** Handles the arrow, Home and End keys pressed on a card. */
  const navigate = (event, card) => {
    // Most cards are not in the DOM in the grid and list views, so the focus moves by index there.
    if (virtual && moveFocus(card, event.key)) return event.preventDefault();
    if (event.key === "ArrowRight") return focusSibling(card, "nextElementSibling");
    if (event.key === "ArrowLeft") return focusSibling(card, "previousElementSibling");
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      return list[event.key === "Home" ? "firstElementChild" : "lastElementChild"]?.focus();
    }

    const direction = { ArrowUp: "previousElementSibling", ArrowDown: "nextElementSibling" }[event.key];
    if (!direction) return;
    event.preventDefault();

    (findVerticalNeighbor(card, direction) ?? card).focus();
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

  window.addEventListener("scroll", () => {
    if (window.scrollY !== anchorScrollY) scheduleUpdate();
  }, { passive: true });
  window.addEventListener("resize", scheduleUpdate);
  new ResizeObserver(scheduleUpdate).observe(list);

  // ---------- View transitions ----------

  let transitionIds = 0;
  let latestTransition = 0;
  let activeTransition = null;
  let pendingTransitionUpdate = null;
  let layoutAnimations = [];
  let latestRender = 0;
  let rendered = false;

  const cancelLayoutAnimations = () => {
    for (const animation of layoutAnimations) animation.cancel();
    layoutAnimations = [];
  };

  /** Moves retained cards directly, without capturing the entire webview during a layout switch. */
  const animateLayout = (update, animate = true) => {
    pendingTransitionUpdate?.();
    const positions = new Map();
    if (animate) {
      for (const card of list.children) {
        const rect = card.getBoundingClientRect();
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
        positions.set(card, rect);
        if (positions.size === MAX_ANIMATED_CARDS) break;
      }
    }

    cancelLayoutAnimations();
    latestTransition++;
    activeTransition?.skipTransition();
    activeTransition = null;
    clearCardNames();
    list.classList.remove("icons-list--transitioning");
    notifyLayoutActivity();
    update();

    for (const card of list.children) {
      const old = positions.get(card);
      if (!old) continue;
      const rect = card.getBoundingClientRect();
      const x = old.left - rect.left;
      const y = old.top - rect.top;
      if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
      layoutAnimations.push(card.animate(
        [{ translate: `${x}px ${y}px` }, { translate: "0px 0px" }],
        { duration: 220, easing: "ease-out" }
      ));
    }
  };

  /** Gives the cards on screen a unique view-transition-name so they move to their new place instead of just fading. */
  const nameVisibleCards = () => {
    const viewport = window.innerHeight;
    let named = 0;
    for (const card of list.children) {
      const { top, bottom } = card.getBoundingClientRect();
      if (bottom < 0) continue;
      if (top > viewport || named === MAX_ANIMATED_CARDS) break;
      card.style.viewTransitionName = `icon-${card.dataset.transitionId ??= ++transitionIds}`;
      named++;
    }
  };

  const clearCardNames = () => {
    for (const card of list.children) card.style.viewTransitionName = "";
  };

  /** Runs a DOM update inside a view transition so the cards on screen glide to their new place. */
  const withTransition = (update) => {
    cancelLayoutAnimations();
    const id = ++latestTransition;
    activeTransition?.skipTransition();
    clearCardNames();
    nameVisibleCards();
    // Suspends the per-card scroll animations, which are costly to keep in sync with every card while the layout changes.
    list.classList.add("icons-list--transitioning");
    notifyLayoutActivity();
    // A newer transition owns the names once it has started.
    let updated = false;
    const apply = () => {
      if (updated) return;
      if (id !== latestTransition) return;
      updated = true;
      pendingTransitionUpdate = null;
      update();
      clearCardNames();
      nameVisibleCards();
    };
    pendingTransitionUpdate = apply;
    const transition = document.startViewTransition(apply);
    activeTransition = transition;
    transition.ready.catch((error) => {
      if (error.name !== "AbortError") console.error("Card transition could not start", error);
    });
    transition.finished.catch((error) => {
      if (error.name !== "AbortError") console.error("Card transition failed", error);
    })
      .finally(() => {
        if (id !== latestTransition) return;
        activeTransition = null;
        pendingTransitionUpdate = null;
        clearCardNames();
        list.classList.remove("icons-list--transitioning");
        notifyLayoutActivity();
      });
    return transition;
  };

  /**
   * Shows the cards of the items. `before` and `after` run with the update of the page, so they are part of its
   * transition. With `preserveFocus` a focused card keeps the focus, or passes it to `fallbackFocus` when it is gone.
   */
  const render = (items, { before, after, preserveFocus = false, fallbackFocus, animate = true } = {}) => {
    const renderId = ++latestRender;
    tooltip.hide();
    const focused = preserveFocus && list.contains(document.activeElement) ? document.activeElement : null;
    // The first render has nothing to animate from.
    const transitioning = animate && rendered && canAnimate();
    rendered = true;

    const apply = () => {
      if (renderId !== latestRender) return;
      const restoreFocus = focused && document.activeElement === focused;
      before?.();

      const scrollTop = window.scrollY;
      queue = items;
      cursor = 0;
      selectedCard = null;
      tabStopCard = null;
      layoutKey = layoutKeyOf();
      layoutWidth = list.clientWidth;
      layoutHeight = window.innerHeight;
      layoutViewportTop = viewportTop();
      lastLayoutAnchor = null;
      virtual = layoutKey.startsWith("grid");
      list.style.overflowAnchor = virtual ? "none" : "";
      if (virtual) {
        resetVirtual(undefined, scrollTop);
      } else {
        list.style.paddingTop = "";
        list.style.paddingBottom = "";
        list.replaceChildren();
        appendChunk();
      }
      if (restoreFocus) {
        if (list.contains(focused)) setTabStop(focused.closest(".icon-item"));
        (list.contains(focused) ? focused : fallbackFocus)?.focus({ preventScroll: true });
      }
      after?.();
      rememberLayoutAnchor();
      if (transitioning) nameVisibleCards();
    };

    if (transitioning) withTransition(apply);
    else {
      cancelLayoutAnimations();
      latestTransition++;
      pendingTransitionUpdate = null;
      activeTransition?.skipTransition();
      activeTransition = null;
      clearCardNames();
      list.classList.remove("icons-list--transitioning");
      notifyLayoutActivity();
      apply();
    }
  };

  /** Reveals an item without changing selection, including cards outside the rendered window. */
  const reveal = (key) => {
    pendingTransitionUpdate?.();
    activeTransition?.skipTransition();
    cancelLayoutAnimations();
    syncLayout();
    const index = queue.findIndex((item) => keyOf(item) === key);
    if (index < 0) return false;
    tooltip.hide();
    if (virtual) {
      document.documentElement.scrollTo({
        top: listTop() + rowOffset(Math.floor(index / cols)) - viewportTop(),
        behavior: "instant",
      });
      renderWindow(true);
    } else if (index >= cursor) {
      appendChunk(index - cursor + CHUNK_SIZE);
    }
    const card = list.children[virtual ? index - rangeStart : index];
    const rect = card.getBoundingClientRect();
    const top = viewportTop();
    window.scrollBy({
      top: rect.top - top - Math.max(0, (window.innerHeight - top - rect.height) / 2),
      behavior: "instant",
    });
    if (virtual) renderWindow();
    rememberLayoutAnchor();
    return true;
  };

  return {
    list,
    render,
    reveal,
    setCompared,
    syncLayout,
    resizeIcons,
    captureLayoutAnchor,
    select,
    setTabStop,
    navigate,
    animateLayout,
    withTransition,
    isVirtual: () => virtual,
    /** Forgets the cards that were built, so they are created again. */
    clearCache: () => cards.clear()
  };
};
