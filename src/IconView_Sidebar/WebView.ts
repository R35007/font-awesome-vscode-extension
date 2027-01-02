import * as crypto from "crypto";
import * as vscode from "vscode";
import { IconSnippet } from "../enum.constants.modal";
import { readIconSvgSync } from "../iconFiles";
import { Animation, toPreviewAnimation, toPreviewCss } from "../animations";
import { comparisonMarkup } from "../comparison";
import { DEFAULT_VIEW, normalizeViewType } from "../viewType";
import { logger } from "../logger";

export const svg = (cls: string, viewBox: string, path: string) =>
    `<svg class="${cls}" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><path d="${path}"/></svg>`;

// Font Awesome Free 6.2.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free (Icons: CC BY 4.0, Fonts: SIL OFL 1.1, Code: MIT License) Copyright 2022 Fonticons, Inc.
const staggeredIcon = svg("", "0 0 512 512", "M0 96C0 78.3 14.3 64 32 64H416c17.7 0 32 14.3 32 32s-14.3 32-32 32H32C14.3 128 0 113.7 0 96zM64 256c0-17.7 14.3-32 32-32H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H96c-17.7 0-32-14.3-32-32zM448 416c0 17.7-14.3 32-32 32H32c-17.7 0-32-14.3-32-32s14.3-32 32-32H416c17.7 0 32 14.3 32 32z");

export const WholeWordIcon = svg("", "0 0 576 512", "M20.8 34c16.5-6.2 35 2.2 41.2 18.7l110.2 294L257.3 55c4-13.7 16.5-23 30.7-23s26.7 9.4 30.7 23l85.1 291.7L514 52.8c6.2-16.5 24.6-24.9 41.2-18.7s24.9 24.7 18.7 41.2l-144 384c-4.8 12.9-17.4 21.3-31.2 20.7s-25.7-9.8-29.5-23L288 178.3 206.7 457c-3.9 13.2-15.8 22.5-29.5 23s-26.3-7.8-31.2-20.7L2 75.2C-4.2 58.7 4.2 40.2 20.8 34z");

export const InvertIcon = '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" version="1.1"><path d="M 84.500 26.435 C 57.023 32.866, 36.133 52.242, 27.828 79 C 24.462 89.845, 24.462 110.155, 27.828 121 C 34.164 141.416, 48.707 158.493, 67.422 167.495 C 78.790 172.962, 85.780 174.456, 100 174.456 C 114.247 174.456, 121.208 172.963, 132.668 167.451 C 151.679 158.307, 167.042 139.698, 172.693 118.968 C 175.124 110.051, 175.124 89.949, 172.693 81.032 C 165.870 56.001, 146.329 35.750, 121.500 27.978 C 112.495 25.159, 93.361 24.362, 84.500 26.435 M 100 100 L 100 162 103.951 162 C 110.872 162, 118.241 159.956, 127.726 155.405 C 140.570 149.243, 149.243 140.570, 155.405 127.726 C 160.555 116.992, 162 110.918, 162 100 C 162 89.082, 160.555 83.008, 155.405 72.274 C 151.962 65.097, 149.461 61.530, 144.150 56.219 C 133.486 45.555, 117.057 38.059, 104.250 38.015 L 100 38 100 100" stroke="none" fill="#ffffff" fill-rule="evenodd"/></svg>';

const COPY_TYPES = ["name", "svg", "base64", "react", "tsx", "jsx", "class", "html", "vue", "unicode"];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const getNonce = () => crypto.randomBytes(16).toString("base64");

export const escapeHtml = (value: unknown) => `${value ?? ""}`.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** What a click on a card does. Both views have it. */
export const modeToggleMarkup = (item: string, isInsertMode = false) => `<div id="snippet-mode" class="segmented" role="group" aria-label="Mode" title="Mode: what happens when ${item} is clicked">
                <button type="button" data-mode="copy" aria-pressed="${!isInsertMode}">Copy</button>
                <button type="button" data-mode="insert" aria-pressed="${isInsertMode}">Insert</button>
              </div>`;

