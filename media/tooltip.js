// The tooltip of the cards, anchored to the hovered or focused card.
const TOOLTIP_ANCHOR = "--tip-anchor";

/** A title and the rows that have a value. */
export const tooltipDetails = (title, rows) => {
  const details = document.createElement("dl");
  for (const [term, value] of rows.filter(([, value]) => value)) {
    details.append(
      Object.assign(document.createElement("dt"), { textContent: term }),
      Object.assign(document.createElement("dd"), { textContent: value })
    );
  }
  return [Object.assign(document.createElement("strong"), { textContent: title }), details];
};

/** A collapsed block of code. */
export const tooltipCode = (label, text) => {
  const accordion = document.createElement("details");
  const pre = Object.assign(document.createElement("pre"), { tabIndex: 0 });
  pre.append(Object.assign(document.createElement("code"), { textContent: text }));
  accordion.append(Object.assign(document.createElement("summary"), { textContent: label }), pre);
  return accordion;
};

export const createTooltip = (element) => {
  let tooltipCard = null;
  let anchorCard = null;

  const hide = () => {
    if (!tooltipCard) return;
    tooltipCard.removeAttribute("aria-describedby");
    tooltipCard = null;
    element.hidePopover();
  };

  const show = (card, ...content) => {
    hide();
    element.style.positionArea = "";
    element.style.positionTryFallbacks = "";
    element.style.removeProperty("--tip-available-height");
    element.classList.remove(
      "icon-tooltip--bottom-left",
      "icon-tooltip--bottom-right",
      "icon-tooltip--top-left",
      "icon-tooltip--top-right"
    );
    element.replaceChildren(...content);

    tooltipCard = card;
    // The previous anchor is kept until now so the tooltip keeps its position while fading out.
    if (anchorCard) anchorCard.style.anchorName = "";
    anchorCard = card;
    card.style.anchorName = TOOLTIP_ANCHOR;
    card.setAttribute("aria-describedby", element.id);
    element.showPopover();

    const rect = card.getBoundingClientRect();
    const alignTooltip = (side, horizontal) => {
      element.style.positionArea = "none";
      element.style.positionTryFallbacks = "none";
      element.classList.add(`icon-tooltip--${side}-${horizontal}`);
    };
    const alignTooltipForOverflow = (width, side) => {
      const centeredLeft = rect.left + rect.width / 2 - width / 2;
      if (centeredLeft + width > document.documentElement.clientWidth - 8) {
        alignTooltip(side, "left");
      } else if (centeredLeft < 8) {
        alignTooltip(side, "right");
      }
    };

    const accordion = element.querySelector("details");
    if (accordion) {
      accordion.open = true;
      const expandedHeight = element.offsetHeight;
      const expandedWidth = element.getBoundingClientRect().width;
      accordion.open = false;
      const above = Math.max(0, rect.top - 6);
      const below = Math.max(0, window.innerHeight - rect.bottom - 6);
      const useBelow = below >= expandedHeight || below >= above;
      element.style.positionArea = `${useBelow ? "bottom" : "top"} span-all`;
      element.style.positionTryFallbacks = "none";
      element.style.setProperty("--tip-available-height", `${useBelow ? below : above}px`);
      alignTooltipForOverflow(expandedWidth, useBelow ? "bottom" : "top");
    } else {
      const isBelow = element.getBoundingClientRect().top >= rect.bottom;
      alignTooltipForOverflow(element.getBoundingClientRect().width, isBelow ? "bottom" : "top");
    }
  };

  return {
    element,
    show,
    hide,
    isFor: (card) => tooltipCard === card,
    get card() {
      return tooltipCard;
    }
  };
};

/**
 * Shows the tooltip of the hovered card and hides it again. `showCard` fills the tooltip for a card; `isEnabled` follows
 * the setting that turns the tooltips off.
 */
export const bindTooltip = ({ list, tooltip, showCard, isEnabled, additionalRoots = [] }) => {
  const { element } = tooltip;
  let tooltipTimer;
  let hideTimer;
  let hoveredCard = null;
  const hideTip = () => {
    clearTimeout(tooltipTimer);
    clearTimeout(hideTimer);
    tooltip.hide();
  };
  // Leaves a grace period so the pointer can travel from the card onto the tooltip.
  const hideTipSoon = () => {
    clearTimeout(tooltipTimer);
    clearTimeout(hideTimer);
    hideTimer = setTimeout(tooltip.hide, 300);
  };
  const scheduleTip = (card, delay, show = showCard) => {
    hideTip();
    if (!isEnabled()) return;
    tooltipTimer = setTimeout(show, delay, card);
  };

  element.addEventListener("mouseenter", () => clearTimeout(hideTimer));
  element.addEventListener("mouseleave", () => {
    if (!element.contains(document.activeElement)) hideTipSoon();
  });
  element.addEventListener("focusout", (event) => {
    if (!element.contains(event.relatedTarget) && !list.contains(event.relatedTarget) &&
      !additionalRoots.some((root) => root.contains(event.relatedTarget)) && !element.matches(":hover")) hideTipSoon();
  });
  list.addEventListener("focusout", (event) => {
    if (!element.contains(event.relatedTarget)) hideTip();
  });
  list.addEventListener("mouseover", (event) => {
    const card = event.target.closest?.(".icon-item") ?? null;
    if (card === hoveredCard) return;
    hoveredCard = card;
    if (!card) return hideTipSoon();
    if (tooltip.isFor(card)) return clearTimeout(hideTimer);
    scheduleTip(card, 500);
  });
  list.addEventListener("mouseleave", () => {
    hoveredCard = null;
    hideTipSoon();
  });
  window.addEventListener("scroll", () => {
    hoveredCard = null;
    hideTip();
  }, { passive: true });
  document.addEventListener("keydown", (event) => event.key === "Escape" && hideTip());

  return {
    hideTip,
    hideTipSoon,
    scheduleTip,
    /** Called when the tooltips are turned on or off. */
    setEnabled: (enabled) => {
      hoveredCard = null;
      if (!enabled) hideTip();
    }
  };
};

/** Reuses the card tooltip and its hover/focus timing for the two large previews. */
export const bindPreviewTooltips = ({ tips, tooltip, current, comparison, showCurrent, showComparison, isEnabled }) => {
  for (const [target, show] of [[current, showCurrent], [comparison, showComparison]]) {
    target.addEventListener("mouseenter", () => {
      if (tooltip.isFor(target)) return;
      tips.scheduleTip(target, 500, show);
    });
    target.addEventListener("mouseleave", tips.hideTipSoon);
    target.addEventListener("focusin", () => {
      if (target.matches(":focus-visible")) tips.scheduleTip(target, 100, show);
    });
    target.addEventListener("focusout", (event) => {
      if (!tooltip.element.contains(event.relatedTarget)) tips.hideTipSoon();
    });
  }
  const currentTitle = current.title;
  return () => {
    current.title = isEnabled() ? "" : currentTitle;
    comparison.title = isEnabled() ? "" : comparison.getAttribute("aria-label") ?? "";
  };
};
