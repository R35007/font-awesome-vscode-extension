// A searchable replacement for a <select>. The <select> stays in the page, hidden, as the source of the options and of the value,
// so the rest of the script keeps reading `select.value`, rebuilding the options and listening to `change`.

const nativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
const PAGE_STEP = 8;
let counter = 0;

const create = (tag, className, attributes = {}) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};

/**
 * With `rich`, the options keep their markup (icons and buttons) and the trigger is the button of the select, e.g. only
 * an icon, so the popup gets the width of its content. With `mirror`, that icon is the one of the chosen option. A short
 * list does not need to be `searchable`; the input then only takes the keys. With `syncOnChange` off, the caller
 * synchronizes the selection by setting `select.value`, allowing it to do so inside a view transition.
 */
export const enhanceSelect = (select, { rich = false, mirror = false, searchable = true, pin = true, syncOnChange = true } = {}) => {
  const id = `combo-${++counter}`;
  const label = document.querySelector(`label[for="${select.id}"]`);
  const name = label?.firstChild?.textContent?.trim() || select.getAttribute("aria-label") || select.id;

  const trigger = create("button", "combo-trigger", {
    type: "button",
    id: `${id}-trigger`,
    "aria-haspopup": "listbox",
    "aria-expanded": "false",
    "aria-controls": `${id}-popup`,
  });
  const valueText = create("span", "combo-value");
  if (rich) {
    trigger.classList.add(...select.classList);
    trigger.setAttribute("aria-label", name);
    trigger.append(...[...(select.querySelector(":scope > button")?.childNodes ?? [])].map((node) => node.cloneNode(true)));
  } else trigger.append(valueText);
  if (label) label.htmlFor = trigger.id;

  const popup = create("div", rich ? "combo-popup combo-popup--rich" : "combo-popup", { id: `${id}-popup`, popover: "auto" });
  const input = create("input", "combo-input", {
    type: "search",
    role: "combobox",
    "aria-label": `Search ${name}`,
    "aria-controls": `${id}-list`,
    "aria-expanded": "true",
    "aria-autocomplete": "list",
    placeholder: "Search…",
    autocomplete: "off",
    spellcheck: "false",
  });
  const list = create("div", "combo-list", { id: `${id}-list`, role: "listbox", "aria-label": name });
  const pinned = create("div", "combo-pinned", { role: "presentation" });
  const optionsList = create("div", "combo-options", { role: "presentation" });
  list.append(pinned, optionsList);
  const empty = create("div", "combo-empty", { role: "status" });
  empty.textContent = "No matches";
  empty.hidden = true;
  popup.append(input, list, empty);
  if (!searchable) {
    popup.classList.add("combo-popup--plain");
    input.readOnly = true;
    input.setAttribute("aria-label", name);
    input.removeAttribute("aria-autocomplete");
  }

  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  const root = create("div", "combo");
  select.before(root);
  root.append(trigger, popup, select);

  /** Pinned options followed by search matches, in keyboard navigation order. */
  let visible = [];
  let active = -1;

  const sync = () => {
    const text = select.selectedOptions[0]?.label ?? "";
    valueText.textContent = text;
    trigger.title = select.title || text;
    // Without a label element the button would be announced by its value only.
    if (!label && !rich) trigger.setAttribute("aria-label", `${name}: ${text}`);
    if (mirror) {
      const icon = select.selectedOptions[0]?.querySelector("svg");
      if (icon) trigger.replaceChildren(icon.cloneNode(true));
      trigger.title = `${name}: ${text}`;
      trigger.setAttribute("aria-label", trigger.title);
    }
    if (popup.matches(":popover-open")) {
      build(input.value);
      setActive(visible.findIndex(({ option }) => option.selected), false);
    }
  };

  const setActive = (index, scroll = true) => {
    if (visible[active]) visible[active].element.classList.remove("is-active");
    active = visible.length ? Math.max(0, Math.min(index, visible.length - 1)) : -1;
    const current = visible[active];
    if (!current) return input.removeAttribute("aria-activedescendant");
    current.element.classList.add("is-active");
    input.setAttribute("aria-activedescendant", current.element.id);
    if (scroll) current.element.scrollIntoView({ block: "nearest" });
  };

  const build = (query) => {
    const search = query.trim().toLowerCase();
    visible = [];
    const nodes = [];
    const enabled = (option) => !option.disabled && !option.parentElement?.disabled;
    const defaultOption = [...select.options].find((option) => !option.hidden && enabled(option));
    const selectedOption = select.selectedOptions[0];
    const pinnedOptions = pin ? [...new Set([defaultOption, selectedOption])].filter((option) => option && enabled(option)) : [];
    const addOption = (option, parent) => {
      const element = create("div", "combo-option", { role: "option", id: `${id}-option-${visible.length}`, "aria-selected": String(option.selected) });
      if (rich) element.append(...[...option.childNodes].map((node) => node.cloneNode(true)));
      else element.textContent = option.text;
      visible.push({ option, element });
      parent.push(element);
    };

    const pinnedNodes = [];
    for (const option of pinnedOptions) addOption(option, pinnedNodes);
    pinned.replaceChildren(...pinnedNodes);
    pinned.hidden = !pinnedNodes.length;
    const pinnedCount = visible.length;

    for (const child of select.children) {
      if (child instanceof HTMLOptionElement) {
        if (child.hidden || pinnedOptions.includes(child)) continue;
        if (child.disabled) {
          if (!search) nodes.push(Object.assign(create("div", "combo-empty", { role: "status" }), { textContent: child.label }));
          continue;
        }
        if (child.label.toLowerCase().includes(search)) addOption(child, nodes);
      } else if (child instanceof HTMLOptGroupElement) {
        // A search that matches the group name keeps all the options of the group.
        const groupMatches = child.label.toLowerCase().includes(search);
        const options = [...child.children].filter((option) => !option.hidden && enabled(option) && !pinnedOptions.includes(option) && (groupMatches || option.text.toLowerCase().includes(search)));
        if (!options.length) continue;
        const heading = create("div", "combo-group-label", { id: `${id}-group-${nodes.length}`, role: "presentation" });
        heading.textContent = child.label;
        const group = create("div", "combo-group", { role: "group", "aria-labelledby": heading.id });
        const members = [];
        for (const option of options) addOption(option, members);
        group.append(heading, ...members);
        nodes.push(group);
      }
    }

    optionsList.replaceChildren(...nodes);
    optionsList.scrollTop = 0;
    empty.hidden = visible.length > pinnedCount || !search && visible.length > 0;
    list.hidden = visible.length === 0 && nodes.length === 0;
  };

  const place = () => {
    const box = trigger.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 8;
    const above = box.top - 8;
    const openBelow = below >= 160 || below >= above;
    const room = Math.max(120, openBelow ? below : above);
    if (rich) {
      // Lined up with the right side of the trigger, which is near the right side of the view.
      popup.style.left = "auto";
      popup.style.right = `${Math.max(0, document.documentElement.clientWidth - box.right)}px`;
    } else {
      popup.style.left = `${box.left}px`;
      popup.style.width = `${box.width}px`;
    }
    popup.style.maxHeight = `${rich ? room : Math.min(320, room)}px`;
    if (openBelow) {
      popup.style.top = `${box.bottom + 2}px`;
      popup.style.bottom = "auto";
    } else {
      popup.style.top = "auto";
      popup.style.bottom = `${window.innerHeight - box.top + 2}px`;
    }
  };

  const open = () => {
    if (popup.matches(":popover-open")) return;
    input.value = "";
    build("");
    place();
    popup.showPopover();
    // The popup of a button near the left side would reach past the view.
    if (rich && popup.getBoundingClientRect().left < 4) {
      popup.style.left = "4px";
      popup.style.right = "auto";
    }
    input.focus();
    setActive(visible.findIndex(({ option }) => option.selected));
  };

  const close = () => {
    if (popup.matches(":popover-open")) popup.hidePopover();
  };

  const choose = (option) => {
    const changed = !option.selected;
    option.selected = true;
    if (syncOnChange || !changed) sync();
    close();
    if (changed) select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  trigger.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    open();
  });
  // A press on the trigger light-dismisses the open popup before the click arrives,
  // so the state at press time decides whether the click opens or only closes it.
  let wasOpen = false;
  trigger.addEventListener("pointerdown", () => { wasOpen = popup.matches(":popover-open"); });
  trigger.addEventListener("click", () => {
    const closing = wasOpen;
    wasOpen = false;
    if (closing) close();
    else open();
  });

  input.addEventListener("input", () => {
    build(input.value);
    setActive(visible.findIndex(({ element }) => optionsList.contains(element)));
  });
  input.addEventListener("keydown", (event) => {
    const moves = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + PAGE_STEP, PageUp: active - PAGE_STEP };
    if (event.key in moves) {
      event.preventDefault();
      const next = moves[event.key];
      // Arrow keys wrap around the list.
      setActive(event.key.startsWith("Arrow") ? (next + visible.length) % visible.length : next);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (visible[active]) choose(visible[active].option);
    } else if (event.key === "Escape") {
      // Light dismiss does not always fire in the webview.
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      close();
    }
  });

  list.addEventListener("click", (event) => {
    const element = event.target.closest(".combo-option");
    const match = visible.find((item) => item.element === element);
    if (match) choose(match.option);
  });
  list.addEventListener("pointermove", (event) => {
    const element = event.target.closest(".combo-option");
    const index = visible.findIndex((item) => item.element === element);
    if (index !== -1 && index !== active) setActive(index, false);
  });

  popup.addEventListener("toggle", (event) => {
    const isOpen = event.newState === "open";
    trigger.setAttribute("aria-expanded", String(isOpen));
    if (!isOpen && (popup.contains(document.activeElement) || document.activeElement === document.body)) trigger.focus();
  });
  // The popover light dismiss does not always fire in the webview, so the outside press and the loss of focus close it too.
  document.addEventListener("pointerdown", (event) => {
    if (!popup.contains(event.target) && !trigger.contains(event.target)) close();
  }, true);
  window.addEventListener("blur", close);
  // The popup is placed once when it opens, so it closes when the page moves under it.
  window.addEventListener("resize", close);
  window.addEventListener("scroll", (event) => { if (!popup.contains(event.target)) close(); }, true);

  // The value and the options are changed by the script, which does not fire any event.
  Object.defineProperty(select, "value", {
    configurable: true,
    get() { return nativeValue.get.call(this); },
    set(value) {
      nativeValue.set.call(this, value);
      sync();
    },
  });
  new MutationObserver(sync).observe(select, { childList: true, subtree: true });
  if (syncOnChange) select.addEventListener("change", sync);
  sync();
};
