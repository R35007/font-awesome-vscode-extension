import { viewState, setViewState, post, iconKey } from "./state.js";
import { startLoader, stopLoader } from "./loader.js";
import { beginCatalogUpdate, addCatalogChunk, endCatalogUpdate } from "./catalog.js";
import { reducedMotion } from "./motion.js";
import { filterAndSort } from "./filter.js";
import { dom, refresh, renderCategoryOptions, showSelected, updateSliderFill, toggleFavorite, syncFavoriteIcons, showTooltip, hideTooltip, isTooltipFor, setBadgesExpanded, isBadgeHidden, selectCard, setTabStop, findIcon, withTransition, canAnimate, updateIconTitles, captureLayoutAnchor, syncLayout, isVirtualList, moveFocus } from "./render.js";
import { applyAnimation, setAnimations } from "./animations.js";

const VIEWS = ["staggered", "list", "grid"];
const VIEW_NAMES = { staggered: "staggered", list: "list", grid: "compact" };
const SIZE_STEP = 4;
let contextIcon = null;

const debounce = (fn, ms = 200) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms, ...args);
  };
};

const activate = (selectedIcon = viewState.selectedIcon) =>
  post(viewState.snippetMode === "insert" ? "INSERT" : "COPY", { selectedIcon, copyType: viewState.copySnippetAs });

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

const SELECTED_POST_DELAY_MS = 250;
let selectedTimer;

/** Arrow keys select every card they pass, so the extension is told about the icon once the focus has settled. */
const saveSelectedIcon = (icon) => {
  viewState.selectedIcon = icon;
  clearTimeout(selectedTimer);
  selectedTimer = setTimeout(() => post("SET_VIEW_STATE", { key: "selectedIcon", value: viewState.selectedIcon }), SELECTED_POST_DELAY_MS);
};

const selectIcon = (card) => {
  const { iconName, iconFamily } = card.dataset;
  if (iconKey(viewState.selectedIcon) === iconKey({ name: iconName, family: iconFamily })) return;
  const icon = findIcon(iconName, iconFamily);
  if (!icon) return;
  saveSelectedIcon(icon);
  selectCard(card);
  showSelected(true);
};

const setMode = (mode) => {
  setViewState("snippetMode", mode);
  for (const button of dom.mode.children) button.setAttribute("aria-pressed", button.dataset.mode === mode);
};

const setCategory = (category) => {
  setViewState("iconCategory", category);
  renderCategoryOptions();
  refresh(false);
};

const bindFilters = () => {
  dom.family.addEventListener("change", () => {
    setViewState("iconFamily", dom.family.value);
    renderCategoryOptions();
    refresh(true);
  });

  dom.category.addEventListener("change", () => {
    const { family } = dom.category.selectedOptions[0]?.dataset ?? {};
    setViewState("iconCategory", dom.category.value);
    // Picking a category under a family heading also narrows the family filter.
    if (family && viewState.iconFamily === "all") {
      setViewState("iconFamily", family);
      dom.family.value = family;
      renderCategoryOptions();
    }
    refresh(true);
  });

  dom.search.addEventListener("input", debounce(() => {
    setViewState("searchText", dom.search.value.toLowerCase().trim());
    refresh(true);
  }));

  dom.search.addEventListener("blur", () => {
    dom.search.value = dom.search.value.trim();
    setViewState("searchText", dom.search.value.toLowerCase());
  });

  dom.wholeWordBtn.addEventListener("click", () => {
    const searchText = dom.search.value.trim();
    dom.search.value = searchText;
    setViewState("searchText", searchText.toLowerCase());
    setViewState("matchWholeWord", !viewState.matchWholeWord);
    dom.wholeWordBtn.setAttribute("aria-pressed", viewState.matchWholeWord);
    if (searchText) refresh(false);
  });
};

