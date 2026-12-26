/**
 * The animations of the dropdown. They are defined in `media/animate.json`; once the user edits them, their own copy
 * in the global storage of the extension is used instead.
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

const keyframeNames = (rules: CssRules): string[] =>
  Object.entries(rules).flatMap(([key, value]) => {
    if (KEYFRAMES.test(key)) return [key.replace(KEYFRAMES, "").trim()];
    return typeof value === "object" ? keyframeNames(value) : [];
  });

/**
 * The CSS that previews an animation in the view: its class selectors point to the previewed icons, and style rules
 * without one of them are left out so they cannot restyle the view. The keyframes are renamed for the same reason,
 * as the view has its own (e.g. `appear`).
 */
export const toPreviewCss = (animation: Pick<Animation, "id" | "className" | "css" | "previewSpace">): string => {
  const matcher = classSelector(animation);
  const names = [...new Set(keyframeNames(animation.css))].filter((name) => /^[\w-]+$/.test(name));
  const usedName = names.length ? new RegExp(`(?<![\\w-])(${names.join("|")})(?![\\w-])`, "g") : undefined;
  let targeted = false;

  const rename = (rules: CssRules): CssRules => Object.fromEntries(Object.entries(rules).map(([key, value]) => {
    if (typeof value === "object") return [key, rename(value)];
    const namesAnimation = /^(?:-[a-z]+-)?animation(?:-name)?$|^--/.test(key);
    return [key, usedName && namesAnimation ? String(value).replace(usedName, "preview-$1") : value];
  }));

  const preview = (rules: CssRules): string[] => Object.entries(rules).flatMap(([key, value]) => {
    if (typeof value !== "object") return [];
    if (KEYFRAMES.test(key)) return [serialize({ [`@keyframes preview-${key.replace(KEYFRAMES, "").trim()}`]: value }, "")];
    if (GROUP_RULE.test(key)) {
      const nested = preview(value);
      return nested.length ? [`${key} {\n${nested.join("\n")}\n}`] : [];
    }
    if (key.startsWith("@")) return [serialize({ [key]: value }, "")];
    const selectors = splitSelectors(key)
      .filter((selector) => selector.search(matcher) >= 0)
      .map((selector) => selector.trim().replace(matcher, () => PREVIEW_TARGET));
    if (!selectors.length) return [];
    targeted = true;
    return [serialize({ [selectors.join(", ")]: rename(value) }, "")];
  });

  const rules = preview(animation.css);
  if (!targeted) return "";
  return `:root { --icon-animation-space: ${animation.previewSpace}; }\n@media (prefers-reduced-motion: no-preference) {\n${rules.join("\n")}\n}`;
};

const toClassValue = (value: unknown) => {
  if (value === undefined) return "";
  if (typeof value !== "string" || UNSAFE_CLASS.test(value)) return undefined;
  return toClassList(value).join(" ");
};

/** Reads the content of an animations file. A bad entry is left out and reported; throws when the content is not an object. */
export const parseAnimations = (text: string): { animations: Animation[]; problems: string[] } => {
  const parsed: unknown = JSON.parse(text);
  if (!isObject(parsed)) throw new Error("expected an object with one entry per animation");

  const animations: Animation[] = [];
  const problems: string[] = [];
  for (const [id, entry] of Object.entries(parsed)) {
    if (id === "$schema") continue;
    const skip = (reason: string) => problems.push(`"${id}" was skipped: ${reason}`);
    if (!ANIMATION_ID.test(id) || id === "none") {
      skip('an id has lower case letters, digits and "-" only, and cannot be "none"');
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
    if (entry.icon && !animation.icon) problems.push(`"${id}" has no usable "icon": it must be an inline <svg>...</svg>`);
    if (!toPreviewCss(animation)) {
      const targets = [...toClassList(className), ...(className ? [] : [`animate-${id}`])].map((name) => `.${name}`).join(" or ");
      problems.push(`"${id}" cannot be previewed: no selector of its "css" targets ${targets}`);
    }
    animations.push(animation);
  }
  return { animations, problems };
};

export class AnimationStore implements vscode.Disposable {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  /** Fires after the animations were read again. */
  public readonly onDidChange = this._onDidChange.event;
  private readonly _userFile: string;
  private _items: Animation[] = [];
  private _timer?: NodeJS.Timeout;
  private _watcher?: vscode.FileSystemWatcher;

  constructor(private readonly _defaultsFile: string, private readonly _storageFolder: vscode.Uri) {
    this._userFile = path.join(_storageFolder.fsPath, ANIMATIONS_FILE);
    // The defaults stay in use when the file of the user cannot be read.
    this.read(_defaultsFile);
    if (fs.existsSync(this._userFile)) this.read(this._userFile);
  }

  public get items() {
    return this._items;
  }

  public get(id: string) {
    return this._items.find((animation) => animation.id === id);
  }

  /** Reloads when the file of the user is saved, created or deleted. */
  public watch() {
    try {
      // The folder has to exist to be watched.
      fs.mkdirSync(this._storageFolder.fsPath, { recursive: true });
      this._watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(this._storageFolder, ANIMATIONS_FILE));
      const schedule = () => {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.reload(), RELOAD_DELAY_MS);
      };
      this._watcher.onDidCreate(schedule);
      this._watcher.onDidChange(schedule);
      this._watcher.onDidDelete(schedule);
    } catch (error) {
      logger.error("Could not watch the animations file", error);
    }
  }

  public reload() {
    this.read(fs.existsSync(this._userFile) ? this._userFile : this._defaultsFile);
    this._onDidChange.fire();
  }

  /** Opens the file of the user, which starts as a copy of the defaults. */
  public async edit() {
    try {
      if (!fs.existsSync(this._userFile)) {
        await fs.promises.mkdir(this._storageFolder.fsPath, { recursive: true });
        await fs.promises.copyFile(this._defaultsFile, this._userFile);
      }
      await vscode.window.showTextDocument(vscode.Uri.file(this._userFile), { preview: false });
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
    this._watcher?.dispose();
    this._onDidChange.dispose();
  }

  /** Keeps the current animations when the file cannot be read. */
  private read(file: string) {
    try {
      const { animations, problems } = parseAnimations(fs.readFileSync(file, "utf8"));
      this._items = animations;
      for (const problem of problems) logger.warn(`${file}: ${problem}`);
      if (problems.length) this.warn(problems.length === 1 ? problems[0] : `${problems.length} animations have problems.`);
    } catch (error) {
      logger.error(`Could not read ${file}`, error);
      this.warn(`animate.json could not be read: ${error instanceof Error ? error.message : String(error)}`);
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
