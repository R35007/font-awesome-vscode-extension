/** True when the user prefers reduced motion or turned the extension's animations off (the `reduce-motion` class on the page). */
export const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("reduce-motion") ||
  document.documentElement.classList.contains("no-view-transitions");
