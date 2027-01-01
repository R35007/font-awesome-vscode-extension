import { setSvg } from "./sanitize.js";
import { reducedMotion } from "./motion.js";

export const createComparison = (post, currentSize, currentPreview, onChange) => {
  const group = document.getElementById("preview-group");
  const header = group.closest(".icon-header");
  const preview = document.getElementById("comparison-preview");
  const icon = document.getElementById("comparison-icon");
  const close = document.getElementById("comparison-close");
  const current = document.getElementById("selected-icon-image");
  const currentLabel = current.getAttribute("aria-label");
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let snapshot;
  let revision = 0;
  let closing;
  let syncEnabled = false;
  let lastSync;

  const sync = (notify = true) => {
    if (!syncEnabled || !snapshot || closing) return;
    const value = currentPreview();
    show({
      ...snapshot,
      size: value.size,
      inverted: value.inverted,
      ...(value.animationId === undefined ? {} : {
        previewCss: value.previewCss ?? "",
        previewSpace: value.previewSpace ?? 1.45,
        animationLabel: value.animationLabel ?? "No Animation",
        ...(snapshot.icon ? { snippetAnimation: value.snippetAnimation } : {}),
      }),
    });
    if (!notify) return;
    const input = { size: value.size, inverted: value.inverted, animationId: value.animationId, controls: value.controls };
    const serialized = JSON.stringify(input);
    if (serialized === lastSync) return;
    lastSync = serialized;
    post("SYNC_COMPARISON", { value: input });
  };

  const resize = () => {
    if (!snapshot) return;
    const largest = Math.max(currentSize(), snapshot.size, 1);
    const available = Math.max(0, (group.clientWidth - 8) / 2 - 16);
    const scale = Math.min(1, available / largest);
    group.style.setProperty("--comparison-current-size", `${currentSize() * scale}px`);
    group.style.setProperty("--comparison-pinned-size", `${snapshot.size * scale}px`);
  };
  new ResizeObserver(resize).observe(group);

  const show = (value) => {
    if (!value && closing) return;
    if (closing) {
      closing.cancel();
      closing = undefined;
      close.disabled = false;
    }
    const previous = snapshot;
    snapshot = value;
    onChange?.(value);
    header.classList.toggle("has-comparison", !!value);
    current.setAttribute("aria-label", value ? `Current: ${currentLabel}` : currentLabel);
    preview.hidden = !value;
    if (previous?.previewCss !== value?.previewCss) sheet.replaceSync(value?.previewCss ?? "");
    if (previous?.svg !== value?.svg) setSvg(icon, value?.svg);
    if (!value) return;
    icon.setAttribute("aria-label", `Comparison: ${value.label}`);
    preview.classList.toggle("comparison-preview--inverted", value.inverted);
    preview.classList.toggle("comparison-preview--pause-on-hover", value.pauseOnHover);
    icon.style.setProperty("--icon-animation-space", value.previewSpace);
    resize();
  };

  close.addEventListener("click", () => {
    revision++;
    post("SET_COMPARISON", { value: null });
    const finish = () => {
      closing = undefined;
      close.disabled = false;
      show(undefined);
      (current.getClientRects().length ? current : document.getElementById("icon-options-toggle")).focus();
    };
    if (reducedMotion()) return finish();
    close.disabled = true;
    closing = preview.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.94)" }], {
      duration: 160,
      easing: "ease-out",
    });
    const animation = closing;
    animation.finished.then(() => {
      if (closing === animation) finish();
    }, (error) => {
      if (error.name !== "AbortError") console.error("Comparison close animation failed", error);
      if (closing === animation) finish();
    });
  });

  return {
    sheet,
    show,
    resize,
    sync,
    setSync: (value) => {
      syncEnabled = value;
      lastSync = undefined;
      sync();
    },
    get snapshot() { return snapshot; },
    begin: () => {
      lastSync = undefined;
      return ++revision;
    },
    commit: (request, value) => {
      if (request === revision) post("SET_COMPARISON", { value });
    },
  };
};