const bindToolbar = () => {
  dom.optionsToggle.addEventListener("click", () => {
    const expanded = dom.optionsToggle.getAttribute("aria-expanded") === "true";
    dom.options.hidden = expanded;
    dom.optionsToggle.setAttribute("aria-expanded", String(!expanded));
    const label = expanded ? "Expand options" : "Collapse options";
    dom.optionsToggle.setAttribute("aria-label", label);
    dom.optionsToggle.title = label;
  });

  const narrowView = window.matchMedia("(max-width: 240px)");
  const searchContainer = dom.search.closest(".search-container");
  const search = dom.search.closest(".search");
  const searchActions = [
    dom.optionsToggle,
    ...[...searchContainer.querySelectorAll(":scope > button")].filter((button) => button !== dom.optionsToggle),
  ];
  const updateResponsiveControls = () => {
    dom.mode.classList.remove("is-wrapped");
    const mode = dom.mode.getBoundingClientRect();
    const snippet = dom.snippetType.parentElement.getBoundingClientRect();
    dom.mode.classList.toggle("is-wrapped", !narrowView.matches && !dom.options.hidden && snippet.top >= mode.bottom - 1);

    searchActions.forEach((button) => button.classList.remove("search-action--overflow"));
    let remainingWidth = searchContainer.clientWidth - parseFloat(getComputedStyle(search).flexBasis);
    for (const button of searchActions) {
      if (getComputedStyle(button).display === "none") continue;
      const width = button.getBoundingClientRect().width;
      if (width <= remainingWidth) {
        remainingWidth -= width;
      } else {
        if (document.activeElement === button) dom.search.focus();
        button.classList.add("search-action--overflow");
      }
    }
  };
  new ResizeObserver(updateResponsiveControls).observe(searchContainer.closest(".info-container"));
  const visibilityObserver = new MutationObserver(updateResponsiveControls);
  for (const button of searchActions) visibilityObserver.observe(button, { attributes: true, attributeFilter: ["hidden"] });

  dom.slider.addEventListener("input", () => {
    const anchor = captureLayoutAnchor();
    const size = Number(dom.slider.value);
    dom.iconSize.textContent = `${size}px`;
    dom.list.style.setProperty("--icon-size", `${size}px`);
    syncLayout(anchor);
    updateSliderFill();
    updateSizeTooltips();
    setViewState("iconSize", size);
  });

  // The A- / A+ buttons replace the slider in the mobile view.
  const updateSizeTooltips = () => {
    const size = Number(dom.slider.value);
    dom.sizeDecrease.title = `Decrease icon size (current: ${size}px)`;
    dom.sizeDecrease.setAttribute("aria-label", dom.sizeDecrease.title);
    dom.sizeIncrease.title = `Increase icon size (current: ${size}px)`;
    dom.sizeIncrease.setAttribute("aria-label", dom.sizeIncrease.title);
  };
  const stepSize = (direction) => {
    dom.slider[direction === 1 ? "stepUp" : "stepDown"](SIZE_STEP);
    dom.slider.dispatchEvent(new Event("input"));
  };
  updateSizeTooltips();
  dom.sizeDecrease.addEventListener("pointerenter", updateSizeTooltips);
  dom.sizeIncrease.addEventListener("pointerenter", updateSizeTooltips);
  dom.sizeDecrease.addEventListener("focus", updateSizeTooltips);
  dom.sizeIncrease.addEventListener("focus", updateSizeTooltips);
  dom.sizeDecrease.addEventListener("click", () => stepSize(-1));
  dom.sizeIncrease.addEventListener("click", () => stepSize(1));

  // The button shows the view it switches to, and its label says so.
  const nextView = (view) => VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
  const labelViewBtn = () => {
    const label = `Switch to ${VIEW_NAMES[nextView(dom.viewBtn.dataset.currentView)]} view`;
    dom.viewBtn.title = label;
    dom.viewBtn.setAttribute("aria-label", label);
  };
  labelViewBtn();

  dom.viewBtn.addEventListener("click", () => {
    const view = nextView(dom.viewBtn.dataset.currentView);
    setViewState("viewType", view);
    const applyView = () => {
      const anchor = captureLayoutAnchor();
      dom.viewBtn.dataset.currentView = view;
      labelViewBtn();
      dom.list.classList.remove(...VIEWS.map((name) => `icons-list--${name}`));
      dom.list.classList.add(`icons-list--${view}`);
      syncLayout(anchor);
    };
    if (canAnimate()) withTransition(applyView);
    else applyView();
  });

  dom.invertBtn.addEventListener("click", () => {
    const inverted = !viewState.isInverted;
    setViewState("isInverted", inverted);
    dom.invertBtn.setAttribute("aria-pressed", inverted);
    dom.image.classList.toggle("selected-icon-image--inverted", inverted);
    dom.list.classList.toggle("icons-list--inverted", inverted);
  });

  dom.animation.addEventListener("change", () => {
    const anchor = captureLayoutAnchor();
    setViewState("iconAnimation", dom.animation.value);
    applyAnimation();
    syncLayout(anchor);
  });
  // The options of the dropdown are copies next to the hidden select, so their copy buttons are handled around both.
  const animationPicker = dom.animation.parentElement;
  animationPicker.addEventListener("pointerdown", (event) => {
    if (event.target.closest?.("[data-copy-animation]")) event.preventDefault();
  });
  animationPicker.addEventListener("click", (event) => {
    const copy = event.target.closest?.("[data-copy-animation]");
    if (!copy) return;
    event.preventDefault();
    event.stopPropagation();
    post("COPY_ANIMATION", { id: copy.dataset.copyAnimation });
  }, true);
  window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => syncLayout());
};

