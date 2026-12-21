const vscode = acquireVsCodeApi();

export const { icons, viewState } = JSON.parse(document.getElementById("app-data").textContent);

export const post = (type, payload) => vscode.postMessage({ type, payload });

// Objects are always re-posted because they are mutated in place (e.g. selectedIcon.favorite).
export const setViewState = (key, value) => {
  if (viewState[key] === value && typeof value !== "object") return;
  viewState[key] = value;
  post("SET_VIEW_STATE", { key, value });
};

export const iconKey = ({ name, family }) => `${name}-${family}`;
