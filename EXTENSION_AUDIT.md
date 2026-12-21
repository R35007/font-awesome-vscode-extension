---
post_title: "Font Awesome VS Code Extension Audit"
author1: "GitHub Copilot"
post_slug: "font-awesome-vscode-extension-audit"
microsoft_alias: "N/A"
featured_image: ""
categories: []
tags:
  - VS Code
  - Extension Audit
  - TypeScript
ai_note: "This report was prepared with AI assistance."
summary: "Prioritized audit findings and improvement recommendations for the Font Awesome VS Code extension."
post_date: "2026-12-21"
---

## Summary

The extension has a broad feature set and the current TypeScript build succeeds.
The audit found two high-priority risks: custom icon sources can fail to load
with default settings, and a single completion request can allocate over
338,000 completion items. The configured test command also references a test
runner that is not present.

This is a static review of the extension source, settings, documentation, and
packaging. Findings below are based on code inspection and the checks listed
under Validation; they are not claims of a complete runtime or accessibility
certification.

## Findings

### High: Custom icon loading fails when optional settings are unset

The custom icon settings have no defaults in the extension manifest. The
loader converts an unset archive-path setting into `[undefined]`, then passes
that value to `readFileSync`. The enclosing catch aborts custom icon loading
and returns an empty list. Even if archive paths are set to an empty array,
an unset `customIcons` object setting can still make the later array spread
throw. This affects the documented folder, archive, and object-based custom
icon sources.

Evidence: [package.json](package.json#L101),
[src/Settings.ts](src/Settings.ts#L18),
[src/utilities.ts](src/utilities.ts#L206).

Recommended fix:

- Give every optional array setting an empty-array default and type
  `customIcons` as an array.
- Normalize settings at the boundary rather than relying on casts.
- Handle an invalid archive independently so one broken source does not hide
  all other configured custom icons.
- Add tests for all settings unset, folder-only, archive-only, and malformed
  archive input.

### High: Completion requests eagerly build hundreds of thousands of items

The repository contains 56,386 built-in icon records across 35 JSON files.
The completion provider creates six `CompletionItem` objects per icon, or
338,316 items for one request, before returning the list to VS Code. This is
likely to cause noticeable editor latency and memory pressure, and does not
scale as additional icon sets are added.

Evidence: [src/extension.ts](src/extension.ts#L114),
[icons/](icons/).

Recommended fix:

- Filter by the text after `fa:` before allocating completion items.
- Consider a smaller, focused completion surface or a quick-pick/search
  command for browsing the full catalog.
- Add a performance regression check using the full built-in catalog.

### Medium: Display preferences are reset on every extension activation

Activation unconditionally writes the default values for `showIconName` and
`showCategoryBadge` into workspace state. The view then reads those values
from the same storage, so users' menu selections do not survive an extension
reload or VS Code restart. The stored sort preference is explicitly restored,
which makes the other two resets particularly inconsistent.

Evidence: [src/extension.ts](src/extension.ts#L21),
[src/IconView_Sidebar/index.ts](src/IconView_Sidebar/index.ts#L49).

Recommended fix:

- Initialize context keys from stored values, using defaults only when no
  saved value exists.
- Add a persistence test covering a changed icon-name and category-badge
  setting across activation.

### Medium: Icon cards create many Tab stops inside a listbox

Every rendered icon card is a `role="option"` with `tabIndex = 0`, so Tab
navigation visits each card rather than entering the listbox once and using
arrow keys. The favorite control inside each option is removed from the Tab
order. This is inconsistent with common listbox keyboard behavior and can
make navigation difficult in a large catalog.

Evidence: [src/IconView_Sidebar/WebView.ts](src/IconView_Sidebar/WebView.ts#L119),
[media/render.js](media/render.js#L198),
[media/events.js](media/events.js#L220).

Recommended fix:

- Use a roving Tab stop or `aria-activedescendant` for the icon collection.
- Revisit the nested favorite button interaction so it is reachable and
  understandable without relying on the undocumented `F` shortcut.
- Manually test with keyboard-only navigation and a screen reader.

### Medium: Image-to-SVG conversion can fail without a useful message

The image conversion helper catches all errors and returns an empty string.
The caller still adds an icon record, so unsupported or unreadable image
files can appear as blank icons rather than producing a clear failure.

Evidence: [src/utilities.ts](src/utilities.ts#L162),
[src/utilities.ts](src/utilities.ts#L186).

Recommended fix:

- Surface a filename-specific warning when conversion fails.
- Skip invalid icon records instead of adding empty SVGs.
- Test missing conversion dependencies, malformed images, and successful
  PNG/JPG conversion.

### Medium: The test script points to a missing test runner

`npm test` runs the compile and lint steps, then fails because
`out/test/runTest.js` does not exist. No matching test files were present in
the repository. As a result, there is no automated regression coverage for
custom icon loading, completion behavior, persisted settings, or keyboard
interaction.

Evidence: [package.json](package.json#L507).

Recommended fix:

- Add the referenced VS Code extension test runner and focused tests, or
  update the script to invoke the actual test setup.
- Ensure CI runs the same test command and fails on missing test artifacts.

### Low: README feature claims do not reflect the current extension

The README says the extension offers “5k Font Awesome free icons,” while the
repository currently contains 56,386 records across 35 icon-set files. The
README also omits newer workflow features such as Copy/Insert mode and the
view layouts documented in the changelog.

Evidence: [README.md](README.md#L16),
[CHANGELOG.md](CHANGELOG.md#L1).

Recommended fix:

- Describe the supported icon families and clarify that the catalog can
  change as icon data is updated.
- Document current controls, supported snippet types, and custom icon
  limitations in one maintained feature list.

## Must-have improvements

1. Make custom icon loading reliable with omitted settings and partial source
   failures.
2. Bound and optimize completion generation so it remains responsive for the
   full catalog.
3. Restore a working automated test command and cover these regressions.
4. Preserve user-selected display preferences across activation.
5. Improve keyboard access to the icon collection and report conversion
   failures clearly.

## Good-to-have improvements

- Add import/export for favorites and a recently used icons list.
- Add validation and a preview for custom icon archives before applying them.
- Show icon-set attribution and license information alongside supported
  families; verify the terms for each bundled collection.
- Add a catalog update workflow that checks upstream versions and detects
  duplicate or incomplete records.
- Add smoke tests for the supported VS Code version range and narrow sidebar
  widths.
- Measure activation time, memory use, and search latency against the complete
  catalog before adding more icon sets.

## Validation

- Icon data inspection: 35 JSON files, 56,386 records, no invalid JSON,
  missing required `name`/`label`/`family`/`svg` fields, or duplicate
  `name` + `family` keys detected.
- `npm.cmd run compile`: passed.
- `npm.cmd run lint`: passed with eight warnings and no errors.
- `npm.cmd test`: failed after compile/lint because
  `out/test/runTest.js` is missing.