export const viewPickerMarkup = (view: unknown = DEFAULT_VIEW, visible = true) => {
    const selected = normalizeViewType(view);
    const icon = (name: string) => {
        const markup = readIconSvgSync({ family: "Font Awesome 7 - solid", name });
        if (!markup) logger.error(`Could not load view icon ${name}`);
        return markup;
    };
    const choices = [
        ["roomy", "Roomy", icon("grid-2x2")],
        ["compact", "Compact", icon("grid-3x3")],
        ["cheatsheet", "Cheatsheet", icon("list")],
        ["staggered", "Staggered", staggeredIcon],
    ];
    const options = choices.map(([value, label, markup]) =>
        `<option value="${value}" label="${label}" data-icon="${escapeHtml(markup)}"${value === selected ? " selected" : ""}>${label}</option>`).join("");
    return `<select id="view-select" class="view-select" aria-label="View" data-visible="${visible}"><button type="button"></button>${options}</select>`;
};

const LOADER_ICON_COUNT = 8;
const LOADER_ICON_MAX_LENGTH = 3000;
/** The family the loader icons are read from while the icons of the view are not loaded yet. */
const LOADER_FAMILY = "Font Awesome 7 - solid";

// Hand-picked solid icons that read well at a large size.
const LOADER_ICON_NAMES = [
    "heart", "star", "bolt", "rocket", "bell", "camera", "cloud", "gem", "fire", "leaf", "moon", "sun",
    "music", "paper-plane", "crown", "wand-magic-sparkles", "face-smile", "ghost", "umbrella", "snowflake",
    "feather", "palette", "lightbulb", "compass", "cube", "anchor", "dragon", "hat-wizard", "key",
];

const shuffle = <T>(items: T[]): T[] => {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
};

const isLoaderSafe = (svg: string) => svg.startsWith("<svg") && svg.length <= LOADER_ICON_MAX_LENGTH && !/<script|<foreignObject|<iframe|<object|<embed|\son\w+\s*=|javascript:/i.test(svg);

/**
 * Picks a fresh random selection of the hand-picked solid icons on every load, in a random order, for the loader to swap between.
 * Falls back to random solid (or any) icons when the curated ones are not in the list, e.g. when only the favorites are shown.
 * The svg is read from the icon file, so only the few icons that are picked are read.
 */
const getLoaderIcons = (icons: IconSnippet[]): string[] => {
    const wanted = new Set(LOADER_ICON_NAMES);
    const curated: IconSnippet[] = [];
    const firstIcons: IconSnippet[] = [];
    const solidIcons: IconSnippet[] = [];
    for (const icon of icons) {
        if (firstIcons.length < 2000) firstIcons.push(icon);
        const solid = /font awesome.*solid/i.test(icon.family ?? "");
        if (solid) {
            if (solidIcons.length < 2000) solidIcons.push(icon);
            if (wanted.has(icon.name)) curated.push(icon);
        }
    }

    const fallback = solidIcons.length >= 2 ? solidIcons : firstIcons;
    return readLoaderMarkups(shuffle(curated.length >= 2 ? curated : fallback));
};

const readLoaderMarkups = (pool: IconSnippet[] | { family: string; name: string }[]): string[] => {
    const markups: string[] = [];
    for (const icon of pool) {
        const svg = readIconSvgSync(icon);
        if (isLoaderSafe(svg)) markups.push(svg);
        if (markups.length >= LOADER_ICON_COUNT) break;
    }
    return markups;
};

const toLoaderMarkup = (markups: string[]) => markups
    .map((markup, index) => `<span class="loader-icon"${index ? " hidden" : ""} aria-hidden="true">${markup}</span>`)
    .join("");

/** The icons of a loader, read while the icons of the view may not be loaded yet. */
export const getLoaderMarkup = () => toLoaderMarkup(readLoaderMarkups(shuffle(LOADER_ICON_NAMES).map((name) => ({ family: LOADER_FAMILY, name }))));

/** The page of a view whose icons are still being read: the same loader as the icon page, so the view does not change when the icons arrive. */
export const getLoadingView = (webview: vscode.Webview, extensionUri: vscode.Uri, message: string) => {
    const asUri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "out", "webview", file));
    return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
  <link href="${asUri("main-css.css")}" rel="stylesheet">
  <title>Font Awesome</title>
</head>
<body>
  <div id="loader" class="loader" role="progressbar" aria-label="${escapeHtml(message)}" hidden>${getLoaderMarkup()}</div>
  <p class="status-message" role="status">${escapeHtml(message)}</p>
  <script type="module" src="${asUri("loading.js")}"></script>
