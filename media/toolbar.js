// The controls that both views have around their cards: search row, view switch, collapsing and "scroll to top".
import { canAnimate } from "./cardList.js";
import { reducedMotion } from "./motion.js";
import { enhanceSelect } from "./combobox.js";
import { cleanSvg } from "./sanitize.js";

const VIEWS = ["roomy", "compact", "cheatsheet", "staggered"];

export const debounce = (fn, ms = 200) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms, ...args);
  };

};

export const bindIconSize = (dom, onChange, onCommit) => {
  let frame = 0;
  let appliedSize = Number(dom.slider.value);
  let committedSize = appliedSize;
  let commitTimer;
  const commit = () => {
    clearTimeout(commitTimer);
    const size = Number(dom.slider.value);
    if (size === committedSize) return;
    committedSize = size;
    onCommit?.(size);
  };
  const apply = () => {
    frame = 0;
    const size = Number(dom.slider.value);
    if (size === appliedSize) return;
    appliedSize = size;
    onChange(size);
  };
  const show = (size) => {
    if (Number(dom.slider.value) !== Number(size)) dom.slider.value = size;
    const { min, max, value } = dom.slider;
    dom.slider.style.setProperty("--fill", (value - min) / (max - min));
    dom.iconSize.textContent = `${value}px`;
  };
  dom.slider.addEventListener("input", () => {
    const size = Number(dom.slider.value);
    show(size);
    if (!frame) frame = requestAnimationFrame(apply);
    if (onCommit) {
      clearTimeout(commitTimer);
      commitTimer = setTimeout(commit, 150);
    }
  });
  dom.slider.addEventListener("change", () => {
    if (frame) cancelAnimationFrame(frame);
    apply();
    commit();
  });
  show(dom.slider.value);
  return (size) => {
    if (frame) cancelAnimationFrame(frame);
    clearTimeout(commitTimer);
    frame = 0;
    show(size);
    appliedSize = Number(dom.slider.value);
    committedSize = appliedSize;
  };
};

/** Applies a size chosen outside the page, exactly as if the slider was moved to it. */
export const enterIconSize = (slider, size) => {
  slider.value = size;
  slider.dispatchEvent(new Event("input"));
  slider.dispatchEvent(new Event("change"));
};

export const showMode = (toggle, mode) => {
  for (const button of toggle.children) button.setAttribute("aria-pressed", button.dataset.mode === mode);
};

export const bindMode = (toggle, onChange) => {
  toggle.addEventListener("click", ({ target }) => {
    const button = target.closest("button");
    if (!button) return;
    showMode(toggle, button.dataset.mode);
    onChange(button.dataset.mode);
  });
};

export const snippetWrapUpdate = (mode, snippetType, options) => {
  const narrowView = window.matchMedia("(max-width: 240px)");
  return () => {
    mode.classList.remove("is-wrapped");
    const modeBox = mode.getBoundingClientRect();
    const snippetBox = snippetType.parentElement.getBoundingClientRect();
    mode.classList.toggle("is-wrapped", !narrowView.matches && !options.hidden && snippetBox.top >= modeBox.bottom - 1);
  };
};

export const showView = (select, list, view) => {
  select.value = view;
  list.classList.remove(...VIEWS.map((name) => `icons-list--${name}`));
  list.classList.add(`icons-list--${view}`);
};

export const showViewPicker = (select, visible) => {
  select.parentElement.hidden = !visible;
};

export const showDisplayControls = (select, invert, wholeWord, extra, showNames, visibility, { mode, snippetType, slider }) => {
  showViewPicker(select, showNames && visibility.layout);
  invert.hidden = !visibility.invert;
  wholeWord.hidden = !visibility.wholeWord;
  extra.hidden = !visibility.extra;
  mode.hidden = !visibility.mode;
  snippetType.parentElement.hidden = !visibility.snippet;
  slider.parentElement.hidden = !visibility.size;
  // The row would otherwise leave its gap behind.
  mode.parentElement.hidden = !visibility.mode && !visibility.snippet && !visibility.size;
};

