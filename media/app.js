import { viewState } from "./state.js";
import { dom, refresh, renderCategoryOptions, normalizeFilters, showSelected, updateSliderFill } from "./render.js";
import { bindEvents } from "./events.js";
import { enhanceSelect } from "./combobox.js";
import { setAnimations } from "./animations.js";

enhanceSelect(dom.family);
enhanceSelect(dom.category);
enhanceSelect(dom.snippetType);
enhanceSelect(dom.animation, { rich: true });
setAnimations(JSON.parse(document.getElementById("app-animations").textContent));

dom.list.style.setProperty("--icon-size", `${viewState.iconSize}px`);
updateSliderFill();

normalizeFilters();
renderCategoryOptions();
// Keep the saved selection visible when the current filters match nothing.
if (!refresh(true)) showSelected();

bindEvents();
