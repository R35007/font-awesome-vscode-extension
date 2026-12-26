/**
 * Builds the snippets of an icon from the few values stored in the icon files.
 * This file must stay free of `vscode` and `fs` imports: it is used by the extension, the MCP server and (compiled to `media/generated/snippets.js`) the webview.
 */

export const SNIPPET_TYPES = ["svg", "name", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"] as const;
export type SnippetType = (typeof SNIPPET_TYPES)[number];

/** The values of an icon the snippets are built from. Any snippet that is stored on the icon wins over the generated one. */
export interface SnippetSource {
  name: string;
  family?: string;
  /** The snippets that are built from the svg need it to be loaded first; an icon that has not loaded it yet counts as having one. */
  svg?: string;
  class?: string;
  unicode?: string;
  label?: string;
  html?: string;
  react?: string;
  vue?: string;
  tsx?: string;
  jsx?: string;
  base64?: string;
}

interface FamilyProfile {
  /** The prefix of the component name, e.g. `Ai` gives `<AiFillAccountBook />`. */
  prefix?: string;
  /** How the icon is used in React and Vue when it has a CSS class. Without it the component is used. */
  classStyle?: "fontawesome" | "i";
  /** The Font Awesome style of the family (`solid` gives `fa-solid fa-<name>`), used when an icon has no CSS class of its own. */
  faStyle?: string;
  /** The prefix of the component name of the tsx and jsx snippets of an icon with a CSS class. */
  classComponentPrefix?: string;
}

const REACT_ICONS_PREFIXES: Record<string, string> = {
  "ant-design": "Ai",
  bootstrap: "Bs",
  boxicons: "Bi",
  circum: "Ci",
  "css-gg": "Cg",
  devicons: "Di",
  feather: "Fi",
  "flat-color": "Fc",
  "font-awesome-5": "Fa",
  "font-awesome-6": "Fa",
  "game-icons": "Gi",
  "github-octicons": "Go",
  grommet: "Gr",
  "heroicons-2": "Hi",
  heroicons: "Hi",
  icomoon: "Im",
  "ionicons-4": "Io",
  "ionicons-5": "Io",
  "line-awesome": "Lia",
  lucide: "Lu",
  "material-design": "Md",
  phosphor: "Pi",
  radix: "Rx",
  remix: "Ri",
  "simple-icons": "Si",
  "simple-line": "Sl",
  tabler: "Tb",
  themify: "Tfi",
  typicons: "Ti",
  vscode: "Vsc",
  weather: "Wi",
};

/** Families that are not listed here get plain `<PascalName />` components. */
const PROFILES = new Map<string, FamilyProfile>([
  ...Object.entries(REACT_ICONS_PREFIXES).map(([family, prefix]): [string, FamilyProfile] => [family, { prefix }]),
  ["bootstrap", { prefix: "Bs", classStyle: "i", classComponentPrefix: "Icon" }],
  ["font awesome 7 - brand", { classStyle: "fontawesome", faStyle: "brands" }],
  ["font awesome 7 - regular", { classStyle: "fontawesome", faStyle: "regular" }],
  ["font awesome 7 - solid", { classStyle: "fontawesome", faStyle: "solid" }],
  ["font awesome 6 - light", { classStyle: "fontawesome", faStyle: "light" }],
]);

const getProfile = (family = ""): FamilyProfile => PROFILES.get(family.toLowerCase()) ?? {};

/** Letters of any script are kept, so an icon named in Japanese or Arabic does not collapse into the same component name as every other one. */
const words = (name: string) => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const capitalize = (word: string) => {
  const [first = ""] = word;
  return first.toUpperCase() + word.slice(first.length);
};

/** @example "fill-account-book" = "Fill Account Book" */
export const toLabel = (name = "") => name.split(/[-_.\s]+/).filter(Boolean).map(capitalize).join(" ") || name;

/** The label stored on the icon, or the one generated from its name. */
export const getLabel = (icon: { name: string; label?: string }) => icon.label || toLabel(icon.name);

/** @example "fill-account-book" = "FillAccountBook" */
const toPascalName = (name: string) => words(name).map(capitalize).join("");

/** A component name cannot start with a digit, so such a name gets `Icon` in front of it. */
const toComponentName = (name: string, prefix = "") => {
  const pascal = prefix + toPascalName(name);
  return /^\P{L}/u.test(pascal) ? `Icon${pascal}` : pascal || "Icon";
};

/** The component of a `<Name />` react snippet, if it is one. */
const getReactComponent = (icon: SnippetSource) => /^<([A-Za-z_$][\w$]*)\s*\/>$/.exec(icon.react ?? "")?.[1];

const getComponentName = (icon: SnippetSource) => {
  const stored = getReactComponent(icon);
  if (stored) return stored;
  const profile = getProfile(icon.family);
  return toComponentName(icon.name, icon.class ? profile.classComponentPrefix : profile.prefix);
};

const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
};

