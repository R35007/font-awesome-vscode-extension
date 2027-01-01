export const GALLERY_URI = "ui://fontawesome-icons/gallery";
export const GALLERY_MIME_TYPE = "text/html;profile=mcp-app";

/**
 * A self-contained MCP App view: the host shows it in the chat for the tool result and sends the icons as `structuredContent`.
 * It speaks the MCP Apps JSON-RPC protocol over `postMessage` directly, so it needs no scripts or styles from anywhere else.
 */
export const GALLERY_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Font Awesome icon gallery</title>
<style>
  :root {
    color-scheme: light dark;
    scrollbar-gutter: stable;
    --fa-bg: var(--color-background-primary, #ffffff);
    --fa-card: var(--color-background-secondary, #f3f3f3);
    --fa-text: var(--color-text-primary, #1f1f1f);
    --fa-muted: var(--color-text-secondary, #595959);
    --fa-border: var(--color-border-primary, #c8c8c8);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --fa-bg: var(--color-background-primary, #1f1f1f);
      --fa-card: var(--color-background-secondary, #2b2b2b);
      --fa-text: var(--color-text-primary, #e6e6e6);
      --fa-muted: var(--color-text-secondary, #b0b0b0);
      --fa-border: var(--color-border-primary, #4a4a4a);
    }
  }
  :root[data-theme="light"] {
    color-scheme: light;
    --fa-bg: var(--color-background-primary, #ffffff);
    --fa-card: var(--color-background-secondary, #f3f3f3);
    --fa-text: var(--color-text-primary, #1f1f1f);
    --fa-muted: var(--color-text-secondary, #595959);
    --fa-border: var(--color-border-primary, #c8c8c8);
  }
  :root[data-theme="dark"] {
    color-scheme: dark;
    --fa-bg: var(--color-background-primary, #1f1f1f);
    --fa-card: var(--color-background-secondary, #2b2b2b);
    --fa-text: var(--color-text-primary, #e6e6e6);
    --fa-muted: var(--color-text-secondary, #b0b0b0);
    --fa-border: var(--color-border-primary, #4a4a4a);
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 8px; background: transparent; color: var(--fa-text); font: 13px/1.4 var(--font-sans, system-ui, sans-serif); }
  h1 { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
  .summary { margin: 0 0 8px; color: var(--fa-muted); }
  ul { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
  li { flex: 1; min-width: 5rem; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 0.4rem; border: 1px solid var(--fa-border); border-radius: 6px; background: var(--fa-card); text-align: center; }
  /* The tile color comes from the VS Code theme (the fallback is for other hosts); the icon takes the contrasting color. */
  .glyph { display: flex; align-items: center; justify-content: center; width: 100%; height: 56px; border-radius: 6px; background: var(--vscode-menu-selectionBackground, #0060c0); color: #ffffff; color: contrast-color(var(--vscode-menu-selectionBackground, #0060c0)); fill: currentColor; }
  .glyph svg { width: 36px; height: 36px; max-width: 100%; max-height: 100%; }
  .label { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; min-width: 0; }
  .name { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
  .animation { color: var(--fa-muted); overflow-wrap: anywhere; }
  .empty { color: var(--fa-muted); }
  .copy { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--fa-muted); cursor: pointer; }
  .copy:hover { background: var(--vscode-toolbar-hoverBackground, rgba(127, 127, 127, 0.16)); color: var(--fa-text); }
  .copy:focus-visible { outline: 2px solid var(--fa-text); outline-offset: 1px; }
  .copy svg { width: 14px; height: 14px; flex: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  li { position: relative; }
  li:hover, li:focus-within { z-index: 2; }
  .tip { display: none; position: absolute; top: calc(100% + 6px); left: 0; z-index: 3; width: 240px; max-width: calc(100vw - 16px); padding: 8px 10px; border: 1px solid var(--fa-border); border-radius: 6px; background: var(--fa-bg, var(--fa-card)); color: var(--fa-text); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35); text-align: left; font-size: 12px; }
  .tip::before { content: ""; position: absolute; inset: -7px; z-index: -1; }
  .tip dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 8px; margin: 0; }
  .tip dt { color: var(--fa-muted); }
  .tip dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .tip code { font-family: var(--font-mono, ui-monospace, monospace); font-size: 11px; }
</style>
</head>
<body>
<main>
  <h1 id="title">Font Awesome icons</h1>
  <p class="summary" id="summary" role="status">Loading icons…</p>
  <ul id="grid" aria-labelledby="title"></ul>
  <div id="tip-space" aria-hidden="true"></div>
  <p class="sr-only" id="announce" role="status" aria-live="polite"></p>
</main>
<script>
(function () {
  var pending = {};
  var nextId = 1;
  var title = document.getElementById("title");
  var summary = document.getElementById("summary");
  var grid = document.getElementById("grid");
  var tipSpace = document.getElementById("tip-space");

  function post(message) {
    message.jsonrpc = "2.0";
    window.parent.postMessage(message, "*");
  }
  function request(method, params) {
    return new Promise(function (resolve, reject) {
      var id = nextId++;
      pending[id] = { resolve: resolve, reject: reject };
      post({ id: id, method: method, params: params });
    });
  }
  function notify(method, params) {
    post({ method: method, params: params });
  }

  function applyContext(context) {
    if (!context) return;
    if (context.theme) document.documentElement.setAttribute("data-theme", context.theme);
    var variables = context.styles && context.styles.variables;
    if (variables) {
      Object.keys(variables).forEach(function (key) {
        if (variables[key]) document.documentElement.style.setProperty(key, variables[key]);
      });
    }
  }

  // The icons come from the user's own catalog, which can hold custom SVGs, so anything that could run code is removed.
  function cleanSvg(markup) {
    var doc = new DOMParser().parseFromString(markup, "text/html");
    var svg = doc.body && doc.body.querySelector("svg");
    if (!svg) return null;
    var all = [svg].concat(Array.prototype.slice.call(svg.querySelectorAll("*")));
    all.forEach(function (element) {
      if (/^(script|foreignobject|iframe|object|embed)$/i.test(element.nodeName)) {
        if (element.parentNode) element.parentNode.removeChild(element);
        return;
      }
      Array.prototype.slice.call(element.attributes).forEach(function (attribute) {
        var value = attribute.value.replace(/\\s+/g, "").toLowerCase();
        if (/^on/i.test(attribute.name) || value.indexOf("javascript:") === 0) element.removeAttribute(attribute.name);
      });
    });
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    return document.importNode(svg, true);
  }

  function reportSize() {
    var height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    notify("ui/notifications/size-changed", { width: Math.ceil(window.innerWidth), height: height });
  }

  function text(tag, className, value) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value;
    return element;
  }

  var announce = document.getElementById("announce");
  var COPY_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M4 1.5A1.5 1.5 0 0 1 5.5 0h7A1.5 1.5 0 0 1 14 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 10.5zm1.5-.5a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5zM2 4.5v9A1.5 1.5 0 0 0 3.5 15h7v-1h-7a.5.5 0 0 1-.5-.5v-9z"/></svg>';
  var CHECK_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M13.85 3.65a.5.5 0 0 1 0 .7l-7.5 7.5a.5.5 0 0 1-.7 0l-3.5-3.5a.5.5 0 1 1 .7-.7L6 11.29l7.15-7.64a.5.5 0 0 1 .7 0z"/></svg>';

  // The iframe may not be allowed to use the async clipboard API, so fall back to a hidden textarea.
  function copyText(value) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value).catch(function () { return legacyCopy(value); });
    }
    return legacyCopy(value);
  }
  function legacyCopy(value) {
    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (error) { ok = false; }
      document.body.removeChild(area);
      if (ok) resolve(); else reject(new Error("Copy is not available"));
    });
  }

  function copyButton(icon) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "copy";
    button.innerHTML = COPY_ICON;
    button.title = "Copy SVG";
    button.setAttribute("aria-label", "Copy SVG of " + icon.name + " from " + icon.family);
    var timer;
    button.addEventListener("click", function () {
      copyText(icon.svg).then(function () {
        announce.textContent = "Copied the SVG of " + icon.name + " from " + icon.family;
        return true;
      }, function () {
        announce.textContent = "Could not copy the SVG of " + icon.name;
        return false;
      }).then(function (copied) {
        if (!copied) return;
        button.setAttribute("data-copied", "true");
        button.innerHTML = CHECK_ICON;
        button.title = "Copied";
        clearTimeout(timer);
        timer = setTimeout(function () {
          button.removeAttribute("data-copied");
          button.innerHTML = COPY_ICON;
          button.title = "Copy SVG";
        }, 1500);
      });
    });
    return button;
  }

  var tipCount = 0;
  var openTip = null;
  var tipTimer;

  function detailRow(list, term, value) {
    if (!value) return;
    var dt = document.createElement("dt");
    dt.textContent = term;
    var dd = document.createElement("dd");
    if (value.code) {
      var code = document.createElement("code");
      code.textContent = value.code;
      dd.appendChild(code);
    } else {
      dd.textContent = value;
    }
    list.appendChild(dt);
    list.appendChild(dd);
  }

  function buildTip(icon) {
    var tip = document.createElement("div");
    tip.className = "tip";
    tip.id = "tip" + ++tipCount;
    tip.setAttribute("role", "tooltip");
    var details = icon.details || {};
    var list = document.createElement("dl");
    detailRow(list, "Name", { code: icon.name });
    detailRow(list, "Family", icon.family);
    if (icon.animation) detailRow(list, "Animation", icon.animation.label);
    if (Array.isArray(icon.categories) && icon.categories.length) detailRow(list, icon.categories.length > 1 ? "Categories" : "Category", icon.categories.join(", "));
    if (details.class) detailRow(list, "Class", { code: details.class });
    if (details.unicode) detailRow(list, "Unicode", { code: details.unicode });
    if (Array.isArray(details.keywords) && details.keywords.length) detailRow(list, "Keywords", details.keywords.join(", "));
    if (Array.isArray(details.snippetTypes) && details.snippetTypes.length) detailRow(list, "Snippets", details.snippetTypes.join(", "));
    tip.appendChild(list);
    return tip;
  }

  function hideTip() {
    clearTimeout(tipTimer);
    if (openTip) openTip.style.display = "none";
    openTip = null;
    tipSpace.style.height = "0px";
  }

  function positionTip(tip) {
    var item = tip.parentNode;
    var cardRect = item.getBoundingClientRect();
    var viewportWidth = document.documentElement.getBoundingClientRect().width;
    tip.style.maxWidth = Math.max(0, viewportWidth - 16) + "px";
    var tipRect = tip.getBoundingClientRect();
    var left = Math.max(8, Math.min(cardRect.left, viewportWidth - tipRect.width - 8));
    tip.style.left = (left - cardRect.left) + "px";
    tipSpace.style.height = Math.max(0, cardRect.bottom + 6 + tipRect.height - grid.getBoundingClientRect().bottom) + "px";
  }

  function showTip(tip) {
    if (openTip && openTip !== tip) hideTip();
    clearTimeout(tipTimer);
    openTip = tip;
    tip.style.display = "block";
    positionTip(tip);
  }

  function attachTip(item, tip) {
    var button = item.querySelector(".copy");
    function scheduleTip() {
      if (openTip === tip) return;
      hideTip();
      tipTimer = setTimeout(function () { showTip(tip); }, 500);
    }
    item.addEventListener("mouseenter", function () {
      if (!button || !button.matches(":hover")) scheduleTip();
    });
    item.addEventListener("mouseleave", function () {
      if (!item.contains(document.activeElement)) hideTip();
    });
    if (button) {
      button.addEventListener("mouseenter", hideTip);
      button.addEventListener("mouseleave", function (event) {
        if (item.contains(event.relatedTarget)) scheduleTip();
      });
    }
    item.addEventListener("focusin", function (event) {
      if (event.target.matches(":focus-visible")) showTip(tip);
    });
    item.addEventListener("focusout", function (event) {
      if (!item.contains(event.relatedTarget) && !item.matches(":hover") && openTip === tip) hideTip();
    });
  }

  window.addEventListener("resize", function () {
    if (openTip) positionTip(openTip);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") hideTip();
  });

  function render(result) {
    var data = result && result.structuredContent;
    hideTip();
    grid.textContent = "";
    if (!data || !Array.isArray(data.icons)) {
      var message = "";
      ((result && result.content) || []).forEach(function (part) {
        if (part.type === "text") message += part.text + " ";
      });
      title.textContent = "Font Awesome icons";
      summary.textContent = message.trim() || "No icons to show.";
      summary.className = "summary empty";
      return;
    }
    var animation = data.animation && typeof data.animation.previewCss === "string" ? data.animation : null;
    title.textContent = data.selection ? "Selected icons" : 'Icons for "' + data.query + '"' + (animation ? " — " + animation.label : "");
    var first = data.offset + 1;
    var last = data.offset + data.icons.length;
    summary.className = "summary";
    summary.textContent = "Showing " + first + "-" + last + " of " + data.totalMatches + (data.remaining ? ". " + data.remaining + " more not shown. Ask for more to see the next ones." : ".");
    data.icons.forEach(function (icon) {
      var iconAnimation = icon.animation && typeof icon.animation.previewCss === "string" ? icon.animation : animation;
      var item = document.createElement("li");
      var glyph = document.createElement("span");
      glyph.className = "glyph";
      var svg = typeof icon.svg === "string" ? cleanSvg(icon.svg) : null;
      if (svg && iconAnimation) {
        var shadow = glyph.attachShadow({ mode: "closed" });
        var style = document.createElement("style");
        style.textContent = "svg { width: 36px; height: 36px; max-width: 100%; max-height: 100%; }\\n" + iconAnimation.previewCss;
        shadow.appendChild(style);
        shadow.appendChild(svg);
      } else if (svg) glyph.appendChild(svg);
      item.appendChild(glyph);
      var label = document.createElement("div");
      label.className = "label";
      label.appendChild(text("span", "name", icon.name));
      if (typeof icon.svg === "string") label.appendChild(copyButton(icon));
      item.appendChild(label);
      if (icon.animation && iconAnimation) item.appendChild(text("span", "animation", iconAnimation.label));
      var tip = buildTip(icon);
      item.appendChild(tip);
      var button = item.querySelector(".copy");
      if (button) button.setAttribute("aria-describedby", tip.id);
      attachTip(item, tip);
      grid.appendChild(item);
    });
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    if (message.id !== undefined && !message.method) {
      var waiting = pending[message.id];
      delete pending[message.id];
      if (!waiting) return;
      if (message.error) waiting.reject(new Error(message.error.message));
      else waiting.resolve(message.result);
      return;
    }
    if (message.method === "ui/notifications/tool-result") render(message.params);
    else if (message.method === "ui/notifications/host-context-changed") applyContext(message.params);
    else if (message.method === "ui/resource-teardown" && message.id !== undefined) post({ id: message.id, result: {} });
    else if (message.method === "ping" && message.id !== undefined) post({ id: message.id, result: {} });
  });

  if (typeof ResizeObserver === "function") new ResizeObserver(reportSize).observe(document.body);

  request("ui/initialize", {
    appInfo: { name: "Font Awesome icon gallery", version: "1.0.0" },
    appCapabilities: { availableDisplayModes: ["inline"] },
    protocolVersion: "2026-01-26"
  }).then(function (result) {
    applyContext(result && result.hostContext);
    notify("ui/notifications/initialized", {});
    reportSize();
  }, function (error) {
    summary.textContent = "Could not connect to the chat: " + error.message;
  });
})();
</script>
</body>
</html>
`;