const bindSelectedIcon = () => {
  dom.image.addEventListener("click", () => post("SAVE", { selectedIcon: viewState.selectedIcon }));
  dom.image.addEventListener("contextmenu", () => {
    contextIcon = viewState.selectedIcon;
  });

  dom.mode.addEventListener("click", ({ target }) => {
    const button = target.closest("button");
    if (button) setMode(button.dataset.mode);
  });
  dom.snippetType.addEventListener("change", () => setViewState("copySnippetAs", dom.snippetType.value));

  dom.badges.addEventListener("click", ({ target }) => {
    if (target.closest("#category-badges-toggle")) {
      return setBadgesExpanded(!dom.badges.classList.contains("expanded"));
    }
    const badge = target.closest(".badge");
    if (badge) setCategory(badge.textContent);
  });
  // Keyboard focus on a clipped badge expands the list so the focused badge stays visible.
  dom.badges.addEventListener("focusin", ({ target }) => {
    const badge = target.closest(".badge");
    if (badge && isBadgeHidden(badge)) setBadgesExpanded(true);
  });
  dom.badges.addEventListener("keydown", (event) => {
    const badge = event.target.closest(".badge");
    if (event.key === "ArrowRight") focusSibling(badge, "nextElementSibling");
    if (event.key === "ArrowLeft") focusSibling(badge, "previousElementSibling");
  });
};

