## Unreleased

- Fixed - After an icon snippet is inserted, the keyboard focus moves back to the editor so you can keep typing at the cursor instead of staying in the icon view

- Fixed - Snippet suggestions no longer contain spaces. The icon style is hyphenated, e.g. `fa:heart:font-awesome-7-solid:svg`, so typing a suggestion is no longer cut off at the first space

- Changed - The compact (grid) view uses wider columns (at least 120px) when the view is wider than 600px

- Fixed - Switching between **Show Only Favorites** and **Show All Icons** no longer re-reads every icon file from disk, quick switches are merged into one page build, and the view no longer rebuilds its whole page each time it is shown again. This stops the view from freezing and the window from closing
- Fixed - Saved family and category filters that do not exist in the favorites no longer leave the favorites view empty

- Changed - **Add Custom Icons Folder** is now **Manage Custom Icons Folders**. It opens a multi-select list of the configured folders (all ticked) followed by a **Browse for a folder to add...** entry; unticked folders are removed and browsed folders are added

- Added - After **Export Favorite Icons** or **Download Icon Archive** saves a file, a notification offers an **Open File** button. The archive is no longer opened automatically
- Fixed - The suggestions entry in the view title menu now shows a check mark while it is on. It is renamed from `Snippet Suggestions` to `Show Suggestions`, and follows the `showSnippetSuggestion` setting even when it is changed in the Settings editor

- Added - A loader with no text shows a hand-picked set of solid icons, reshuffled on every refresh and switched randomly, animated with the View Transitions API, until the view has fully loaded. The icon is large and changes every 0.75 seconds, and the loader also appears as soon as **Refresh** is pressed. The icon data is now parsed in small slices so the loader keeps animating
- Added - `Export Favorites` and `Import Favorites` commands in the view title menu. Imported favorites are merged and icons that are no longer available are reported
- Added - `Show Recent Icons` and `Clear Recent Icons` commands. The last 20 copied, inserted or saved icons are listed in a quick pick
- Improved - The icon list is a single tab stop with arrow key, `Home` and `End` navigation. The favorite button of the active icon stays reachable with `Tab`, and icon cards announce their family and favorite state
- Fixed - Custom icon loading no longer fails when settings are unset or the wrong type. A bad folder, archive or icon is skipped and one warning lists what was skipped
- Fixed - Converting an image to SVG now reports a clear error instead of failing silently or adding a blank icon
- Fixed - `Show icon name` and `Show category badge` are kept across restarts instead of being reset on activation
- Improved - Typing `fa:` no longer builds every icon suggestion. Suggestions are filtered by what you type and limited to 300 items

- Changed - Every dropdown label (family, category, category group, snippet type) now starts with a capital letter, including `All`. The label is built in the markup, so the selected value in the closed dropdown matches the open list. Family names such as `Font Awesome 7 - brand` keep their own spelling

- Changed - Built-in icons are now loaded dynamically from every `*.json` file in the `icons` folder (for example `icons/bootstrap.json`). Each file's icons appear in the family list and category groups without any code change. A family missing in an icon falls back to the file name

- Fixed - Long dropdown values (for example `Font Awesome 7 - solid`) stay on one line and end with an ellipsis instead of wrapping and breaking the header
- Changed - The built-in families are renamed to `Font Awesome 7 - brand`, `Font Awesome 7 - regular`, `Font Awesome 7 - solid` and `Font Awesome 6 - light`. The icon files are renamed to match (`icons/font-awesome-7-brand.json` etc.) and saved favorites, the selected icon and the family filter are migrated automatically

- Changed - Removed the deprecated `@vscode/webview-ui-toolkit`. The sidebar now uses native HTML elements styled with VS Code theme CSS variables
- Changed - Minimum VS Code version is now 1.123.0
- Improved - Split the webview script into ES modules and replaced SCSS with plain CSS
- Added - Favorite star button in the view title to show only the favorite icons
- Added - `Mode` (copy / insert) and `Type` (name, svg, base64 etc.) options. Clicking an icon card copies or inserts the snippet at the cursor
- Changed - The big icon now sits next to the family / category dropdowns. It is hidden in the mobile view
- Changed - Compact header: the icon name row is removed and `Mode`, `Type` and `Size` share one row
- Changed - `Mode` is now a `Copy | Insert` segmented toggle so it no longer looks like an action button. The `A-` / `A+` buttons sit next to the size label
- Changed - The `Size` control wraps below `Mode` and `Type` when the view is narrow, and the header never scrolls horizontally
- Changed - In the extra small view (400px and below) the size buttons are hidden and the `Type` dropdown fills the row
- Added - Filtering, searching, switching family / category, changing the sort and switching between the staggered, list and compact views now animate the icon cards with the View Transitions API. The animation is skipped when reduced motion is requested
- Changed - The Category dropdown is grouped by family. Picking a category under a family heading while Family is "all" also selects that family
- Fixed - Clicking the already checked `Feature` / `Alphabetical` entry in the `Sort` menu no longer flips to the other sort, and the saved sort is kept after a restart
- Changed - The view toggle button shows the icon of the view it switches to (staggered, list, compact) and its tooltip reads "Switch to staggered / list / compact view"
- Changed - The icon tooltip appears faster on hover (120ms instead of 400ms)
- Changed - The download and reset commands moved from the view title toolbar to the last group of the view title `...` menu, below Sort. The favorites star, save and refresh stay in the toolbar
- Changed - The size slider track is filled up to the current value, and the `Type` dropdown is compact so the size control (slider or `A-` / `A+`) shares its row. The `A-` / `A+` buttons are shown without the size label
- Added - Star button on the top right of a hovered icon card to toggle a favorite without copying or inserting
- Added - Hover / focus tooltip on icon cards (name, class, unicode, family and categories) using CSS anchor positioning. The tooltip stays open while the pointer is over it, has an active color outline and a collapsed snippet accordion for the selected snippet type
- Changed - The size slider shows a focus ring on its thumb instead of the whole track. In the mobile view it is replaced by `A-` / `A+` buttons
- Changed - Category badges are hidden by default. Use the view menu to show them
- Changed - The view now opens in the secondary sidebar by default
- Changed - Category badges show one line with a `•••` / `Show less` toggle instead of expanding on hover. More spacing in the header
- Removed - `Icon Snippet Tab` view and its toggle. Double click to copy is replaced by the `Mode` option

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