</body>
</html>`;
};

/** A small page that tells the user what is happening, e.g. while the icons are still being read. */
/** A button of the status page. The `id` is one of the actions the host accepts in a STATUS_ACTION message. */
export interface StatusAction {
    id: string;
    label: string;
}

export const getStatusView = (webview: vscode.Webview, extensionUri: vscode.Uri, message: string, actions: StatusAction[] = []) => {
    const stylesheet = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "out", "webview", "main-css.css"));
    const nonce = getNonce();
    const buttons = actions.map(({ id, label }) => `<button type="button" class="status-action" data-action="${escapeHtml(id)}">${escapeHtml(label)}</button>`).join("");
    const script = actions.length
        ? `<script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.querySelectorAll(".status-action").forEach((button) => {
      button.addEventListener("click", () => vscode.postMessage({ type: "STATUS_ACTION", payload: { key: button.dataset.action } }));
    });
  </script>`
        : "";
    return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <link href="${stylesheet}" rel="stylesheet">
  <title>Font Awesome</title>
</head>
<body>
  <main class="status-view" role="status">
    <p>${escapeHtml(message)}</p>
    ${buttons ? `<div class="status-actions">${buttons}</div>` : ""}
  </main>
  ${script}
</body>
</html>`;
};

/** The entries of the animation dropdown, as the page needs them. */
export const getAnimationData = (animations: readonly Animation[]) => {
    const fallbackIcon = readIconSvgSync({ family: "phosphor", name: "pulse-bold" });
    const none = { id: "none", label: "No Animation", faClass: "", className: "", icon: readIconSvgSync({ family: LOADER_FAMILY, name: "ban" }), previewCss: "", syncIcon: readIconSvgSync({ family: "phosphor", name: "arrows-clockwise-bold" }) };
    return [none, ...animations.map((animation) => {
        const { id, label, faClass, className, icon } = animation;
        const preview = toPreviewAnimation(animation);
        return {
            id, label, faClass, className, icon: icon || fallbackIcon,
            previewCss: toPreviewCss(preview),
            optionPreviewCss: toPreviewCss(preview, {
                target: `html:not(.reduce-motion) .combo-popup--rich .combo-option:hover > svg[data-animation-preview="${id}"]`,
                keyframePrefix: `dropdown-${id}_`,
                reserveSpace: false,
            }),
            comparisonCss: toPreviewCss(preview, { target: "html .comparison-icon > svg", reserveSpace: false }),
            previewSpace: animation.previewSpace,
        };
    })];
};