const bindIconsList = () => {
  const cardOf = ({ target }) => target.closest?.(".icon-item");

  let tooltipTimer;
  let hideTimer;
  let hoveredCard = null;
  const hideTip = () => {
    clearTimeout(tooltipTimer);
    clearTimeout(hideTimer);
    hideTooltip();
  };
  // Leaves a grace period so the pointer can travel from the card onto the tooltip.
  const hideTipSoon = () => {
    clearTimeout(tooltipTimer);
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideTooltip, 300);
  };
  const scheduleTip = (card, delay) => {
    hideTip();
    if (!viewState.showIconHover) return;
    tooltipTimer = setTimeout(showTooltip, delay, card);
  };

  window.addEventListener("message", ({ data }) => {
    const { type, value } = data ?? {};
    if (type === "ToggleAnimations") {
      const anchor = captureLayoutAnchor();
      document.documentElement.classList.toggle("reduce-motion", value === false);
      syncLayout(anchor);
      return;
    }
    if (type !== "ToggleIconHover") return;
    viewState.showIconHover = value;
    updateIconTitles();
    hoveredCard = null;
    if (!value) hideTip();
  });

  dom.tooltip.addEventListener("mouseenter", () => clearTimeout(hideTimer));
  dom.tooltip.addEventListener("mouseleave", () => {
    if (!dom.tooltip.contains(document.activeElement)) hideTipSoon();
  });
  dom.tooltip.addEventListener("focusout", (event) => {
    if (!dom.tooltip.contains(event.relatedTarget) && !dom.list.contains(event.relatedTarget) && !dom.tooltip.matches(":hover")) hideTipSoon();
  });

  dom.list.addEventListener("click", (event) => {
    const card = cardOf(event);
    if (!card) return;

    // The favorite star must never trigger the copy / insert action.
    if (event.target.closest(".fav-btn")) return toggleFavorite(card);

    hideTip();
    selectIcon(card);
    activate();
  });
  dom.list.addEventListener("contextmenu", (event) => {
    const card = cardOf(event);
    if (!card) return;
    contextIcon = findIcon(card.dataset.iconName, card.dataset.iconFamily);
    hideTip();
  });
  dom.list.addEventListener("focusin", (event) => {
    const card = cardOf(event);
    if (!card) return;
    setTabStop(card);
    selectIcon(card);
    if (card.matches(":focus-visible")) scheduleTip(card, 100);
  });
  dom.list.addEventListener("focusout", (event) => {
    if (!dom.tooltip.contains(event.relatedTarget)) hideTip();
  });
  dom.list.addEventListener("mouseover", (event) => {
    const card = cardOf(event) ?? null;
    if (card === hoveredCard) return;
    hoveredCard = card;
    if (!card) return hideTipSoon();
    if (isTooltipFor(card)) return clearTimeout(hideTimer);
    scheduleTip(card, 500);
  });
  dom.list.addEventListener("mouseleave", () => {
    hoveredCard = null;
    hideTipSoon();
  });
  window.addEventListener("scroll", () => {
    hoveredCard = null;
    hideTip();
  }, { passive: true });
  document.addEventListener("keydown", (event) => event.key === "Escape" && hideTip());

  dom.list.addEventListener("keydown", (event) => {
    const card = cardOf(event);
    if (!card) return;

    if (event.key === "Enter" || event.key === " ") {
      // Space would scroll the page otherwise.
      event.preventDefault();
      return activate();
    }
    if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey && !event.altKey) return toggleFavorite(card);
    // Most cards are not in the DOM in the grid and list views, so the focus moves by index there.
    if (isVirtualList() && moveFocus(card, event.key)) return event.preventDefault();
    if (event.key === "ArrowRight") return focusSibling(card, "nextElementSibling");
    if (event.key === "ArrowLeft") return focusSibling(card, "previousElementSibling");
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      return dom.list[event.key === "Home" ? "firstElementChild" : "lastElementChild"]?.focus();
    }

    const direction = { ArrowUp: "previousElementSibling", ArrowDown: "nextElementSibling" }[event.key];
    if (!direction) return;
    event.preventDefault();

    (findVerticalNeighbor(card, direction) ?? card).focus();
  });
};

