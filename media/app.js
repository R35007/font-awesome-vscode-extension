import { viewState, setViewState } from "./state.js";
import { categoriesByFamily, allCategories } from "./filter.js";
import { dom, refresh, renderCategoryOptions, showSelected, updateSliderFill } from "./render.js";
import { bindEvents } from "./events.js";
import { enhanceSelect } from "./combobox.js";

enhanceSelect(dom.family);
enhanceSelect(dom.category);

dom.list.style.setProperty("--icon-size", `${viewState.iconSize}px`);
updateSliderFill();

// The saved filters may not exist in the icons shown now (e.g. a family that was disabled).
if (viewState.iconFamily !== "all" && !categoriesByFamily.has(viewState.iconFamily)) {
  setViewState("iconFamily", "all");
  dom.family.value = "all";
}
const categories = viewState.iconFamily === "all" ? allCategories : categoriesByFamily.get(viewState.iconFamily);
if (viewState.iconCategory !== "all" && !categories.includes(viewState.iconCategory.toLowerCase())) {
  setViewState("iconCategory", "all");
}

renderCategoryOptions();
// Keep the saved selection visible when the current filters match nothing.
if (!refresh(true)) showSelected();

bindEvents();
