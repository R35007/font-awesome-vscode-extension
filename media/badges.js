// The category badges both views show above the search row: one line, with "Show more" / "Show less".
export const createBadges = (container, toggle, onPick) => {
  const badgesList = () => container.querySelector(".badge-list");

  const update = () => {
    const list = badgesList();
    const expanded = container.classList.contains("expanded");
    const overflowing = !!list && list.scrollHeight > list.clientHeight + 1;

    toggle.hidden = !expanded && !overflowing;
    toggle.textContent = expanded ? "Show less" : "•••";
    toggle.setAttribute("aria-expanded", expanded);
    toggle.setAttribute("aria-label", expanded ? "Show fewer categories" : "Show more categories");
    toggle.title = expanded ? "Show less" : "Show more";
  };

  const setExpanded = (expanded) => {
    container.classList.toggle("expanded", expanded);
    update();
  };

  const show = (categories = []) => {
    const badges = [...categories].sort().map((category) =>
      Object.assign(document.createElement("button"), { type: "button", className: "badge", textContent: category })
    );
    const summary = Object.assign(document.createElement("span"), { textContent: `Categories : ${badges.length} ` });
    const list = Object.assign(document.createElement("div"), { className: "badge-list" });
    list.append(summary, ...badges);
    container.replaceChildren(list, toggle);
    update();
  };

  container.addEventListener("click", ({ target }) => {
    if (target.closest(".badge-toggle")) return setExpanded(!container.classList.contains("expanded"));
    const badge = target.closest(".badge");
    if (badge) onPick(badge.textContent);
  });
  // Keyboard focus on a clipped badge expands the list so the focused badge stays visible.
  container.addEventListener("focusin", ({ target }) => {
    const badge = target.closest(".badge");
    if (badge && !container.classList.contains("expanded") && badge.offsetTop >= badgesList().clientHeight) setExpanded(true);
  });
  container.addEventListener("keydown", (event) => {
    const badge = event.target.closest(".badge");
    if (event.key === "ArrowRight") badge?.nextElementSibling?.focus();
    if (event.key === "ArrowLeft") badge?.previousElementSibling?.focus();
  });
  new ResizeObserver(update).observe(container);

  return { show };
};
