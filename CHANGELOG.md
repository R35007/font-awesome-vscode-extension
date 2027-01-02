## v9.0.0

- **Animations:** Browse 230+ animations in a dedicated view. Search, filter,
  preview, favorite, edit and copy CSS, with controls for timing and playback.
  The Icons view also has an animation picker and CSS copy button.
- **Compare and browse:** Compare icons or animations side by side, use the new
  Roomy layout, and randomize or shuffle either view. Context menus offer actions
  such as saving and revealing icons.
- **AI tools:** Search and retrieve animations, and preview animated icons in the
  MCP gallery. Icon and animation tool groups can be enabled separately.
- **Improvements:** Smoother interactions, rendering and performance across both
  views.
- **Settings:** Added `font-awesome.settings.randomizeShuffle`.
- **Breaking settings:** View-menu toggles, including suggestions, tooltips,
  reduced motion, comparison sync, MCP tools and control visibility, were
  removed from Settings. Set them in the view title menus instead; choices
  persist across VS Code restarts on this machine. Previous setting values,
  including `showAnimations` and `enableMcpServer`, are not migrated.
- **Breaking MCP changes:** Only protocol version `2026-07-28` is supported.
  `fa_search_icons` now returns discovery metadata; use `fa_get_icons` for
  snippets. `fa_show_icons` requires exact icon names and families.
- **Legacy data:** Older favorites, recents and workspace-only view preferences
  that have not yet been migrated are no longer imported. Upgrade through v8
  first, and change view preferences there to save them globally.

## v8.2.0

- **Performance:** The icon list now keeps only the icons near the screen in memory
  while you scroll, so long lists stay smooth. Icons that scroll far out of view are
  removed and loaded again when you return.

- **Breaking:** A custom icons folder is now one icon family named after the folder, and
  every folder inside it is a category (before, the first sub-folder was the family).
  The `_meta.json` is read from the added folder, not from its sub-folders, and favorites
  of custom icons in the old families must be added again.

## v8.1.0

- **Breaking:** Removed the `font-awesome.settings.customIconsArchivePaths` and
  `font-awesome.settings.customIcons` settings. Add your icons to a folder listed in
  `font-awesome.settings.customIconsFolderPaths` instead (`.svg`, `.png`, `.jpeg`).
- **Changed:** Updated the README and package categories.

## v8.0.0

- **New feature:** Favorites now sync across machines with VS Code Settings Sync.
  Also added a Getting Started walkthrough, searchable icon filters, and metadata
  editing.
- **Performance:** Reduced the packaged extension from about 56 MB to 13 MB.
  Extension startup code is read about 50x faster, and icon updates refresh only
  changed families while preserving view state.
- **More efficient:** Bundled and minified the extension, MCP server, and webview;
  icon assets are packed by family, and image tools load only when needed.
- **Breaking:** Removed the Download Icon Archive command. Custom icon family names
  are now normalized, so favorites for renamed custom families must be added again.
- **Changed:** Custom `_meta.json` files now use `{ "family": "...", "icons": [...] }`.
  The previous format remains readable. Editing a built-in icon opens an unsaved SVG.
- **Fixes and improvements:** Improved loading and error messages, settings,
  snippets, custom icons, saving/export, MCP/ZIP behavior, and keyboard access.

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
