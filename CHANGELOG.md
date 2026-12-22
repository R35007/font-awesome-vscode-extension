## v6.1.0

- Added - `Animations` view title toggle and `showAnimations` setting to turn off the heavy view animations (gliding icons, scroll progress bar, loader icon swaps) and keep only simple color and size transitions, like reduced motion
- Removed - `Reset` view title command and the right-click `Copy` menu on icons (use the snippet type dropdown to pick the format)
- Improved - No scrollbar is shown while the loading indicator is visible
- Added - `Enable or Disable Icon Families` view title command and `disabledIconFamilies` setting to remove icon families from the view and the snippet suggestions
- Added - `Download Icons as ZIP` view title command that saves the icons shown by the current filters (family, category, search, favorites) as `<Family>/<category>/<icon>.svg`, or every icon when nothing is filtered; a dialog first shows the icon, category and family counts and offers three layouts (`All Categories`, `Unique Only`, `Flat`), and afterwards shows the saved icon counts per family and category with a `Show in File Explorer` button
- Added - `Remove All Favorite Icons` view title command
- Removed - `Export Favorite Icons` and `Import Favorite Icons` commands
- Changed - `Clear Recently Used Icons` is no longer in the view title menu; it is still available from the Command Palette
- Improved - When the filters match no icons, a large faint watermark icon (a different random one each time) and a short message are shown instead of an empty view
- Improved - Switching between all icons and the favorites is instant, because it filters the loaded icons like the family and category filters instead of rebuilding the view
- Changed - Favorites are stored as a small `favorites.json` in the extension's global storage, so they are shared by all workspaces (existing favorites are migrated)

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