export default (webview: vscode.Webview, _extensionUri: vscode.Uri, icons: IconSnippet[], viewState: any, animations: readonly Animation[]) => {
    const asUri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(_extensionUri, "out", "webview", file));
    const {
        iconFamily,
        iconSize,
        searchText,
        copySnippetAs,
        snippetMode,
        matchWholeWord,
        viewType,
        isInverted,
        showIconName,
        showCategoryBadge,
        showAnimations
    } = viewState;

    const families = [...new Set(icons.map((icon) => icon.family).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) || (a < b ? -1 : 1));
    const familyOptions = ["all", ...families]
        .map((family) => `<option value="${escapeHtml(family)}"${iconFamily === family ? " selected" : ""}>${escapeHtml(capitalize(family))}</option>`)
        .join("");

    const snippetTypeOptions = COPY_TYPES
        .map((type) => `<option value="${type}"${type === copySnippetAs ? " selected" : ""}>${capitalize(type)}</option>`)
        .join("");
    const selectButton = `<button type="button"><selectedcontent></selectedcontent></button>`;
    const isInsertMode = snippetMode === "insert";

    const pulseIcon = readIconSvgSync({ family: "phosphor", name: "pulse-bold" });
    const animationButton = `<button type="button">${isLoaderSafe(pulseIcon) ? pulseIcon : ""}</button>`;

    const nonce = getNonce();
    const loaderIcons = getLoaderIcons(icons)
        .map((markup, index) => `<span class="loader-icon"${index ? " hidden" : ""} aria-hidden="true">${markup}</span>`)
        .join("");
    // "<" is escaped so icon markup cannot close a JSON data block.
    const toJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
    return /* html */`<!DOCTYPE html>
<html lang="en"${showAnimations === false ? ' class="reduce-motion"' : ""}>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}' ${webview.cspSource};">
  <link href="${asUri("main-css.css")}" rel="stylesheet">
  <title>Font Awesome</title>
</head>
<body>
  <div id="loader" class="loader" role="progressbar" aria-label="Loading icons">${loaderIcons}</div>
  <main>
    <div class="info-container">
      <div id="icon-options">
        <header class="icon-header">
          ${comparisonMarkup(`<button type="button" id="selected-icon-image" class="selected-icon-image${isInverted ? " selected-icon-image--inverted" : ""}" title="Copy or insert selected icon" aria-label="Copy or insert selected icon"></button>`)}
          <div class="header-controls">
            <div class="row filters">
              <div class="filter">
                <label for="icon-family">Family<span id="style-count" aria-hidden="true">${families.length}</span></label>
                <select id="icon-family">${selectButton}${familyOptions}</select>
              </div>
              <div class="filter">
                <label for="icon-category">Category<span id="category-count" aria-hidden="true"></span></label>
                <select id="icon-category">${selectButton}</select>
              </div>
            </div>
            <div class="row size-options">
              ${modeToggleMarkup("an icon", isInsertMode)}
              <select id="snippet-type" title="Snippet type" aria-label="Snippet type">${selectButton}${snippetTypeOptions}</select>
              <div class="size-control">
                <label class="key" for="icon-size-slider">Size: <span id="icon-size">${escapeHtml(iconSize)}px</span></label>
                <input type="range" min="0" max="150" step="1" value="${escapeHtml(iconSize)}" id="icon-size-slider">
                <span class="size-buttons segmented" role="group" aria-label="Icon size">
                  <button type="button" id="icon-size-decrease" title="Decrease icon size (current: ${escapeHtml(iconSize)}px)" aria-label="Decrease icon size (current: ${escapeHtml(iconSize)}px)">A<sup aria-hidden="true">−</sup></button>
                  <button type="button" id="icon-size-increase" title="Increase icon size (current: ${escapeHtml(iconSize)}px)" aria-label="Increase icon size (current: ${escapeHtml(iconSize)}px)">A<sup aria-hidden="true">+</sup></button>
                </span>
              </div>
            </div>
          </div>
        </header>
        <div id="selected-icon-category-badges" class="row"${showCategoryBadge ? "" : " hidden"}>
          <button type="button" id="category-badges-toggle" class="badge-toggle" hidden aria-expanded="false">•••</button>
        </div>
      </div>
      <div class="row search-container">
        <div class="search">
          <input type="search" id="search-icon-textbox" value="${escapeHtml(searchText)}" placeholder="Search Icons" aria-label="Search icons" autocomplete="off" spellcheck="false">
        </div>
        <button type="button" id="match-whole-word-btn" class="match-whole-word-btn" title="Match Whole Word" aria-label="Match whole word" aria-pressed="${!!matchWholeWord}">${WholeWordIcon}</button>
        ${viewPickerMarkup(viewType, showIconName)}
        <button type="button" id="invert-bg-btn" class="invert-bg-btn" title="Invert Color" aria-label="Invert color" aria-pressed="${!!isInverted}">${InvertIcon}</button>
        <select id="icon-animation" class="icon-animation" title="Icon animation" aria-label="Icon animation">${animationButton}</select>
        <button type="button" id="icon-options-toggle" class="icon-options-toggle" aria-controls="icon-options" aria-expanded="true" aria-label="Collapse options" title="Collapse options"><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <output id="total-icons" class="search-results-count" for="search-icon-textbox"></output>
    </div>
    <ul id="icons-list" class="icons-list icons-list--${normalizeViewType(viewType)}${isInverted ? " icons-list--inverted" : ""}${showIconName ? "" : " icons-list--icon-only"}" role="listbox" aria-label="Icons"></ul>
    <div id="empty-state" class="empty-state" role="status" hidden>
      <span id="empty-state-icon" class="empty-state-icon" aria-hidden="true"></span>
      <p>No icons found</p>
      <p class="empty-state-hint">Try a different search or change the filters, or add your own icons.</p>
      <button type="button" id="add-custom-folder-btn" class="empty-state-action">Add custom icons folder</button>
    </div>
    <div id="icon-tooltip" popover="manual" role="tooltip"></div>
    <button type="button" id="scroll-to-top" class="scroll-to-top" title="Scroll to top" aria-label="Scroll to top" hidden>
      <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Top
    </button>
  </main>
  <script type="application/json" id="app-view-state">${toJson(viewState)}</script>
  <script type="application/json" id="app-animations">${toJson(getAnimationData(animations))}</script>
  <script type="module" nonce="${nonce}" src="${asUri("main.js")}"></script>
</body>
</html>`;
};
