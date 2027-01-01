export const recentMarkup = '<span class="recent-remove" title="Remove from recent (Delete)" aria-hidden="true" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>';

export const showRecentAction = (card, visible) => {
  card.querySelector(".recent-remove").hidden = !visible;
  card.setAttribute("aria-keyshortcuts", visible ? "F Delete" : "F");
  if (visible) card.ariaLabel += ", press Delete to remove from recent";
};
