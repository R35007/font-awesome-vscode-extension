import { viewState } from "./state.js";
import { dom, updateSliderFill } from "./render.js";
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

bindEvents();