const bindExtensionMessages = () => {
  window.addEventListener("message", ({ data }) => {
    const { type, value } = data ?? {};
    switch (type) {
      case "ToggleIconName": {
        const anchor = captureLayoutAnchor();
        viewState.showIconName = value;
        dom.viewBtn.hidden = !value;
        dom.list.classList.toggle("icons-list--icon-only", !value);
        syncLayout(anchor);
        break;
      }
      case "ToggleCategoryBadge":
        viewState.showCategoryBadge = value;
        dom.badges.hidden = !value;
        break;
      case "ToggleSortByFeature":
        viewState.sortByFeature = value;
        refresh(false);
        break;
      case "ClearFilters":
        setViewState("iconFamily", "all");
        setViewState("iconCategory", "all");
        setViewState("searchText", "");
        dom.search.value = "";
        dom.family.value = "all";
        renderCategoryOptions();
        refresh(true);
        break;
      case "ToggleFavorites":
        // The extension has already saved the choice; the page filters the icons it already holds.
        viewState.showOnlyFavoriteIcons = value;
        if (value) viewState.showOnlyRecentIcons = false;
        refresh(true);
        break;
      case "ToggleRecentIcons":
        viewState.showOnlyRecentIcons = value;
        if (value) viewState.showOnlyFavoriteIcons = false;
        refresh(true);
        break;
      case "UpdateRecentIcons":
        viewState.recentIcons = value;
        if (viewState.showOnlyRecentIcons) refresh(false, true);
        break;
      case "UpdateFavoriteIcons":
        syncFavoriteIcons(value);
        if (viewState.showOnlyFavoriteIcons) refresh(false, true);
        break;
      case "SyncCollections": {
        const favoritesChanged = JSON.stringify(viewState.favoriteIcons) !== JSON.stringify(value.favoriteIcons);
        const changed = viewState.showOnlyFavoriteIcons !== value.showOnlyFavoriteIcons ||
          viewState.showOnlyRecentIcons !== value.showOnlyRecentIcons ||
          (favoritesChanged && value.showOnlyFavoriteIcons) ||
          JSON.stringify(viewState.recentIcons) !== JSON.stringify(value.recentIcons);
        if (favoritesChanged) syncFavoriteIcons(value.favoriteIcons);
        Object.assign(viewState, value);
        if (changed) refresh(false, true);
        break;
      }
      case "GetFilteredIcons":
        // `value` is the request id, so the extension can match the answer to its request.
        post("FILTERED_ICONS", { requestId: value, icons: filterAndSort().map(({ name, family }) => ({ name, family })) });
        break;
      case "CopyIconSnippet":
        post("COPY", { selectedIcon: contextIcon, copyType: value });
        break;
      case "EditIcon":
        post("EDIT", { selectedIcon: contextIcon && { name: contextIcon.name, family: contextIcon.family } });
        break;
      case "IconsBegin":
        beginCatalogUpdate(value);
        break;
      case "IconsChunk":
        addCatalogChunk(value);
        break;
      case "IconsEnd":
        endCatalogUpdate(value);
        break;
      case "UpdateAnimations": {
        const anchor = captureLayoutAnchor();
        setAnimations(value);
        syncLayout(anchor);
        break;
      }
      case "ShowLoader":
        startLoader();
        break;
      case "HideLoader":
        stopLoader();
        break;
    }
  });
};

const bindScrollToTop = () => {
  const hoverUnavailable = matchMedia("(hover: none)");
  let pointerAtBottom = false;
  let usingKeyboard = false;

  const update = () => {
    const scrolled = window.scrollY > 0;
    const visible = scrolled && (pointerAtBottom || usingKeyboard || hoverUnavailable.matches || document.activeElement === dom.scrollToTop);
    if (!scrolled && document.activeElement === dom.scrollToTop) dom.search.focus({ preventScroll: true });
    dom.scrollToTop.hidden = !visible;
  };

  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    const atBottom = event.clientY >= window.innerHeight - 80;
    if (atBottom === pointerAtBottom && !usingKeyboard) return;
    pointerAtBottom = atBottom;
    usingKeyboard = false;
    update();
  }, { passive: true });
  document.addEventListener("pointerleave", () => {
    pointerAtBottom = false;
    update();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || usingKeyboard) return;
    usingKeyboard = true;
    update();
  });
  dom.scrollToTop.addEventListener("blur", update);
  dom.scrollToTop.addEventListener("click", () => {
    dom.search.focus({ preventScroll: true });
    // A smooth scroll is cancelled by the window being re-rendered while it runs.
    window.scrollTo({ top: 0, behavior: reducedMotion() || isVirtualList() ? "instant" : "smooth" });
  });
  hoverUnavailable.addEventListener("change", update);
  update();
};

export const bindEvents = () => {
  bindFilters();
  bindToolbar();
  bindSelectedIcon();
  bindIconsList();
  bindExtensionMessages();
  dom.addFolderBtn.addEventListener("click", () => post("STATUS_ACTION", { key: "browseCustomIconsFolder" }));
  bindScrollToTop();
  post("WEBVIEW_READY");
};
