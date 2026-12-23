import { viewState } from "./state.js";
import { dom, refresh, renderCategoryOptions, normalizeFilters, showSelected, updateSliderFill } from "./render.js";
import { bindEvents } from "./events.js";
import { enhanceSelect } from "./combobox.js";

enhanceSelect(dom.family);
enhanceSelect(dom.category);

dom.list.style.setProperty("--icon-size", `${viewState.iconSize}px`);
updateSliderFill();

normalizeFilters();
renderCategoryOptions();
// Keep the saved selection visible when the current filters match nothing.
if (!refresh(true)) showSelected();

bindEvents();
