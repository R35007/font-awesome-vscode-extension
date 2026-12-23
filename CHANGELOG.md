## v7.1.0

- Improved: clearing the recently used icons asks for confirmation first, like removing all favorites, and says so when there is nothing to clear.
- Fixed: while the icons are being read after start-up, the view shows the same big icon loader that switches at random, instead of the plain text Loading icons....
- Fixed: the family names in the Edit Icons Meta Details list are shown in title case, like the icon names (for example `Ant Design`).
- Improved: the webview scripts and style sheet are bundled and minified into out/webview/ for the package, which has no source maps. The loose files in media/ are no longer packaged, except the walkthroughs.
- Improved: the built-in svg files are packed into one compressed file per family (icons/.packs) when the extension is packaged. The package has about 140 files instead of about 58,000 and is about 13 MB instead of 56 MB.
- Changed: Edit icon on a built-in icon opens its svg as a new unsaved document, because the file is no longer on disk.
- Improved - The extension and its MCP server are bundled and minified with esbuild into two files and no 
ode_modules is packaged any more. The code is read about 50 times faster when VS Code starts the extension, and the package needs no platform specific build. 
pm run watch rebuilds on every change.
- Improved - Converting a png or jpg to svg decodes the image with the small pngjs and jpeg-js libraries instead of jimp, which removes about 15 MB from the package. The image libraries are loaded the first time an image is converted and not while the extension starts.
- Improved - Saving an icon as .png uses a small WebAssembly renderer (resvg) instead of the native sharp library, which removes about 28 MB from the package, works on every platform (Windows, macOS and Linux) and is loaded only when a .png is saved.
- Improved: changing the enabled icon families or reloading the icons no longer rebuilds the whole view. The open view only receives the families that changed, so the search text, filters and focus stay and the update is much faster. The selected icon is stored as a name and family only.
- Added a **Getting started** walkthrough (**Font Awesome: Getting Started**, also in the view title menu) and a clear empty state: when no icons can be shown, the view explains why and offers buttons to reload the icons, show the log, add a custom icons folder or manage the icon families.
- Added Settings Sync for favorites: they are stored in VS Code's global state, which Settings Sync carries to your other machines (the newest list wins; it is read when VS Code starts). Existing favorites are migrated and merged once. Recent icons stay on the machine.
- Improved error handling: problems are written to a new **Font Awesome** output channel (open it with **Font Awesome: Show Log**) instead of the developer console. Icons that cannot be loaded at startup are summarized in one message with a **Show Log** button, a failing message from the view can no longer leave an unhandled error, and only actions you start show their own error message.
- Improved builds and packaging: `package-lock.json` is committed (use `npm ci`), packages are built from a clean `out` folder, `svgs/`, `scripts/` and `docs/` are no longer shipped, TypeScript is updated to 5.7 and the build now reports unused locals and missing returns.
- Improved startup: commands and the view are registered immediately and the icons load in the background (the view shows "Loading icons..." until they are ready), so a slow icon folder can no longer delay or block activation.
- Fixed smaller issues: the webview nonce now uses `crypto`, view preferences (view type, icon size, snippet format and similar) follow you across workspaces, pending favorites are saved when the extension is disposed, the duplicate `LICENSE.md` and a leftover README comment were removed.
- Fixed webview accessibility and keyboard handling: the favorite star is no longer a nested button (press `F` on a card instead), Space activates a card, Up/Down moves by visual row in every view, arrow navigation saves the selection debounced, search ranking is consistent, SVG loads time out after 15 s, and malformed messages are ignored.
- Fixed - Icon tools (MCP server): the server reports the extension version, a change of the settings file is picked up with a folder watch instead of polling every second, the settings file is replaced with a few rename retries and the last good state is kept when it cannot be read, and a bad item in a JSON-RPC batch gets its own "Invalid Request" error while the other items are still answered.
- Fixed - ZIP download: names such as `CON`, `NUL` or `COM1` get an underscore in front so Windows can extract them, a ZIP for a local file is written to disk as a stream instead of being built in memory, and a warning is shown when the view does not answer and the saved filters are used.
- Fixed - Settings code: the png size is checked before it is used (a missing, invalid or out of range width or height falls back to 200 or the nearest limit of 200 to 1000), every setting change is written to the workspace when it is set there and to the user settings otherwise, and the unused `showIconName`, `showCategoryBadge` and `sortIconBy` setting accessors were removed.
- Fixed - `fa:` suggestions: they now appear as soon as `fa:` is typed (the `:` triggers them), exact icon names are listed before partial matches instead of the first 300 in catalog order, and the files they work in come from the new `font-awesome.settings.snippetSuggestionLanguages` setting, which adds Vue, Svelte, Astro, Handlebars, Razor, PHP, Markdown and MDX.
- Fixed - Snippets of the Font Awesome libraries: icons without a stored class (most Font Awesome 7 regular icons and every Font Awesome 6 - light icon) now get `fa-<style> fa-<name>` for the `class`, `html`, `react` and `vue` snippets instead of a React component that does not exist, and the component name of an icon named in a non-Latin script keeps its letters instead of becoming `Icon`.
- Fixed - Custom icons folders are no longer changed on every load: `_meta.json` files are only written with the new `font-awesome.settings.writeCustomIconMeta` setting (off by default), and a `_meta.json` that cannot be parsed is never overwritten. Saving a `_meta.json` reloads the icons without asking to reload the window. In **Add Custom Icons Folder**, Escape cancels instead of applying removals, removals are applied with a **Save** item, and choosing a folder shows it in the file explorer.
- Fixed - The view no longer builds markup from icon data: an icon label is shown as text, and the svg of an icon (including custom icons and archives) is cleaned of scripts, event handlers, `foreignObject` and external links before it is shown.
- Fixed - The settings schema: the `pngIconColor` option descriptions match their options, every setting has its own position, `fillColor` and `customIcons` no longer use keywords that do not apply (`required`, `additionalItems`, `minimum` on a list), and the Sort menu has an icon.
- Fixed - Saving an icon no longer fails silently: a read or write error is shown, a file type that is not supported (anything but `.svg`, `.png`, `.jsx`, `.tsx`; the extension is not case-sensitive) saves nothing and no longer adds the icon to the recent icons or opens a missing file. The save dialogs open in the first workspace folder (or the home folder). A saved `.png` is rendered at the size you set instead of being enlarged, and the icon color is applied to the svg.
- Fixed - Custom icons keep their file name: `Arrow Left.svg` is `arrow-left` (label "Arrow Left"), names in any language work, and folder names are kept as hyphenated family and category names (`My Icons` is `my-icons`). `.SVG`, `.PNG` and `.jpeg` files are found, hidden folders and symbolic links are skipped, and a png or jpg is only traced again when it changes. Custom family names that had spaces or capitals change, so favorites of those icons need to be added again.
- Improved - The icon files are 79% smaller (277 MB to 56 MB), which lowers memory use. They only hold `name`, `objectID`, `unicode`, `ranking`, `categories`, `class` and `keywords`; the label, `html`, `base64`, `react`, `vue`, `tsx` and `jsx` are generated when needed. Run `npm run compile && node scripts/minify-icons.js --write` to shrink a full icon file.
- Improved - The svg of the built-in icons is no longer stored in the icon files (56 MB to 13 MB). Each svg is its own file, `icons/<family>/<name>.svg`, and is only read when it is shown, copied, inserted, saved or exported. The converter script moves the svg of a full icon file into these files.
- Changed - The svg files are the source of truth for the built-in icons. An svg added to `icons/<family>/` shows up even without an entry in `_meta.json` (in the **others** category), and folders inside a family folder become categories. A `_meta.json` entry without an svg file is hidden.
- Added - The **Family** and **Category** filters are searchable selects: open one and type to filter the options (a family name in the Category list keeps all of its categories). Arrow keys, Enter and Escape work as in a normal select.
- Removed - The **Download Icon Archive** command. Archive `.json` files can still be loaded with `font-awesome.settings.customIconsArchivePaths`.
- Changed - A `_meta.json` is now `{ "family": "...", "icons": [...] }`: the family is stored once at the top of the file instead of on every icon. Files in the old format (a plain list of icons, each with its `family`) are still read, and a generated custom `_meta.json` in the old format is rewritten in the new one.
- Added - **Edit Icon** in the right-click menu of an icon, below the copy items: opens the icon's svg file in the editor. Reload the window after saving to see the change in the view.
- Added - **Edit Icons Meta Details** in the view title menu: pick an icon family to open its `_meta.json`. The icons reload when you save it.
- Added - Icons that sit directly in a custom icons folder (`my-icons/home.svg`) now belong to a family named after that folder, instead of `others`. Their `_meta.json` is read from that folder.
- Added - A custom icons folder (`font-awesome.settings.customIconsFolderPaths`) reads the `_meta.json` of each top-level folder. With the new `font-awesome.settings.writeCustomIconMeta` setting (off by default) the file is also created when missing and rewritten only when the svg files and its entries no longer match; edited categories and keywords are kept and used.

