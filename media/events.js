import { viewState, setViewState, post, iconKey } from "./state.js";
import { startLoader, stopLoader } from "./loader.js";
import { beginCatalogUpdate, addCatalogChunk, endCatalogUpdate } from "./catalog.js";
import { filterAndSort, shuffleEntries } from "./filter.js";
import { dom, refresh, renderCategoryOptions, showSelected, toggleFavorite, syncFavoriteIcons, showTooltip, showIconTooltip, bindBadgePick, selectCard, setTabStop, findIcon, setIconContext, updateIconTitles, captureLayoutAnchor, syncLayout, cardList, tooltip } from "./render.js";
import { applyAnimation, selectedAnimation, setAnimations, setAnimationFavorites } from "./animations.js";
import { bindTooltip, bindPreviewTooltips } from "./tooltip.js";
import { debounce, bindViewSelect, showDisplayControls, bindCollapse, bindSearchRow, bindScrollToTop, bindIconSize, enterIconSize, showMode, bindMode, snippetWrapUpdate } from "./toolbar.js";
import { createComparison } from "./comparison.js";

let contextIcon = null;
let pointerPress = false;
const comparison = createComparison(post, () => viewState.iconSize, () => ({
  size: viewState.iconSize,
  inverted: viewState.isInverted,
  animationId: selectedAnimation()?.id ?? "none",
  previewCss: selectedAnimation()?.comparisonCss,
  previewSpace: selectedAnimation()?.previewSpace,
  animationLabel: selectedAnimation()?.label,
  snippetAnimation: selectedAnimation()?.id !== "none" && selectedAnimation()
    ? { className: selectedAnimation().className, faClass: selectedAnimation().faClass } : undefined,
}), (snapshot) => cardList.setCompared(snapshot?.icon ? iconKey(snapshot.icon) : undefined));
document.documentElement.classList.toggle("icon-pause-on-hover", !!viewState.pauseOnHover);
let syncPreviewTitles = () => {};
let setView;
let displayControls = viewState.displayControls;
const syncDisplayControls = () => showDisplayControls(dom.viewSelect, dom.invertBtn, dom.wholeWordBtn, dom.animation.parentElement, viewState.showIconName, displayControls, dom);
const showInverted = () => {
  dom.invertBtn.setAttribute("aria-pressed", viewState.isInverted);
  dom.image.classList.toggle("selected-icon-image--inverted", viewState.isInverted);
  dom.list.classList.toggle("icons-list--inverted", viewState.isInverted);
  comparison.sync();
};

