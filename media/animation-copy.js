import { post } from "./state.js";

const walkRules = (rules, result = []) => {
  for (const rule of rules) {
    result.push(rule);
    if (rule.cssRules) walkRules(rule.cssRules, result);
  }
  return result;
};

const normalizeSelector = (selector) => selector.replace(/["']/g, "");

const styleRule = (rules, selector) =>
  rules.find((rule) => rule.type === CSSRule.STYLE_RULE &&
    normalizeSelector(rule.selectorText) === normalizeSelector(selector));

const declarations = (style) =>
  Array.from(style, (property) => `    ${property}: ${style.getPropertyValue(property)};`).join("\n");

const variableReferences = (text) =>
  [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]);

const titleCase = (value) =>
  value.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");

export const animationCss = (id) => {
  const option = document.querySelector(`#icon-animation option[value="${CSS.escape(id)}"]`);
  if (!option || id === "none") return;

  const sheet = [...document.styleSheets].find(({ href }) => href?.endsWith("/main-css.css"));
  if (!sheet) return;

  const rules = walkRules(sheet.cssRules);
  const defaults = styleRule(rules, "html[data-icon-animation]")?.style;
  const config = styleRule(rules, `html[data-icon-animation="${id}"]`)?.style;
  if (!defaults || !config) return;

  const sourceName = config.getPropertyValue("--icon-animation-name").trim();
  const keyframes = rules.find((rule) => rule.type === CSSRule.KEYFRAMES_RULE && rule.name === sourceName);
  if (!keyframes) return;

  const keyframeRules = [...keyframes.cssRules].map((rule) =>
    `  ${rule.keyText} {\n${declarations(rule.style)}\n  }`
  ).join("\n");
  const outputName = id;
  const variables = new Map();
  for (const name of variableReferences(keyframeRules)) {
    const value = config.getPropertyValue(name).trim() || defaults.getPropertyValue(name).trim();
    if (value) variables.set(name, value);
  }

  const duration = config.getPropertyValue("--fa-animation-duration").trim();
  const timing = config.getPropertyValue("--fa-animation-timing").trim();
  const direction = config.getPropertyValue("--fa-animation-direction").trim() || "normal";
  const origin = config.getPropertyValue("--icon-animation-origin").trim() || "center";
  if (!duration || !timing) return;

  const variableLines = [...variables].map(([name, value]) => `  ${name}: ${value};`);
  const classRules = [
    ...variableLines,
    `  animation: ${outputName} ${duration} ${timing} ${direction} infinite;`,
    `  transform-origin: ${origin};`,
  ].join("\n");

  return `@keyframes ${outputName} {\n${keyframeRules}\n}\n\n.animate-${id} {\n${classRules}\n}`;
};

export const copyAnimationCss = (id) => {
  const css = animationCss(id);
  const option = document.querySelector(`#icon-animation option[value="${CSS.escape(id)}"]`);
  const label = option?.querySelector(".animation-label")?.textContent?.trim() || titleCase(id);
  post("COPY_ANIMATION", { css: css || "", label });
};