const escapeAttribute = (value: string) => value.replace(/"/g, "&quot;");

/** The CSS class of the icon: the one stored on it, or `fa-<style> fa-<name>` for an icon of a Font Awesome family. */
const getClass = (icon: SnippetSource) => {
  if (icon.class) return icon.class;
  const { faStyle } = getProfile(icon.family);
  return faStyle && /^[a-z0-9-]+$/.test(icon.name) ? `fa-${faStyle} fa-${icon.name}` : "";
};

const getHtml = (icon: SnippetSource) => {
  const iconClass = getClass(icon);
  return iconClass ? `<i class="${escapeAttribute(iconClass)}"></i>` : icon.svg ?? "";
};

/** `<FontAwesomeIcon icon="fa-solid fa-heart" />` takes the class as a string; the icon has to be added to the library (`library.add`) first. */
const getReact = (icon: SnippetSource) => {
  const profile = getProfile(icon.family);
  const iconClass = getClass(icon);
  if (iconClass && profile.classStyle === "fontawesome") return `<FontAwesomeIcon icon="${escapeAttribute(iconClass)}" />`;
  if (iconClass && profile.classStyle === "i") return `<i className="${escapeAttribute(iconClass)}" />`;
  return `<${toComponentName(icon.name, profile.prefix)} />`;
};

const getVue = (icon: SnippetSource) => {
  const profile = getProfile(icon.family);
  const iconClass = getClass(icon);
  if (iconClass && profile.classStyle === "fontawesome") return `<font-awesome-icon icon="${escapeAttribute(iconClass)}" />`;
  if (iconClass && profile.classStyle === "i") return `<i class="${escapeAttribute(iconClass)}"></i>`;
  // Icons without a class have no Vue component unless the family has a component prefix.
  return profile.prefix ? `<${toComponentName(icon.name, profile.prefix)} />` : "";
};

const toCamelCase = (name: string) => name.replace(/[-:]+([a-zA-Z0-9])/g, (_, char: string) => char.toUpperCase());

const toJsxAttributeName = (name: string) => {
  if (name === "class") return "className";
  if (name === "for") return "htmlFor";
  if (/^(data|aria)-/.test(name)) return name;
  return /[-:]/.test(name) ? toCamelCase(name) : name;
};

const toStyleObject = (style: string) => {
  const declarations = style
    .split(";")
    .map((declaration) => declaration.split(/:(.*)/s))
    .filter(([property, value]) => property?.trim() && value?.trim())
    .map(([property, value]) => `${toCamelCase(property.trim())}: ${JSON.stringify(value.trim())}`);
  return `{{ ${declarations.join(", ")} }}`;
};

const TAG = /<([a-zA-Z][^\s/>]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;

/** Turns SVG markup into JSX: React attribute names, style objects, self-closing empty elements and no comments. */
const toJsx = (svg: string) =>
  svg
    .replace(/<\?xml[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!--[\s\S]*?-->/gi, "")
    .trim()
    .replace(TAG, (_match, tag: string, attributes: string, selfClosing: string) => {
      const converted = attributes.replace(ATTRIBUTE, (_attribute, name: string, double?: string, single?: string) => {
        const value = double ?? single;
        const jsxName = toJsxAttributeName(name);
        if (value === undefined) return jsxName;
        return jsxName === "style" ? `style=${toStyleObject(value)}` : `${jsxName}="${value}"`;
      });
      return `<${tag}${converted}${selfClosing}>`;
    })
    .replace(/<([a-zA-Z][^\s/>]*)((?:\s[^>]*)?)><\/\1>/g, "<$1$2 />")
    .replace("<svg", "<svg {...props}");

const getJsx = (icon: SnippetSource) =>
  `export function ${getComponentName(icon)}(props) {\n  return (\n    ${toJsx(icon.svg ?? "")}\n  );\n}`;

const getTsx = (icon: SnippetSource) =>
  `import type { SVGProps } from "react";\n\nexport function ${getComponentName(icon)}(props: SVGProps<SVGSVGElement>) {\n  return (\n    ${toJsx(icon.svg ?? "")}\n  );\n}`;

/** The Font Awesome animations (7.3+): the id, the label, the CSS classes and the solid icon that stands for it in the picker. */
export const ANIMATIONS = [
  { id: "none", label: "No Animation", class: "", icon: "ban" },
  { id: "beat", label: "Beat", class: "fa-beat", icon: "heart" },
  { id: "beat-fade", label: "Beat Fade", class: "fa-beat-fade", icon: "heart-half-fill", family: "phosphor" },
  { id: "fade", label: "Fade", class: "fa-fade", icon: "sliders" },
  { id: "bounce", label: "Bounce", class: "fa-bounce", icon: "circle" },
  { id: "flip", label: "Flip", class: "fa-flip", icon: "flip-horizontal-fill", family: "phosphor" },
  { id: "flip-360", label: "Flip 360", class: "fa-flip-360", icon: "flip-horizontal-fill", family: "phosphor" },
  { id: "shake", label: "Shake", class: "fa-shake", icon: "bell" },
  { id: "spin", label: "Spin", class: "fa-spin", icon: "rotate-right" },
  { id: "spin-reverse", label: "Spin Reverse", class: "fa-spin fa-spin-reverse", icon: "rotate-left" },
  { id: "spin-pulse", label: "Spin Pulse", class: "fa-spin-pulse", icon: "spinner" },
  { id: "spin-snap", label: "Spin Snap", class: "fa-spin-snap", icon: "arrows-rotate" },
  { id: "spin-snap-4", label: "Spin Snap 4", class: "fa-spin-snap-4", icon: "arrows-spin" },
  { id: "spin-snap-8", label: "Spin Snap 8", class: "fa-spin-snap-8", icon: "sun" },
  { id: "buzz", label: "Buzz", class: "fa-buzz", icon: "waveform-bold", family: "phosphor" },
  { id: "float", label: "Float", class: "fa-float", icon: "feather-pointed" },
  { id: "jello", label: "Jello", class: "fa-jello", icon: "cube" },
  { id: "swing", label: "Swing", class: "fa-swing", icon: "ruler-triangle" },
  { id: "wag", label: "Wag", class: "fa-wag", icon: "hand-point-up" },
] as const;

export type AnimationId = (typeof ANIMATIONS)[number]["id"];

/** The animation classes of an icon of a Font Awesome family; empty for any other icon or when there is no animation. */
export const getAnimationClass = (family: string | undefined, animation: string | undefined): string =>
  getProfile(family).faStyle ? ANIMATIONS.find(({ id }) => id === animation)?.class ?? "" : "";

/** Adds the animation classes to a class, html, react or vue snippet. Other snippets are left as they are. */
const addAnimation = (snippet: string, type: SnippetType, animationClass: string) => {
  if (!snippet || !animationClass) return snippet;
  if (type === "class") return `${snippet} ${animationClass}`;
  if (type !== "html" && type !== "react" && type !== "vue") return snippet;
  const attribute = type === "react" ? "className" : "class";
  const existing = /(\s(?:class|className)=")([^"]*)"/;
  if (existing.test(snippet)) return snippet.replace(existing, (_match, start: string, value: string) => `${start}${value} ${animationClass}"`);
  return type === "html" || !snippet.endsWith(" />") ? snippet : `${snippet.slice(0, -3)} ${attribute}="${animationClass}" />`;
};

/**
 * The snippet of the given type, or an empty string when the icon has none. A snippet stored on the icon is used as it is.
 * An icon of a Font Awesome family gets the classes of the `animation` in its class, html, react and vue snippets.
 */
export const getSnippet = (icon: SnippetSource, type: SnippetType, animation?: string): string =>
  addAnimation(buildSnippet(icon, type), type, getAnimationClass(icon.family, animation));

const buildSnippet = (icon: SnippetSource, type: SnippetType): string => {
  const stored = icon[type as keyof SnippetSource];
  if (typeof stored === "string" && stored) return stored;
  switch (type) {
    case "name":
      return icon.name ?? "";
    case "svg":
      return icon.svg ?? "";
    case "class":
      return getClass(icon);
    case "unicode":
      return icon.unicode ?? "";
    case "html":
      return getHtml(icon);
    case "base64":
      return icon.svg ? `data:image/svg+xml;base64,${toBase64(icon.svg)}` : "";
    case "react":
      return getReact(icon);
    case "vue":
      return getVue(icon);
    case "jsx":
      return icon.svg ? getJsx(icon) : "";
    case "tsx":
      return icon.svg ? getTsx(icon) : "";
  }
};

/** Whether the icon offers the snippet type, without building the snippet. */
export const hasSnippet = (icon: SnippetSource, type: SnippetType): boolean => {
  const stored = icon[type as keyof SnippetSource];
  if (typeof stored === "string" && stored) return true;
  switch (type) {
    case "name":
      return !!icon.name;
    case "class":
      return !!getClass(icon);
    case "unicode":
      return !!icon.unicode;
    case "svg":
    case "html":
    case "base64":
    case "tsx":
    case "jsx":
      // An icon without an `svg` value keeps it in its svg file, so only an empty svg counts as missing.
      return icon.svg !== "" || (type === "html" && !!getClass(icon));
    case "react":
      return true;
    case "vue":
      return !!getClass(icon) || !!getProfile(icon.family).prefix;
  }
};