export const bindViewSelect = (select, cardList, onChange) => {
  for (const option of select.options) {
    const icon = cleanSvg(option.dataset.icon);
    if (icon) {
      icon.setAttribute("aria-hidden", "true");
      option.prepend(icon);
    }
  }
  enhanceSelect(select, { rich: true, mirror: true, searchable: false, pin: false, syncOnChange: false });
  showViewPicker(select, select.dataset.visible !== "false");
  const setView = (view) => {
    const applyView = () => {
      const anchor = cardList.captureLayoutAnchor();
      showView(select, cardList.list, view);
      cardList.syncLayout(anchor);
    };
    const animate = canAnimate();
    cardList.animateLayout(applyView, animate);
    if (animate) {
      select.parentElement.querySelector(".combo-trigger svg")?.animate(
        [{ opacity: 0, transform: "scale(0.5) rotate(90deg)" }, { opacity: 1, transform: "none" }],
        { duration: 220, easing: "ease-out" }
      );
    }
  };
  select.addEventListener("change", () => {
    const view = select.value;
    onChange(view);
    setView(view);
  });
  return setView;
};

const collapseStates = new WeakMap();

export const showCollapsed = (toggle, options, collapsed) => {
  const state = collapseStates.get(toggle);
  if (state) {
    state.collapsed = collapsed;
    if (state.narrow.matches) collapsed = state.manual ?? true;
  }
  options.hidden = collapsed;
  toggle.setAttribute("aria-expanded", String(!collapsed));
  const label = collapsed ? "Expand options" : "Collapse options";
  toggle.setAttribute("aria-label", label);
  toggle.title = label;
};

export const bindCollapse = (toggle, options, onChange) => {
  const state = { narrow: matchMedia("(max-width: 400px)"), collapsed: options.hidden, manual: undefined };
  collapseStates.set(toggle, state);
  state.narrow.addEventListener("change", () => {
    state.manual = undefined;
    showCollapsed(toggle, options, state.collapsed);
  });
  showCollapsed(toggle, options, state.collapsed);
  toggle.addEventListener("click", () => {
    const collapsed = toggle.getAttribute("aria-expanded") === "true";
    if (state.narrow.matches) state.manual = collapsed;
    showCollapsed(toggle, options, collapsed);
    onChange?.(collapsed);
  });
};

export const showResultCount = (output, filtered, total, collectionTotal) => {
  const count = collectionTotal === undefined ? `${total}` : `${collectionTotal} / ${total}`;
  output.textContent = filtered === (collectionTotal ?? total) ? `Total: ${count}` : `Search results: ${filtered} / ${count}`;
};

/**
 * Hides the buttons of the search row that do not fit; the collapse toggle always stays visible. An element that is
 * not a button takes part when it has `data-search-action`.
 */
export const bindSearchRow = (searchInput, toggle, beforeUpdate) => {
  const searchContainer = searchInput.closest(".search-container");
  const searchActions = [toggle, ...[...searchContainer.querySelectorAll(":scope > button, :scope > .combo, :scope > [data-search-action]")].filter((button) => button !== toggle)];
  const update = () => {
    beforeUpdate?.();
    searchActions.forEach((button) => button.classList.remove("search-action--overflow"));
    const minWidth = parseFloat(getComputedStyle(searchInput).minWidth);
    const availableWidth = searchContainer.clientWidth - toggle.getBoundingClientRect().width;
    const searchWidth = Math.min(availableWidth, Math.max(minWidth, searchContainer.clientWidth * 0.6));
    let remainingWidth = availableWidth - searchWidth;
    for (const button of searchActions.filter((button) => button !== toggle)) {
      if (getComputedStyle(button).display === "none") continue;
      const width = button.getBoundingClientRect().width;
      if (width <= remainingWidth) {
        remainingWidth -= width;
      } else {
        if (button.contains(document.activeElement)) searchInput.focus();
        button.classList.add("search-action--overflow");
      }
    }
  };
  new ResizeObserver(update).observe(searchContainer.closest(".info-container"));
  const visibilityObserver = new MutationObserver(update);
  for (const button of searchActions) visibilityObserver.observe(button, { attributes: true, attributeFilter: ["hidden"] });
  update();
};

export const bindScrollToTop = (button, searchInput, cardList) => {
  const hoverUnavailable = matchMedia("(hover: none)");
  let pointerAtBottom = false;
  let usingKeyboard = false;

  const update = () => {
    const scrolled = window.scrollY > 0;
    const visible = scrolled && (pointerAtBottom || usingKeyboard || hoverUnavailable.matches || document.activeElement === button);
    if (!scrolled && document.activeElement === button) searchInput.focus({ preventScroll: true });
    button.hidden = !visible;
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
  button.addEventListener("blur", update);
  button.addEventListener("click", () => {
    searchInput.focus({ preventScroll: true });
    // A smooth scroll is cancelled by the window being re-rendered while it runs.
    window.scrollTo({ top: 0, behavior: reducedMotion() || cardList.isVirtual() ? "instant" : "smooth" });
  });
  hoverUnavailable.addEventListener("change", update);
  update();
};
