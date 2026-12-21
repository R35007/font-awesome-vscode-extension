const SWITCH_INTERVAL = 750;
const FADE_OUT = 150;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let stop = null;

/**
 * Shows the loader and swaps its icons at random every second with a view transition (the visible icon carries `view-transition-name: loader-icon` in the CSS).
 * Calling it while the loader is already running does nothing. Returns a function that hides the loader.
 */
export const startLoader = () => {
  const loader = document.getElementById("loader");
  if (!loader) return () => {};
  if (stop) return stopLoader;

  const main = document.querySelector("main");
  main?.setAttribute("inert", "");
  loader.hidden = false;

  const icons = [...loader.querySelectorAll(".loader-icon")];
  let current = icons.find((icon) => !icon.hidden) ?? icons[0];
  let transition = null;

  const swap = (next) => {
    current.hidden = true;
    next.hidden = false;
    current = next;
  };

  const switchIcon = () => {
    if (icons.length < 2) return;
    const others = icons.filter((icon) => icon !== current);
    const next = others[Math.floor(Math.random() * others.length)];
    if (!("startViewTransition" in document) || reducedMotion()) return swap(next);

    transition?.skipTransition();
    transition = document.startViewTransition(() => swap(next));
    transition.finished.catch(() => {});
  };

  const timer = setInterval(switchIcon, SWITCH_INTERVAL);

  stop = () => {
    stop = null;
    clearInterval(timer);
    transition?.skipTransition();
    main?.removeAttribute("inert");
    const hide = () => {
      // A loader that was started again in the meantime stays visible.
      if (!stop) loader.hidden = true;
    };
    if (reducedMotion()) return hide();
    loader.animate({ opacity: [1, 0] }, { duration: FADE_OUT }).finished.then(hide, hide);
  };
  return stopLoader;
};

export const stopLoader = () => stop?.();
