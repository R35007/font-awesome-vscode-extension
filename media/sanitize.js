const BLOCKED_ELEMENTS = /^(script|foreignobject|iframe|object|embed|audio|video|animate|set)$/i;

/**
 * The first svg of the markup without anything that can run code or load something, or null when there is no svg.
 * The icons come from the icon files and from the custom icon sources of the user, so the markup is never trusted.
 */
export const cleanSvg = (markup) => {
  if (typeof markup !== "string" || !markup) return null;
  const svg = new DOMParser().parseFromString(markup, "text/html").body?.querySelector("svg");
  if (!svg) return null;

  for (const element of [svg, ...svg.querySelectorAll("*")]) {
    if (element !== svg && BLOCKED_ELEMENTS.test(element.localName)) {
      element.remove();
      continue;
    }
    for (const { name, value } of [...element.attributes]) {
      const isLink = /^(xlink:)?href$/i.test(name);
      // Only links to a part of the same svg (<use href="#id">) are kept.
      if (/^on/i.test(name) || (isLink && !value.trim().startsWith("#"))) element.removeAttribute(name);
    }
  }
  return svg;
};

/** Shows the svg markup in the element. Markup without a usable svg leaves the element empty. */
export const setSvg = (element, markup) => {
  const svg = cleanSvg(markup);
  element.replaceChildren(...(svg ? [svg] : []));
};
