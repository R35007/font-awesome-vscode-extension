const vscode = acquireVsCodeApi();

export { getSnippet, hasSnippet } from "./generated/iconSnippets.js";
import { toLabel } from "./generated/iconSnippets.js";

const SLICE_MS = 10;
const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve));

// The icon files only hold what cannot be derived; the label is the one derived value that is needed to list and search.
export const prepareIcon = (icon) => {
  icon.label ||= toLabel(icon.name);
  return icon;
};

// Parsing the icons in slices keeps the main thread free, so the loader keeps animating.
const readIcons = async () => {
  const icons = [];
  let sliceStart = performance.now();
  for (const script of document.querySelectorAll("script.app-icons")) {
    for (const icon of JSON.parse(script.textContent)) {
      icons.push(prepareIcon(icon));
    }
    script.remove();
    if (performance.now() - sliceStart < SLICE_MS) continue;
    await yieldToBrowser();
    sliceStart = performance.now();
  }
  return icons;
};

export const viewState = JSON.parse(document.getElementById("app-view-state").textContent);
export const icons = await readIcons();

/** Replaces the icons of the page in place, so everything that holds `icons` sees the new list. */
export const setIcons = (next) => {
  icons.length = 0;
  for (const icon of next) icons.push(icon);
};

export const post = (type, payload) => vscode.postMessage({ type, payload });

// Objects are always re-posted because they are mutated in place (e.g. selectedIcon.favorite).
export const setViewState = (key, value) => {
  if (viewState[key] === value && typeof value !== "object") return;
  viewState[key] = value;
  post("SET_VIEW_STATE", { key, value });
};

export const iconKey = ({ name, family }) => `${family}\u0000${name}`;

// The svg of the built-in icons stays in the icon files; the page asks the extension for the icons it is about to show.
const MAX_CACHED_SVGS = 1500;
const SVG_TIMEOUT_MS = 15000;
const svgCache = new Map();
const pendingSvgs = new Map();
let svgBatch = [];

const cacheSvg = (key, svg) => {
  svgCache.delete(key);
  svgCache.set(key, svg);
  if (svgCache.size > MAX_CACHED_SVGS) svgCache.delete(svgCache.keys().next().value);
};

/** Forgets the svg that were loaded, e.g. when the icons were read again and their files may have changed. */
export const clearSvgCache = () => svgCache.clear();

/** The svg of the icon when it is already known, otherwise undefined. */
export const peekSvg = (icon) => {
  if (typeof icon.svg === "string") return icon.svg;
  const key = iconKey(icon);
  const svg = svgCache.get(key);
  if (svg !== undefined) cacheSvg(key, svg);
  return svg;
};

const flushSvgRequests = () => {
  const requested = svgBatch;
  svgBatch = [];
  post("GET_ICON_SVGS", { icons: requested });
};

/** Resolves to the svg of the icon (an empty string when it cannot be read). Requests made in the same tick are sent together. */
export const loadSvg = (icon) => {
  const known = peekSvg(icon);
  if (known !== undefined) return Promise.resolve(known);
  const key = iconKey(icon);
  let pending = pendingSvgs.get(key);
  if (!pending) {
    let resolve;
    pending = { promise: new Promise((done) => (resolve = done)), resolve };
    // When the extension never answers the card shows no icon, and the next render asks again because nothing was cached.
    pending.timer = setTimeout(() => {
      pendingSvgs.delete(key);
      resolve("");
    }, SVG_TIMEOUT_MS);
    pendingSvgs.set(key, pending);
    if (!svgBatch.length) setTimeout(flushSvgRequests);
    svgBatch.push({ name: icon.name, family: icon.family });
  }
  return pending.promise;
};

window.addEventListener("message", ({ data }) => {
  if (data?.type !== "IconSvgs" || !Array.isArray(data.value)) return;
  for (const { name, family, svg = "" } of data.value) {
    const key = iconKey({ name, family });
    // An icon whose svg cannot be read is remembered too, so it is not asked for again on every render.
    cacheSvg(key, svg);
    const pending = pendingSvgs.get(key);
    clearTimeout(pending?.timer);
    pending?.resolve(svg);
    pendingSvgs.delete(key);
  }
});
