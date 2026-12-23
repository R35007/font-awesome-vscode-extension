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
  ["font awesome 7 - brand", { classStyle: "fontawesome" }],
  ["font awesome 7 - regular", { classStyle: "fontawesome" }],
  ["font awesome 7 - solid", { classStyle: "fontawesome" }],
]);

const getProfile = (family = ""): FamilyProfile => PROFILES.get(family.toLowerCase()) ?? {};

const words = (name: string) => name.split(/[^a-zA-Z0-9]+/).filter(Boolean);
const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** @example "fill-account-book" = "Fill Account Book" */
export const toLabel = (name = "") => name.split(/[-_.\s]+/).filter(Boolean).map(capitalize).join(" ") || name;

/** The label stored on the icon, or the one generated from its name. */
export const getLabel = (icon: { name: string; label?: string }) => icon.label || toLabel(icon.name);

/** @example "fill-account-book" = "FillAccountBook" */
const toPascalName = (name: string) => words(name).map(capitalize).join("");

const toComponentName = (name: string, prefix = "") => {
  const pascal = prefix + toPascalName(name);
  return /^\d/.test(pascal) ? `Icon${pascal}` : pascal || "Icon";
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

const getHtml = (icon: SnippetSource) => (icon.class ? `<i class="${escapeAttribute(icon.class)}"></i>` : icon.svg ?? "");

const getReact = (icon: SnippetSource) => {
  const profile = getProfile(icon.family);
  if (icon.class && profile.classStyle === "fontawesome") return `<FontAwesomeIcon icon="${escapeAttribute(icon.class)}" />`;
  if (icon.class && profile.classStyle === "i") return `<i className="${escapeAttribute(icon.class)}" />`;
  return `<${toComponentName(icon.name, profile.prefix)} />`;
};

const getVue = (icon: SnippetSource) => {
  const profile = getProfile(icon.family);
  if (icon.class && profile.classStyle === "fontawesome") return `<font-awesome-icon icon="${escapeAttribute(icon.class)}" />`;
  if (icon.class && profile.classStyle === "i") return `<i class="${escapeAttribute(icon.class)}"></i>`;
  // Font Awesome icons without a class have no Vue component.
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

/** The snippet of the given type, or an empty string when the icon has none. A snippet stored on the icon is used as it is. */
export const getSnippet = (icon: SnippetSource, type: SnippetType): string => {
  const stored = icon[type as keyof SnippetSource];
  if (typeof stored === "string" && stored) return stored;
  switch (type) {
    case "name":
      return icon.name ?? "";
    case "svg":
      return icon.svg ?? "";
    case "class":
      return icon.class ?? "";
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
      return !!icon.class;
    case "unicode":
      return !!icon.unicode;
    case "svg":
    case "html":
    case "base64":
    case "tsx":
    case "jsx":
      // An icon without an `svg` value keeps it in its svg file, so only an empty svg counts as missing.
      return icon.svg !== "" || (type === "html" && !!icon.class);
    case "react":
      return true;
    case "vue":
      return !!icon.class || !!getProfile(icon.family).prefix;
  }
};