const activate = (selectedIcon = viewState.selectedIcon) =>
  post(viewState.snippetMode === "insert" ? "INSERT" : "COPY", { selectedIcon, copyType: viewState.copySnippetAs });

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
  bindCollapse(dom.optionsToggle, dom.options);

  setView = bindViewSelect(dom.viewSelect, cardList, (view) => setViewState("viewType", view));
  syncDisplayControls();

  bindSearchRow(dom.search, dom.optionsToggle, snippetWrapUpdate(dom.mode, dom.snippetType, dom.options));

  bindIconSize(dom, (size) => {
    cardList.resizeIcons(size);
    viewState.iconSize = size;
    comparison.sync(false);
    comparison.resize();
  }, (size) => {
    post("SET_VIEW_STATE", { key: "iconSize", value: size });
    comparison.sync();
  });

  dom.invertBtn.addEventListener("click", () => {
    setViewState("isInverted", !viewState.isInverted);
    showInverted();
  });

  dom.animation.addEventListener("change", () => {
    const anchor = captureLayoutAnchor();
    setViewState("iconAnimation", dom.animation.value);
    applyAnimation();
    syncLayout(anchor);
    comparison.sync();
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
  dom.image.addEventListener("contextmenu", () => {
    contextIcon = viewState.selectedIcon;
  });

  bindMode(dom.mode, (mode) => setViewState("snippetMode", mode));
  dom.snippetType.addEventListener("change", () => setViewState("copySnippetAs", dom.snippetType.value));

  bindBadgePick(setCategory);
};

const bindIconsList = () => {
  const cardOf = ({ target }) => target.closest?.(".icon-item");
  const group = document.getElementById("preview-group");
  const comparisonIcon = document.getElementById("comparison-icon");
  const tips = bindTooltip({ list: dom.list, tooltip, showCard: showTooltip, isEnabled: () => viewState.showIconHover, additionalRoots: [group] });
  const { hideTip, scheduleTip, setEnabled } = tips;
  syncPreviewTitles = bindPreviewTooltips({
    tips, tooltip, current: dom.image, comparison: comparisonIcon,
    isEnabled: () => viewState.showIconHover,
    showCurrent: (target) => showIconTooltip(target, viewState.selectedIcon, {
      size: viewState.iconSize,
      animationLabel: selectedAnimation()?.label ?? "No Animation",
    }),
    showComparison: (target) => {
      const snapshot = comparison.snapshot;
      if (snapshot?.icon) showIconTooltip(target, snapshot.icon, { size: snapshot.size, animationLabel: snapshot.animationLabel, animation: snapshot.snippetAnimation ?? null });
    },
  });
  syncPreviewTitles();
  document.getElementById("comparison-close").addEventListener("click", hideTip);
  dom.image.addEventListener("click", () => {
    hideTip();
    activate();
  });
  dom.image.addEventListener("contextmenu", hideTip);
  comparisonIcon.addEventListener("click", () => {
    const icon = comparison.snapshot?.icon;
    if (!icon) return;
    hideTip();
    const card = [...dom.list.children].find((item) => item.dataset.iconName === icon.name && item.dataset.iconFamily === icon.family);
    if (card) selectIcon(card);
    else {
      saveSelectedIcon(icon);
      selectCard(null);
      showSelected(true);
    }
    activate(icon);
  });
  comparisonIcon.addEventListener("contextmenu", () => {
    contextIcon = comparison.snapshot?.icon ?? null;
    hideTip();
  });

  window.addEventListener("message", ({ data }) => {
    const { type, value } = data ?? {};
    if (type === "TogglePauseOnHover") {
      viewState.pauseOnHover = value;
      document.documentElement.classList.toggle("icon-pause-on-hover", value);
      return;
    }
    if (type === "ToggleAnimations") {
      const anchor = captureLayoutAnchor();
      document.documentElement.classList.toggle("reduce-motion", value === false);
      syncLayout(anchor);
      return;
    }
    if (type !== "ToggleIconHover") return;
    viewState.showIconHover = value;
    updateIconTitles();
    setEnabled(value);
    syncPreviewTitles();
  });

  dom.list.addEventListener("pointerdown", (event) => {
    if (event.button === 0 && event.target.closest(".fav-btn, .recent-remove")) event.preventDefault();
    pointerPress = true;
    setTimeout(() => (pointerPress = false));
  }, true);
  dom.list.addEventListener("click", (event) => {
    const card = cardOf(event);
    if (!card) return;

    // The favorite star must never trigger the copy / insert action.
    if (event.target.closest(".fav-btn")) return toggleFavorite(card);
    if (event.target.closest(".recent-remove") && viewState.showOnlyRecentIcons) {
      hideTip();
      return post("REMOVE_RECENT", { value: { name: card.dataset.iconName, family: card.dataset.iconFamily } });
    }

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
    // Selecting during a press moves the cards or covers them with a view transition, which loses the click.
    if (!pointerPress) selectIcon(card);
    if (card.matches(":focus-visible")) scheduleTip(card, 100);
  });

  dom.list.addEventListener("keydown", (event) => {
    const card = cardOf(event);
    if (!card) return;

    if (event.key === "Enter" || event.key === " ") {
      // Space would scroll the page otherwise.
      event.preventDefault();
      return activate();
    }
    if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey && !event.altKey) return toggleFavorite(card);
    if (event.key === "Delete" && viewState.showOnlyRecentIcons && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      hideTip();
      return post("REMOVE_RECENT", { value: { name: card.dataset.iconName, family: card.dataset.iconFamily } });
    }
    cardList.navigate(event, card);
  });
};