## v7.0.0

- **Added (new in v7):** Font Awesome Icons MCP server for searching icons and showing visual galleries in AI chat.
- Added animation controls, icon-family filtering, ZIP export, and bulk favorite removal.
- Changed favorites storage to share favorites across workspaces; switching between all icons and favorites is faster.
- Improved loading and empty-search views.
- Changed - Labels are Title Case, and the `tsx` and `jsx` snippets of Font Awesome, Bootstrap and custom icons are valid JSX.
- Changed - Custom icons only need a `name` and an `svg`.
- Removed Reset and favorite import/export commands; moved Clear Recently Used to the Command Palette.

## v6.0.0

- Added - More icon libraries and Font Awesome 7, with a redesigned, faster and smoother view
- Added - Copy / insert modes, icon hover details and an `Icon Hover` setting with a view title toggle
- Added - Favorites filter with export and import, recently used icons, and a `Manage Custom Icons Folders` command
- Improved - Keyboard navigation, screen reader support, snippet suggestions and loading speed
- Changed - The view opens in the secondary sidebar and requires VS Code 1.123.0 or later
- Removed - `Icon Snippet Tab` view, replaced by the copy / insert modes

## v5.2.3

- Fixed - Removed Font Awesome comments from svg snippets

## v5.2.2

- Fixed - Snippet React Component name is not in pascal case issue fixed
- Fixed - sort by feature
- Fixed - searching icons retuning a irrelevant icons issue fixed

