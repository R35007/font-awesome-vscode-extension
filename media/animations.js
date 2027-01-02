// The animation dropdown and the styles that preview the selected animation. The extension sends both from `animate.json`.
import { viewState } from "./state.js";
import { cleanSvg } from "./sanitize.js";

const select = document.getElementById("icon-animation");

const COPY_ICON = '<svg class="animation-copy-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M10.5 1A1.5 1.5 0 0 1 12 2.5v7A1.5 1.5 0 0 1 10.5 11h-7A1.5 1.5 0 0 1 2 9.5v-7A1.5 1.5 0 0 1 3.5 1zm0 1h-7a.5.5 0 0 0-.5.5v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5v-7a.5.5 0 0 0-.5-.5zM0 6.5a.5.5 0 0 1 1 0v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 1 0 1h-7A1.5 1.5 0 0 1 0 13.5z"/></svg>';

// A constructed style sheet needs no exception in the content security policy, unlike a <style> element.
const sheet = new CSSStyleSheet();
const optionSheet = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet, optionSheet];
let appliedCss = "";

// The dropdown value that follows the selected card of the Animations view; no animation id can contain "@".
const SYNC_ID = "@sync";
const SYNC_OPTION = { id: SYNC_ID, label: "Sync with Animate View" };

let animations = new Map();
let favoriteIds = new Set(viewState.favoriteAnimations ?? []);

/** The id to preview; a synced view without a usable card selection takes the first animation, like the Animations view. */
const activeId = () => {
  if (viewState.iconAnimation !== SYNC_ID) return viewState.iconAnimation;
  if (animations.has(viewState.syncedAnimation)) return viewState.syncedAnimation;
  return [...animations.keys()].find((id) => id !== "none");
};

/** The selected animation; undefined when it is not in the list anymore. */
export const selectedAnimation = () => animations.get(activeId());

/** Shows the selected animation in the dropdown and applies its styles; "No Animation" when it was removed. */
export const applyAnimation = () => {
  const active = activeId();
  const id = animations.has(active) ? active : "none";
  const synced = viewState.iconAnimation === SYNC_ID;
  const name = id === "none" ? "None" : animations.get(id).label;
  // The title is set first: the trigger of the dropdown takes it over when the value is set.
  select.title = `Animation: ${name}${synced ? " (synced with Animate view)" : ""}`;
  select.value = synced ? SYNC_ID : id;
  document.documentElement.dataset.iconAnimation = id;
  const css = animations.get(id)?.previewCss ?? "";
  if (css !== appliedCss) {
    sheet.replaceSync(css);
    appliedCss = css;
  }
};

const createOption = ({ id, label, icon }) => {
  const option = document.createElement("option");
  option.value = id;
  // The dropdown searches and names the option by its label.
  option.label = label;
  const svg = cleanSvg(icon);
  const animated = id !== "none" && id !== SYNC_ID;
  if (svg && animated) svg.dataset.animationPreview = id;
  option.append(...(svg ? [svg] : []), Object.assign(document.createElement("span"), { className: "animation-label", textContent: label }));
  if (!animated) return option;

  const copy = Object.assign(document.createElement("span"), { className: "animation-copy", title: `Copy ${label} animation CSS`, innerHTML: COPY_ICON });
  copy.dataset.copyAnimation = id;
  copy.setAttribute("role", "button");
  copy.setAttribute("aria-label", copy.title);
  option.append(copy);
  return option;
};

const renderOptions = () => {
  const filtered = viewState.favoriteAnimationsOnly;
  const options = [...animations.values()].filter(({ id }) => !filtered || id === "none" || favoriteIds.has(id));
  const children = options.map(createOption);
  children.splice(options[0]?.id === "none" ? 1 : 0, 0, createOption({ ...SYNC_OPTION, icon: animations.get("none")?.syncIcon }));
  const current = animations.get(viewState.iconAnimation);
  if (current && !options.includes(current)) {
    const hidden = createOption(current);
    hidden.hidden = true;
    children.push(hidden);
  }
  if (filtered && !options.some(({ id }) => id !== "none")) {
    const hint = new Option("Add favorite animations in the Animations view", "");
    hint.disabled = true;
    children.push(hint);
  }
  select.replaceChildren(select.querySelector(":scope > button"), ...children);
  applyAnimation();
};

export const setAnimations = (list) => {
  animations = new Map(list.map((animation) => [animation.id, animation]));
  optionSheet.replaceSync(list.map(({ optionPreviewCss }) => optionPreviewCss ?? "").join("\n"));
  renderOptions();
};

export const setAnimationFavorites = (ids, only) => {
  favoriteIds = new Set(ids);
  viewState.favoriteAnimations = ids;
  viewState.favoriteAnimationsOnly = only;
  renderOptions();
};
