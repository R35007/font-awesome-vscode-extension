const vscode = acquireVsCodeApi();

const SLICE_MS = 10;
const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve));

// Parsing the icons in slices keeps the main thread free, so the loader keeps animating.
const readIcons = async () => {
  const icons = [];
  let sliceStart = performance.now();
  for (const script of document.querySelectorAll("script.app-icons")) {
    icons.push(...JSON.parse(script.textContent));
    script.remove();
    if (performance.now() - sliceStart < SLICE_MS) continue;
    await yieldToBrowser();
    sliceStart = performance.now();
  }
  return icons;
};

export const viewState = JSON.parse(document.getElementById("app-view-state").textContent);
export const icons = await readIcons();

export const post = (type, payload) => vscode.postMessage({ type, payload });

// Objects are always re-posted because they are mutated in place (e.g. selectedIcon.favorite).
export const setViewState = (key, value) => {
  if (viewState[key] === value && typeof value !== "object") return;
  viewState[key] = value;
  post("SET_VIEW_STATE", { key, value });
};

export const iconKey = ({ name, family }) => `${name}-${family}`;
