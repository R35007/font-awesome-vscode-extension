import { icons, viewState, catalogReady, markCatalogReady, setIcons, setViewState, prepareIcon, clearSvgCache, iconKey } from "./state.js";
import { rebuildIndex, findIconByKey } from "./filter.js";
import { refresh, renderFamilyOptions, normalizeFilters, renderCategoryOptions, showSelected, cardList } from "./render.js";
import { stopLoader } from "./loader.js";

// The extension sends a change of the icons in a few messages (begin, chunks, end) instead of loading the whole page again.
let pending = null;

export const beginCatalogUpdate = ({ revision, removeFamilies = [] }) => {
  pending = { revision, removeFamilies: new Set(removeFamilies), added: [] };
};

export const addCatalogChunk = ({ revision, icons: chunk }) => {
  if (pending?.revision !== revision || !Array.isArray(chunk)) return;
  for (const icon of chunk) pending.added.push(prepareIcon(icon));
};

export const endCatalogUpdate = ({ revision }) => {
  // A newer update has started in the meantime; the loader stays until that one is done.
  if (pending?.revision !== revision) return;
  const { removeFamilies, added } = pending;
  pending = null;
  const initial = !catalogReady;
  try {
    // The files of a family that changed may have changed too.
    if (removeFamilies.size) clearSvgCache();
    cardList.clearCache();
    setIcons([...icons.filter((icon) => !removeFamilies.has(icon.family)), ...added]);
    rebuildIndex();
    renderFamilyOptions();
    normalizeFilters();
    renderCategoryOptions();

    // The selected icon is looked up again, so it shows the new data, or the first icon when it is gone.
    const selected = findIconByKey(iconKey(viewState.selectedIcon ?? {}));
    if (selected) viewState.selectedIcon = selected;
    else setViewState("selectedIcon", icons[0]);
    showSelected();
    markCatalogReady();
    refresh(initial, true);
  } finally {
    stopLoader();
  }
};