## v5.2.1

- Readme update

## v5.2.0

- Fixed - view states are not preserved on reload view issue fixed
- Fixed - Icons are not preselected on reload issue fixed
- Added - up and down keyboard accessability for icon items
- Added - show number of categories for the selected icon
- Modified - Icon Archive is updated to have maximum of 10 categories for each icon

## v5.1.0

- Fixed - styling issue
- Added - left and right keyboard accessability for icon items

## v5.0.0

- Removed - `copyOnClick` and `copySnippetAs`. Double click the icon item to copy the icon or click the `copy` button
- Fixed - On switching to new Family it picks the corrects `category` and `icon`
- Fixed - Icon `Family` and `Category` count issue fixed.
- Fixed - Styling issues and optimized the code.
- Added - `Light` icons.
- Added - `tsx` and `jsx` snippets.
- Added - Now the text area can be resized vertically to view the full snippet
- Added - Now we can add or remove our favorite icons. To view only the favorite icons check the `Show Only Favorite Icons` on the menu options
- Added - Match whole word search feature.
- Added - `resetView` and `refreshView` commands.
  - `resetView` - reset all view states and renders the icons.
  - `refreshView` - just simply fetches the icons and rerenders the view

## v4.3.0

- Renamed - `font-awesome.settings.customIconsArchivePath` to `font-awesome.settings.customIconsArchivePaths`. Now we can provide multiple icon archive json paths
- Renamed - `font-awesome.settings.customIconsFolderPath` to `font-awesome.settings.customIconsFolderPaths`. Now we can provide multiple icon folder paths

## v4.2.1

- Readme update

## v4.2.0

- Fixed - Loading more icons on scroll shows Icon name even when we set to hide icon name issue fixed.
- Modified - Now snippet suggestion triggers only when we type `fa:(Ctrl+Space)`.

## v4.1.0

- Added - Save Icon as React Component with `.jsx` and `.tsx` extension;

## v4.0.0

- Fixed - Snippet not showing up issue fixed
- Fixed - Icons not added from the custom icon folder issue fixed.
- Fixed - Icon Name overflows in a grid view issue fixed.
- Renamed - `font-awesome.copyAs` to `font-awesome.copySnippetAs`
- Added - `font-awesome.settings.copyOnClick` settings. Set to true to always copy the icon snippet on clicking the icon in the list.
- Added - `font-awesome.settings.copySnippetAs` settings. Set to icon snippet type to copy on click.
- Added - Style and Category count near dropdown.
- Added - Category dropdown filters the options based on selected Style.
- Added - Invert Icon Color in the Font Awesome sidebar view.
- Modified - `font-awesome.settings.fillColor` settings default value to `currentColor`.
- Enhanced - Font Awesome sidebar view styles.

## v3.2.2

- Added - `font-awesome.settings.showSnippetSuggestion` settings. Set to false to prevent font awesome icon snippet suggestions

## v3.2.1

- Support for Mac users. Limitation for Mac users are that we cannot save the icon as `.png`.

## v3.1.1

- Reduced build size.

## v3.1.0

- Removed - Load more button and add icons automatically on scroll
- Fixed - Styling issue

## v3.0.0

- Added - sort by `Featured` and `Alphabetical`.
- Added - Toggle icon list view.
- Added - Added category dropdown.
- Added - Show or Hide `Icon Name`, `Icon Snippet Tab`, `Icon Category Badges`
- Added - Added Lay loading. Loads 180 icons at start and click `Load more` button to load more icon.
- Added - Download Icon Archive.
- Updated - Add custom icons.
- Updated - Maintain view state.
- Updated - Save icon as png in three different colors. `Black`, `Gray`, `White`.

## v2.0.0

- Fix - When icon is saved as png, clipping an image issue fixed.
- Added `font-awesome.settings.pngIconColor` settings. Helps to pik a color for an icon to save as png.

## v1.1.1

- Styling issue fix

## v1.1.0

- Reduced Bundle size
- Added - `font-awesome.settings.pngDimensions` settings. Set custom width and height to save icon as png.
- Added - `font-awesome.settings.fillColor` settings. Set custom fill color when converting custom image to svg.

## v1.0.0

- Initial Release
