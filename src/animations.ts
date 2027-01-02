/**
 * The animations of the dropdown and of the Animations view. They are defined in `media/animate.json`; the file the user
 * edits in the global storage of the extension is applied on top of it.
 */
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { toClassList, toLabel } from "./iconSnippets";
import { logger } from "./logger";

/** Selectors and at-rules, mapped to their declarations or nested rules. */
export interface CssRules {
  [key: string]: string | number | CssRules;
}

export interface Animation {
  id: string;
  label: string;
  className: string;
  faClass: string;
  icon: string;
  previewSpace: number;
  /** Lower case. Missing when the entry has none, so an entry of the user can keep the ones of the default it replaces. */
  categories?: string[];
  keywords?: string[];
  css: CssRules;
}

export const ANIMATIONS_FILE = "animate.json";
const DEFAULT_PREVIEW_SPACE = 1.45;
const RELOAD_DELAY_MS = 200;
const ANIMATION_ID = /^[a-z0-9][a-z0-9-]*$/;
/** Characters that would break out of a class attribute. */
const UNSAFE_CLASS = /["'`<>{}\\]/;

/** The icons of the view an animation is previewed on. */
const PREVIEW_TARGET = `:is(${[
  "html .icons-list .icon-item.selected .icon > svg",
  "html:not(.reduce-motion) .icons-list .icon-item:hover .icon > svg",
  "html .selected-icon-image svg",
].join(", ")})`;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Braces in a key or a value would end the rule early and let the rest of it apply to the whole view. */
const isRules = (value: unknown): value is CssRules =>
  isObject(value) &&
  Object.keys(value).length > 0 &&
  Object.entries(value).every(([key, item]) =>
    !/[{}]/.test(key) && (typeof item === "number" || (typeof item === "string" ? !/[{}]/.test(item) : isRules(item)))
  );

const serialize = (rules: CssRules, indent: string): string =>
  Object.entries(rules)
    .map(([key, value]) => typeof value === "object"
      ? `${indent}${key} {\n${serialize(value, `${indent}  `)}\n${indent}}`
      : `${indent}${key}: ${value};`)
    .join("\n");

/** The CSS string of an animation. */
export const toCss = (css: CssRules) => Object.entries(css).map(([key, value]) => serialize({ [key]: value }, "")).join("\n\n");

/** The parts of a selector list, ignoring the commas inside brackets and strings. */
const splitSelectors = (selectors: string) => selectors.match(/(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|\[[^\]]*\]|"[^"]*"|'[^']*'|\\.|[^,])+/g) ?? [];

/** Matches the class selectors of the animation in a CSS selector. */
const classSelector = (animation: Pick<Animation, "id" | "className">) => {
  const names = [...new Set([...toClassList(animation.className), `animate-${animation.id}`])];
  // A character such as `:` or `[` is written with a backslash in a selector.
  const escaped = names.map((name) => [...name].map((char) => /[\w-]/.test(char) ? char : `\\\\?\\${char}`).join(""));
  return new RegExp(`\\.(?:${escaped.join("|")})(?![\\w-]|\\\\)`, "g");
};

const KEYFRAMES = /^@(?:-[a-z]+-)?keyframes\s+/;
const GROUP_RULE = /^@(?:media|supports|container|layer|scope)\b/;

export const ANIMATION_SNIPPET_TYPES = ["className", "keyframeName", "keyframe", "animation"] as const;
export type AnimationSnippetType = (typeof ANIMATION_SNIPPET_TYPES)[number];
export const isAnimationSnippetType = (value: unknown): value is AnimationSnippetType =>
  typeof value === "string" && ANIMATION_SNIPPET_TYPES.some((type) => type === value);

const keyframeRules = (rules: CssRules): [string, CssRules][] =>
  Object.entries(rules).flatMap(([key, value]): [string, CssRules][] => {
    if (typeof value !== "object") return [];
    return KEYFRAMES.test(key) ? [[key, value]] : keyframeRules(value);
  });

const keyframeNames = (rules: CssRules): string[] =>
  keyframeRules(rules).map(([key]) => key.replace(KEYFRAMES, "").trim());

export const hasAnimationKeyframes = (animation: Pick<Animation, "css">) => keyframeRules(animation.css).length > 0;

export interface PreviewOptions {
  /** What the class selectors of the animation point to. */
  target?: string;
  /** Put in front of the keyframe names, so the previews of several animations do not share any. */
  keyframePrefix?: string;
  /** Whether to set `--icon-animation-space`, which makes room around the large selected icon. */
  reserveSpace?: boolean;
}

/**
 * The CSS that previews an animation in the view: its class selectors point to the previewed icons, and style rules
 * without one of them are left out so they cannot restyle the view. The keyframes are renamed for the same reason,
 * as the view has its own (e.g. `appear`).
 */
export const toPreviewCss = (
  animation: Pick<Animation, "id" | "className" | "css" | "previewSpace">,
  { target = PREVIEW_TARGET, keyframePrefix = "preview-", reserveSpace = true }: PreviewOptions = {}
): string => {
  const matcher = classSelector(animation);
  const names = [...new Set(keyframeNames(animation.css))].filter((name) => /^[\w-]+$/.test(name));
  const usedName = names.length ? new RegExp(`(?<![\\w-])(${names.join("|")})(?![\\w-])`, "g") : undefined;
  let targeted = false;

  const rename = (rules: CssRules): CssRules => Object.fromEntries(Object.entries(rules).map(([key, value]) => {
    if (typeof value === "object") return [key, rename(value)];
    const namesAnimation = /^(?:-[a-z]+-)?animation(?:-name)?$|^--/.test(key);
    return [key, usedName && namesAnimation ? String(value).replace(usedName, `${keyframePrefix}$1`) : value];
  }));

  const preview = (rules: CssRules): string[] => Object.entries(rules).flatMap(([key, value]) => {
    if (typeof value !== "object") return [];
    if (KEYFRAMES.test(key)) return [serialize({ [`@keyframes ${keyframePrefix}${key.replace(KEYFRAMES, "").trim()}`]: value }, "")];
    if (GROUP_RULE.test(key)) {
      const nested = preview(value);
      return nested.length ? [`${key} {\n${nested.join("\n")}\n}`] : [];
    }
    if (key.startsWith("@")) return [serialize({ [key]: value }, "")];
    const selectors = splitSelectors(key)
      .filter((selector) => selector.search(matcher) >= 0)
      .map((selector) => selector.trim().replace(matcher, () => target));
    if (!selectors.length) return [];
    targeted = true;
    return [serialize({ [selectors.join(", ")]: rename(value) }, "")];
  });

  const rules = preview(animation.css);
  if (!targeted) return "";
  const space = reserveSpace ? `:root { --icon-animation-space: ${animation.previewSpace}; }\n` : "";
  return `${space}@media (prefers-reduced-motion: no-preference) {\n${rules.join("\n")}\n}`;
};

export const toMcpAnimation = (animation: Animation) => ({
  id: animation.id,
  label: animation.label,
  className: animation.className || `animate-${animation.id}`,
  faClass: animation.faClass,
  categories: animation.categories ?? [],
  keywords: animation.keywords ?? [],
  css: toCss(animation.css),
  previewCss: toPreviewCss(animation, { target: "svg", keyframePrefix: "gallery-", reserveSpace: false }),
});

/** The values the Animations view puts over the ones of an animation. A missing value keeps the one of the animation. */
export interface AnimationControls {
  /** Seconds. */
  duration?: number;
  /** Seconds. */
  delay?: number;
  easing?: string;
  iterations?: string;
  direction?: string;
  /** Holds the animation still while the pointer is over the element. */
  pauseOnHover?: boolean;
}

export const TIME_LIMITS = { duration: { min: 0.1, max: 60 }, delay: { min: 0, max: 60 } };
export const CONTROL_CHOICES = {
  easing: ["linear", "ease", "ease-in", "ease-out", "ease-in-out", "cubic-bezier(0.34, 1.56, 0.64, 1)", "steps(8)"],
  iterations: ["1", "2", "3", "5", "10", "infinite"],
  direction: ["normal", "reverse", "alternate", "alternate-reverse"],
};

/** Only keeps known values, as they end up in CSS. Times outside their limits are clamped. */
export const toControls = (value: unknown): AnimationControls => {
  const source = isObject(value) ? value : {};
  const controls: AnimationControls = {};
  for (const key of ["duration", "delay"] as const) {
    const time = source[key];
    const { min, max } = TIME_LIMITS[key];
    if (typeof time === "number" && Number.isFinite(time)) controls[key] = Math.min(max, Math.max(min, time));
  }
  for (const key of ["easing", "iterations", "direction"] as const) {
    const choice = source[key];
    if (typeof choice === "string" && CONTROL_CHOICES[key].includes(choice)) controls[key] = choice;
  }
  return controls;
};

/** Entrances and exits play once. Their preview repeats, so a card is not left empty, unless the iterations are chosen. */
export const toPreviewAnimation = (animation: Animation, controls: AnimationControls = {}): Animation => {
  const once = animation.categories?.some((category) => category === "entrance" || category === "exit");
  // Repeating a scroll driven animation would leave it without a length.
  const repeat = once && !controls.iterations && !JSON.stringify(animation.css).includes("animation-timeline");
  return { ...animation, css: applyControls(animation.css, repeat ? { ...controls, iterations: "infinite" } : controls) };
};

/** The animation choice of the Icons view that follows the selected card of the Animations view. */
export const SYNCED_ANIMATION = "@sync";

const ANIMATION_DECLARATION = /^(?:-[a-z]+-)?animation(?:-name)?$/;
const TIMING_FUNCTION = "animation-timing-function";
const PLAY_STATE = "animation-play-state";

/**
 * The CSS of an animation with the controls applied. They are added as longhand properties after the declaration of the
 * animation, so its shorthand does not have to be taken apart.
 */
export const applyControls = (css: CssRules, { duration, delay, easing, iterations, direction }: AnimationControls): CssRules => {
  const overrides = [
    ["animation-duration", duration === undefined ? undefined : `${duration}s`],
    ["animation-delay", delay === undefined ? undefined : `${delay}s`],
    [TIMING_FUNCTION, easing],
    ["animation-iteration-count", iterations],
    ["animation-direction", direction],
  ].filter((entry): entry is [string, string] => entry[1] !== undefined);
  if (!overrides.length) return css;

  const apply = (rules: CssRules, inKeyframes: boolean): CssRules => {
    const result: CssRules = {};
    for (const [key, value] of Object.entries(rules)) {
      if (typeof value !== "object") {
        // The easing of a keyframe would win over the chosen one.
        if (!(easing && inKeyframes && key === TIMING_FUNCTION)) result[key] = value;
        continue;
      }
      const keyframes = KEYFRAMES.test(key);
      const nested = apply(value, inKeyframes || keyframes);
      if (keyframes || Object.keys(nested).length) result[key] = nested;
    }
    const declaration = Object.keys(result).find((key) => ANIMATION_DECLARATION.test(key));
    if (inKeyframes || !declaration) return result;
    const important = /!\s*important/i.test(String(result[declaration])) ? " !important" : "";
    for (const [property, value] of overrides) {
      // Deleted first, so it moves behind the shorthand.
      delete result[property];
      result[property] = `${value}${important}`;
    }
    return result;
  };
  return apply(css, false);
};

/** Adds a `:hover` rule behind each rule that animates, which holds the animation still under the pointer. */
const addHoverPause = (animation: Pick<Animation, "id" | "className">, css: CssRules): CssRules => {
  const matcher = classSelector(animation);
  const add = (rules: CssRules): CssRules => Object.fromEntries(Object.entries(rules).flatMap(([key, value]): [string, CssRules[string]][] => {
    if (typeof value !== "object" || KEYFRAMES.test(key)) return [[key, value]];
    if (GROUP_RULE.test(key)) return [[key, add(value)]];
    const declaration = Object.keys(value).find((name) => ANIMATION_DECLARATION.test(name));
    // A rule that only animates on hover would never move.
    const selectors = declaration
      ? splitSelectors(key).filter((selector) => !selector.includes(":hover") && selector.search(matcher) >= 0)
      : [];
    if (!declaration || !selectors.length) return [[key, value]];
    const important = /!\s*important/i.test(String(value[declaration])) ? " !important" : "";
    const hovered = selectors.map((selector) => selector.trim().replace(matcher, "$&:hover")).join(", ");
    return [[key, value], [hovered, { [PLAY_STATE]: `paused${important}` }]];
  }));
  return add(css);
};

/** The CSS of an animation as the controls of the Animations view ask for it. */
export const controlledCss = (animation: Pick<Animation, "id" | "className" | "css">, controls: AnimationControls): CssRules => {
  const css = applyControls(animation.css, controls);
  return controls.pauseOnHover ? addHoverPause(animation, css) : css;
};

export const getAnimationSnippet = (animation: Animation, type: AnimationSnippetType, controls: AnimationControls = {}): string | undefined => {
  if (type === "className") return [animation.faClass, animation.className || `animate-${animation.id}`].filter(Boolean).join(" ");
  const css = controlledCss(animation, controls);
  if (type === "animation") return toCss(css);
  const rules = keyframeRules(css);
  if (!rules.length) return undefined;
  return type === "keyframeName"
    ? rules.map(([key]) => key.replace(KEYFRAMES, "").trim()).join(", ")
    : rules.map(([key, value]) => toCss({ [key]: value })).join("\n\n");
};

export const animationSnippetDescription = (type: AnimationSnippetType) => ({
  className: "animation class name",
  keyframeName: "animation keyframe name",
  keyframe: "animation keyframe",
  animation: "animation CSS",
})[type];

/** Where a top level key is in a JSON text, or -1. */
export const findKeyOffset = (text: string, key: string) => {
  const token = /"(?:[^"\\]|\\.)*"|[{}[\]]/g;
  let depth = 0;
  for (let match = token.exec(text); match; match = token.exec(text)) {
    const [value] = match;
    if (value === "{" || value === "[") depth++;
    else if (value === "}" || value === "]") depth--;
    else if (depth === 1 && value === JSON.stringify(key) && /^\s*:/.test(text.slice(token.lastIndex))) return match.index;
  }
  return -1;
};

