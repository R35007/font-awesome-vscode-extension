import { viewState, setViewState } from "./state.js";
import { categoriesByFamily } from "./filter.js";
import { dom, refresh, renderCategoryOptions, showSelected, updateSliderFill } from "./render.js";
import { bindEvents } from "./events.js";

dom.list.style.setProperty("--icon-size", `${viewState.iconSize}px`);
updateSliderFill();

if (viewState.iconFamily !== "all" && !categoriesByFamily.get(viewState.iconFamily)?.includes(viewState.iconCategory)) {
  setViewState("iconCategory", "all");
}

renderCategoryOptions();
// Keep the saved selection visible when the current filters match nothing.
if (!refresh(true)) showSelected();

bindEvents();