const bindExtensionMessages = () => {
  window.addEventListener("message", ({ data }) => {
    const { type, value } = data ?? {};
    switch (type) {
      case "ToggleIconName": {
        const anchor = captureLayoutAnchor();
        viewState.showIconName = value;
        syncDisplayControls();
        dom.list.classList.toggle("icons-list--icon-only", !value);
        syncLayout(anchor);
        break;
      }
      case "SetDisplayControls":
        displayControls = value;
        syncDisplayControls();
        break;
      case "SetWholeWord": {
        dom.search.value = dom.search.value.trim();
        setViewState("searchText", dom.search.value.toLowerCase());
        viewState.matchWholeWord = value;
        dom.wholeWordBtn.setAttribute("aria-pressed", value);
        refresh(false);
        break;
      }
      case "SetIconAnimation": {
        const anchor = captureLayoutAnchor();
        viewState.iconAnimation = value;
        applyAnimation();
        syncLayout(anchor);
        comparison.sync();
        break;
      }
      case "SetDisplayOption":
        viewState[value.key] = value.value;
        if (value.key === "viewType") setView(value.value);
        else if (value.key === "isInverted") showInverted();
        else if (value.key === "snippetMode") showMode(dom.mode, value.value);
        else if (value.key === "copySnippetAs") dom.snippetType.value = value.value;
        else if (value.key === "iconSize") enterIconSize(dom.slider, value.value);
        break;
      case "ToggleCategoryBadge":
        viewState.showCategoryBadge = value;
        dom.badges.hidden = !value;
        break;
      case "SetIconSort": {
        const changed = viewState.sortByRandom !== value.sortByRandom || viewState.randomizeShuffle !== value.randomizeShuffle;
        // Reopening the view sends the same sort before its shuffle, which renders on its own.
        if (!changed && viewState.sortByFeature === value.sortByFeature) break;
        Object.assign(viewState, value);
        if (changed && viewState.sortByRandom) shuffleEntries();
        refresh(false, true);
        break;
      }
      case "ShuffleIcons":
        if (!viewState.sortByRandom) break;
        shuffleEntries();
        // No transition, so the new icons show at once.
        refresh(true, true, false);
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
      case "Reveal": {
        const icon = contextIcon && findIcon(contextIcon.name, contextIcon.family);
        if (!icon) {
          post("REVEAL_ERROR");
          break;
        }
        if (cardList.reveal(iconKey(icon))) break;
        setViewState("iconFamily", "all");
        setViewState("iconCategory", "all");
        setViewState("searchText", "");
        setViewState("showOnlyFavoriteIcons", false);
        setViewState("showOnlyRecentIcons", false);
        dom.search.value = "";
        dom.family.value = "all";
        renderCategoryOptions();
        refresh(false);
        if (!cardList.reveal(iconKey(icon))) post("REVEAL_ERROR");
        break;
      }
      case "SelectForCompare": {
        const icon = contextIcon;
        if (!icon) {
          post("COMPARISON_ERROR");
          break;
        }
        const request = comparison.begin();
        const input = {
          icon: { name: icon.name, family: icon.family },
          label: `${icon.label} (${icon.family})`,
          size: viewState.iconSize,
          inverted: viewState.isInverted,
          animationId: selectedAnimation()?.id ?? "none",
          pauseOnHover: viewState.pauseOnHover,
        };
        comparison.commit(request, input);
        break;
      }
      case "SetComparison":
        comparison.show(value);
        setIconContext(document.getElementById("comparison-icon"), value?.icon);
        syncPreviewTitles();
        comparison.sync();
        break;
      case "ToggleSyncComparison":
        comparison.setSync(value);
        break;
      case "SaveIcon":
        post("SAVE", { selectedIcon: contextIcon });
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
        comparison.sync();
        syncLayout(anchor);
        break;
      }
      case "UpdateSyncedAnimation": {
        const previous = selectedAnimation()?.id;
        viewState.syncedAnimation = value;
        if (selectedAnimation()?.id === previous) break;
        const anchor = captureLayoutAnchor();
        applyAnimation();
        comparison.sync();
        syncLayout(anchor);
        break;
      }
      case "UpdateAnimationFavorites":
        setAnimationFavorites(value.ids, value.only);
        break;
      case "ShowLoader":
        startLoader();
        break;
      case "HideLoader":
        stopLoader();
        break;
    }
  });
};

export const bindEvents = () => {
  bindFilters();
  bindToolbar();
  bindSelectedIcon();
  bindIconsList();
  bindExtensionMessages();
  dom.addFolderBtn.addEventListener("click", () => post("STATUS_ACTION", { key: "browseCustomIconsFolder" }));
  bindScrollToTop(dom.scrollToTop, dom.search, cardList);
  post("WEBVIEW_READY");
};