export const copyAnimationSnippet = async (animation: Animation | undefined, type: AnimationSnippetType, controls: AnimationControls = {}) => {
  if (!animation) {
    vscode.window.showWarningMessage("This animation is no longer available.");
    return false;
  }
  const description = animationSnippetDescription(type);
  const snippet = getAnimationSnippet(animation, type, controls);
  if (snippet === undefined) {
    vscode.window.showWarningMessage(`${animation.label} has no keyframes.`);
    return false;
  }
  try {
    await vscode.env.clipboard.writeText(snippet);
    vscode.window.showInformationMessage(`${animation.label} ${description} copied to clipboard 📋`);
    return true;
  } catch (error) {
    logger.error(`Could not copy the ${description}`, error);
    vscode.window.showErrorMessage(`Could not copy the ${description}: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
};

export const copyAnimationCss = (animation: Animation | undefined, controls: AnimationControls = {}) =>
  copyAnimationSnippet(animation, "animation", controls);

const toClassValue = (value: unknown) => {
  if (value === undefined) return "";
  if (typeof value !== "string" || UNSAFE_CLASS.test(value)) return undefined;
  return toClassList(value).join(" ");
};

/** Reads the content of an animations file. A bad entry is left out and reported; throws when the content is not an object. */
export const parseAnimations = (text: string): { animations: Animation[]; problems: string[]; hidden: string[] } => {
  const parsed: unknown = JSON.parse(text);
  if (!isObject(parsed)) throw new Error("expected an object with one entry per animation");

  const animations: Animation[] = [];
  const hidden: string[] = [];
  const problems: string[] = [];
  for (const [id, entry] of Object.entries(parsed)) {
    if (id === "$schema") continue;
    const skip = (reason: string) => problems.push(`"${id}" was skipped: ${reason}`);
    if (!ANIMATION_ID.test(id) || id === "none") {
      skip('an id has lower case letters, digits and "-" only, and cannot be "none"');
      continue;
    }
    if (isObject(entry) && entry.hidden === true) {
      hidden.push(id);
      continue;
    }
    if (!isObject(entry) || !isRules(entry.css) || !Object.values(entry.css).every((rule) => typeof rule === "object")) {
      skip('"css" must map selectors and at-rules to their declarations, without braces');
      continue;
    }
    const className = toClassValue(entry.className);
    const faClass = toClassValue(entry.faClass);
    if (className === undefined || faClass === undefined) {
      skip('"className" and "faClass" must be class names');
      continue;
    }
    const icon = typeof entry.icon === "string" ? entry.icon.trim() : "";
    const { previewSpace } = entry;
    const animation: Animation = {
      id,
      label: (typeof entry.label === "string" && entry.label.trim()) || toLabel(id),
      className,
      faClass,
      icon: /^<svg[\s>][\s\S]*<\/svg>$/i.test(icon) ? icon : "",
      previewSpace: typeof previewSpace === "number" && previewSpace >= 1 ? previewSpace : DEFAULT_PREVIEW_SPACE,
      css: entry.css,
    };
    const { categories } = entry;
    if (Array.isArray(categories)) {
      animation.categories = [...new Set(categories.filter((value): value is string => typeof value === "string").map((value) => value.trim().toLowerCase()).filter(Boolean))];
    } else if (categories !== undefined) problems.push(`"${id}" has no usable "categories": it must be a list of names`);
    if (Array.isArray(entry.keywords)) {
      animation.keywords = [...new Set(entry.keywords.filter((value): value is string => typeof value === "string").map((value) => value.trim().toLowerCase()).filter(Boolean))];
      if (entry.keywords.some((value) => typeof value !== "string" || !value.trim())) problems.push(`"${id}" has unusable "keywords": each keyword must be a nonempty string`);
    } else if (entry.keywords !== undefined) problems.push(`"${id}" has no usable "keywords": it must be a list of words`);
    if (entry.icon && !animation.icon) problems.push(`"${id}" has no usable "icon": it must be an inline <svg>...</svg>`);
    if (!toPreviewCss(animation)) {
      const targets = [...toClassList(className), ...(className ? [] : [`animate-${id}`])].map((name) => `.${name}`).join(" or ");
      problems.push(`"${id}" cannot be previewed: no selector of its "css" targets ${targets}`);
    }
    animations.push(animation);
  }
  return { animations, problems, hidden };
};

/**
 * The animations of the user on top of the defaults: theirs come first, in their order, and replace or hide the default
 * of the same id. Every other default follows, so new ones show up without touching the file of the user. One that
 * replaces a default without saying its categories or keywords keeps those of the default.
 */
export const mergeAnimations = (defaults: Animation[], own?: { animations: Animation[]; hidden: string[] }) => {
  if (!own) return defaults;
  const replaced = new Set([...own.animations.map(({ id }) => id), ...own.hidden]);
  const byId = new Map(defaults.map((animation) => [animation.id, animation]));
  return [
    ...own.animations.map((animation) => ({
      ...animation,
      categories: animation.categories ?? byId.get(animation.id)?.categories,
      keywords: animation.keywords ?? byId.get(animation.id)?.keywords,
    })),
    ...defaults.filter(({ id }) => !replaced.has(id)),
  ];
};

/** Adds missing entries and metadata without replacing customizations. */
export const addMissingDefaults = (text: string, defaults: unknown) => {
  const own: unknown = JSON.parse(text);
  if (!isObject(own) || !isObject(defaults)) throw new Error("expected an object with one entry per animation");
  for (const [id, entry] of Object.entries(own)) {
    const fallback = defaults[id];
    if (!isObject(entry) || entry.hidden === true || !isObject(fallback)) continue;
    const missing = ["categories", "keywords"].filter((key) =>
      !Object.prototype.hasOwnProperty.call(entry, key) && Array.isArray(fallback[key]));
    if (!missing.length) continue;
    const offset = findKeyOffset(text, id);
    if (offset < 0) throw new Error(`Could not locate animation "${id}"`);
    const start = text.indexOf("{", offset) + 1;
    const indent = text.slice(text.lastIndexOf("\n", offset) + 1, offset).match(/^\s*/)?.[0] ?? "";
    const properties = missing.map((key) => `${indent}  ${JSON.stringify(key)}: ${JSON.stringify(fallback[key])}`).join(",\n");
    text = `${text.slice(0, start)}\n${properties}${Object.keys(entry).length ? "," : ""}${text.slice(start)}`;
  }
  const entries = Object.entries(defaults).filter(([id]) => !Object.prototype.hasOwnProperty.call(own, id));
  if (!entries.length) return text;
  const head = text.slice(0, text.lastIndexOf("}")).trimEnd();
  const added = entries.map(([id, entry]) => `  ${JSON.stringify(id)}: ${JSON.stringify(entry, null, 2).replace(/\n/g, "\n  ")}`).join(",\n");
  return `${head}${head.endsWith("{") ? "" : ","}\n${added}\n}\n`;
};

export class AnimationStore implements vscode.Disposable {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  /** Fires after the animations were read again. */
  public readonly onDidChange = this._onDidChange.event;
  private readonly _userFile: string;
  private _items: Animation[] = [];
  private _timer?: NodeJS.Timeout;
  private _watchers: vscode.FileSystemWatcher[] = [];

  constructor(private readonly _defaultsFile: string, private readonly _storageFolder: vscode.Uri) {
    this._userFile = path.join(_storageFolder.fsPath, ANIMATIONS_FILE);
    this.read();
  }

  public get items() {
    return this._items;
  }

  public get(id: string) {
    return this._items.find((animation) => animation.id === id);
  }

  /** Reloads when the defaults or the file of the user are saved, created or deleted. */
  public watch() {
    try {
      // The folder has to exist to be watched.
      fs.mkdirSync(this._storageFolder.fsPath, { recursive: true });
      const schedule = () => {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.reload(), RELOAD_DELAY_MS);
      };
      this._watchers = [this._userFile, this._defaultsFile].map((file) => {
        const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), path.basename(file)));
        watcher.onDidCreate(schedule);
        watcher.onDidChange(schedule);
        watcher.onDidDelete(schedule);
        return watcher;
      });
    } catch (error) {
      logger.error("Could not watch the animations files", error);
    }
  }

  public reload() {
    this.read();
    this._onDidChange.fire();
  }

  /** Opens the file of the user, which starts as a copy of the defaults, at the animation with the given id. */
  public async edit(id?: string) {
    try {
      if (!fs.existsSync(this._userFile)) {
        await fs.promises.mkdir(this._storageFolder.fsPath, { recursive: true });
        await fs.promises.copyFile(this._defaultsFile, this._userFile);
      }
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(this._userFile));
      try {
        await this.addDefaults(document);
      } catch (error) {
        logger.error("Could not add missing default animations", error);
        vscode.window.showErrorMessage(`Could not add missing default animations: ${error instanceof Error ? error.message : String(error)}. Check the file and try again.`);
      }
      const offset = id ? findKeyOffset(document.getText(), id) : -1;
      const position = offset < 0 ? undefined : document.positionAt(offset);
      await vscode.window.showTextDocument(document, { preview: false, selection: position && new vscode.Range(position, position) });
    } catch (error) {
      logger.error("Could not open the animations file", error);
      vscode.window.showErrorMessage(`Could not open the animations file: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  public async reset() {
    if (!fs.existsSync(this._userFile)) {
      vscode.window.showInformationMessage("The default animations are already in use.");
      return;
    }
    const reset = "Reset";
    const choice = await vscode.window.showWarningMessage("Reset the animations to the defaults? Your animate.json and the animations you added to it are deleted.", { modal: true }, reset);
    if (choice !== reset) return;
    try {
      await fs.promises.rm(this._userFile, { force: true });
      this.reload();
    } catch (error) {
      logger.error("Could not reset the animations", error);
      vscode.window.showErrorMessage(`Could not reset the animations: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  public dispose() {
    clearTimeout(this._timer);
    for (const watcher of this._watchers) watcher.dispose();
    this._onDidChange.dispose();
  }

  /** Adds defaults missing from the open document as an unsaved edit. */
  private async addDefaults(document: vscode.TextDocument) {
    const defaults: unknown = JSON.parse(await fs.promises.readFile(this._defaultsFile, "utf8"));
    const text = document.getText();
    const source = document.isDirty ? text : await fs.promises.readFile(this._userFile, "utf8");
    const updated = addMissingDefaults(source, defaults);
    if (updated === text) return;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), updated);
    if (!await vscode.workspace.applyEdit(edit)) throw new Error("The document could not be updated");
  }

  /** Keeps the current animations when a file cannot be read. */
  private read() {
    const defaults = this.parse(this._defaultsFile);
    const hasOwn = fs.existsSync(this._userFile);
    const own = hasOwn ? this.parse(this._userFile) : undefined;
    if (this._items.length && (!defaults || (hasOwn && !own))) return;
    this._items = mergeAnimations(defaults?.animations ?? [], own);
  }

  private parse(file: string) {
    try {
      const result = parseAnimations(fs.readFileSync(file, "utf8"));
      const { problems } = result;
      for (const problem of problems) logger.warn(`${file}: ${problem}`);
      if (problems.length) this.warn(problems.length === 1 ? problems[0] : `${problems.length} animations have problems.`);
      return result;
    } catch (error) {
      logger.error(`Could not read ${file}`, error);
      this.warn(`animate.json could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  private warn(message: string) {
    vscode.window.showWarningMessage(message, "Open File", "Show Log").then((choice) => {
      if (choice === "Open File") return this.edit();
      if (choice === "Show Log") logger.show();
      return undefined;
    });
  }
}
