import * as vscode from "vscode";
import { CONTROL_CHOICES, TIME_LIMITS } from "../animations";
import { comparisonMarkup } from "../comparison";
import { InvertIcon, WholeWordIcon, escapeHtml, getLoaderMarkup, modeToggleMarkup, svg, viewPickerMarkup } from "../IconView_Sidebar/WebView";

const SELECTED_ICON = svg("", "0 0 16 16", "M1 1h5v2H3v3H1zm9 0h5v5h-2V3h-3zM1 10h2v3h3v2H1zm12 0h2v5h-5v-2h3zM8 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z");

const CHOICE_LABELS = new Map([["cubic-bezier(0.34, 1.56, 0.64, 1)", "overshoot"]]);

const timeControl = (key: keyof typeof TIME_LIMITS, label: string) => {
    const { min, max } = TIME_LIMITS[key];
    return `<div class="animation-control">
          <input type="number" id="control-${key}" data-control="${key}" min="${min}" max="${max}" step="0.1" placeholder="${key === "duration" ? "Duration" : "Delay"}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
        </div>`;
};

const choiceControl = (key: keyof typeof CONTROL_CHOICES, label: string) => {
    const options = CONTROL_CHOICES[key]
        .map((choice) => `<option value="${escapeHtml(choice)}">${escapeHtml(CHOICE_LABELS.get(choice) ?? choice)}</option>`)
        .join("");
    return `<div class="animation-control">
          <select id="control-${key}" data-control="${key}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"><option value="">Default</option>${options}</select>
        </div>`;
};

/** The page of the Animations view. It holds no data: it asks for it once it is ready, so it can be rebuilt at any time. */
export const getAnimationsView = (webview: vscode.Webview, extensionUri: vscode.Uri) => {
    const asUri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "out", "webview", file));
    return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src data:; script-src ${webview.cspSource};">
  <link href="${asUri("main-css.css")}" rel="stylesheet">
  <title>Animations</title>
</head>
<body class="animations-view">
  <div id="loader" class="loader" role="progressbar" aria-label="Loading animations">${getLoaderMarkup()}</div>
  <main>
    <div class="info-container">
      <div id="icon-options">
        <div class="icon-header">
          ${comparisonMarkup('<button type="button" id="selected-icon-image" class="selected-icon-image" title="Copy or insert selected animation" aria-label="Copy or insert selected animation"></button>')}
          <div class="header-controls">
          <div class="animation-controls" role="group" aria-label="Animation controls">
            <div class="animation-control filter">
              <select id="animation-category" title="Category" aria-label="Category"><button type="button"><selectedcontent></selectedcontent></button></select>
            </div>
            ${timeControl("duration", "Duration (s)")}
            ${timeControl("delay", "Delay (s)")}
            ${choiceControl("easing", "Easing")}
            ${choiceControl("iterations", "Iterations")}
            ${choiceControl("direction", "Direction")}
              <div class="row size-options">
                ${modeToggleMarkup("an animation")}
                <select id="snippet-type" title="Snippet type" aria-label="Snippet type">
                  <button type="button"><selectedcontent></selectedcontent></button>
                  <option value="animation" selected>Animation</option>
                  <option value="className">Class Name</option>
                  <option value="keyframeName">Keyframe Name</option>
                  <option value="keyframe">Keyframe</option>
                </select>
                <div class="size-control">
                  <label class="key" for="icon-size-slider">Size: <span id="icon-size">32px</span></label>
                  <input type="range" min="0" max="150" step="1" value="32" id="icon-size-slider">
                  <span class="size-buttons segmented" role="group" aria-label="Icon size">
                    <button type="button" id="icon-size-decrease" title="Decrease icon size (current: 32px)" aria-label="Decrease icon size (current: 32px)">A<sup aria-hidden="true">−</sup></button>
                    <button type="button" id="icon-size-increase" title="Increase icon size (current: 32px)" aria-label="Increase icon size (current: 32px)">A<sup aria-hidden="true">+</sup></button>
                  </span>
                </div>
              </div>
          </div>
          </div>
        </div>
        <div id="selected-icon-category-badges" class="row" hidden>
          <button type="button" id="category-badges-toggle" class="badge-toggle" hidden aria-expanded="false">•••</button>
        </div>
      </div>
      <div class="row search-container">
        <div class="search">
          <input type="search" id="search-icon-textbox" placeholder="Search" aria-label="Search animations" autocomplete="off" spellcheck="false">
        </div>
        <button type="button" id="match-whole-word-btn" class="match-whole-word-btn" title="Match Whole Word" aria-label="Match whole word" aria-pressed="false">${WholeWordIcon}</button>
        ${viewPickerMarkup()}
        <button type="button" id="invert-bg-btn" class="invert-bg-btn" title="Invert Color" aria-label="Invert color" aria-pressed="false">${InvertIcon}</button>
        <button type="button" id="preview-icon-btn" class="match-whole-word-btn preview-icon-btn" title="Preview on the selected icon" aria-label="Preview on the selected icon" aria-pressed="false">${SELECTED_ICON}</button>
        <button type="button" id="icon-options-toggle" class="icon-options-toggle" aria-controls="icon-options" aria-expanded="true" aria-label="Collapse options" title="Collapse options"><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <output id="total-icons" class="search-results-count" for="search-icon-textbox"></output>
    </div>
    <ul id="icons-list" class="icons-list icons-list--compact" role="listbox" aria-label="Animations"></ul>
    <div id="empty-state" class="empty-state" role="status" hidden>
      <span id="empty-state-icon" class="empty-state-icon" aria-hidden="true"></span>
      <p>No animations found</p>
      <p class="empty-state-hint">Try a different search, or add your own animations.</p>
      <button type="button" id="edit-animations-btn" class="empty-state-action">Edit animations</button>
    </div>
    <div id="icon-tooltip" popover="manual" role="tooltip"></div>
    <button type="button" id="scroll-to-top" class="scroll-to-top" title="Scroll to top" aria-label="Scroll to top" hidden>
      <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Top
    </button>
  </main>
  <script type="module" src="${asUri("animations-view.js")}"></script>
</body>
</html>`;
};
