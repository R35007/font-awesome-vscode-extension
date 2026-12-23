<h1>
    <img src="./images/logo.png" width="32px" alt="Font Awesome extension logo" />
    <span>Font Awesome</span>
</h1>

> Browse **50,000+ icons** from Font Awesome and other popular libraries right inside VS Code.
> MCP tools let AI find and use these icons while building your pages.
> Search, copy and save icons in your preferred format, or add your own folders, archives and icon objects.

[![Buy Me a Coffee](https://r35007.github.io/Siva_Profile/images//buymeacoffee.png)](https://buymeacoffee.com/r35007)

## Preview

<img src="https://raw.githubusercontent.com/R35007/Assets/main/Font_Awesome/demo_v7.gif" width="100%" alt="Font Awesome extension preview" />


## Features

- 🎨 **50,000+ icons**: Browse Font Awesome 5–7 and many popular icon libraries.
- 🔎 **Instant search**: Search by name or keyword, then filter by library or category. The library and category lists are searchable: open one and type to narrow it down.
- 🤖 **AI icon tools**: MCP tools help AI find and use icons while building pages.
- 🖼️ **In-chat previews**: MCP Apps show icon galleries directly in AI chat.
- 📋 **Copy snippets**: Copy icons as HTML, React, TSX, JSX, SVG, Base64 and more.
- 🖱️ **Quick copy**: Right-click an icon to choose an available snippet.
- 💾 **Save icons**: Export icons as PNG, SVG, JSX, TSX or ZIP.
- 🖼️ **Image to SVG**: Convert PNG and JPG images to SVG or Base64.
- ⭐ **Favorites and recents**: Save favorites and revisit your 20 most recent icons. Favorites are included in VS Code Settings Sync (turn on **UI State** in the Settings Sync configuration), so they follow you to your other machines. Recent icons stay on the machine.
- 📂 **Custom icons**: Add icons from your own folders, archives or objects.
- 🗂️ **Icon families**: Enable or disable families in the gallery and suggestions.
- ⚡ **Editor suggestions**: Type `fa:` and press `Ctrl+Space` to insert icon snippets.
- ⌨️ **Keyboard friendly**: Navigate, copy, insert and favorite icons using the keyboard.
- 🔃 **Sorting and labels**: Sort by featured or name, and show names or category badges.
- ⚙️ **Easy settings**: Adjust extension options from the view title menu.

## Snippets

Type `fa:` in a JavaScript, TypeScript, React, Vue, Svelte, Astro, HTML, Handlebars, Razor, PHP, Markdown, SVG, XML, CSS, SCSS, Less or Sass file to see the icon snippets (or press `Ctrl+Space`). Exact icon names are listed first. The languages are set in `font-awesome.settings.snippetSuggestionLanguages`.

```text
fa:<icon-name>:<icon-library>:<snippet-type>
```

The library name is lowercase and hyphenated without spaces, for example `fa:heart:font-awesome-7-solid:svg`. Start typing a name, library or type to narrow the list down.

### Snippet types

Here is what you get for the **heart** icon from **Font Awesome 7 - solid**:

| Type     | Suggestion                             | Inserted code                                      |
| -------- | -------------------------------------- | -------------------------------------------------- |
| `class`  | `fa:heart:font-awesome-7-solid:class`  | `fa-solid fa-heart`                                |
| `html`   | `fa:heart:font-awesome-7-solid:html`   | `<i class="fa-solid fa-heart"></i>`                |
| `react`  | `fa:heart:font-awesome-7-solid:react`  | `<FontAwesomeIcon icon="fa-solid fa-heart" />`     |
| `vue`    | `fa:heart:font-awesome-7-solid:vue`    | `<font-awesome-icon icon="fa-solid fa-heart" />`   |
| `svg`    | `fa:heart:font-awesome-7-solid:svg`    | Full inline `<svg>` markup, no dependency required |
| `base64` | `fa:heart:font-awesome-7-solid:base64` | `data:image/svg+xml;base64,...`                    |

The `class`, `html`, `react` and `vue` snippets of the Font Awesome 7 and Font Awesome 6 - light libraries use the icon's `fa-<style> fa-<name>` class, also for icons that have no class stored. `<FontAwesomeIcon icon="fa-solid fa-heart" />` takes the class as a string, as supported by Font Awesome 7 (`@fortawesome/fontawesome-svg-core` 7 with `@fortawesome/react-fontawesome` 3 or `@fortawesome/vue-fontawesome` 3), and the icon must be added to the library first (`library.add(faHeart)`). The other libraries use the component names of [React Icons](https://react-icons.github.io/react-icons/) (`import { FaHome } from "react-icons/fa"`; `fa6` for Font Awesome 6), or your own component for the TSX and JSX snippets. Icon names in other scripts (for example Japanese) are kept in the component name.

The same snippets work for every library. Try `fa:0-circle:bootstrap:svg` or `fa:fill-alert:ant-design:svg`.

The right-click menu on an icon also offers `name`, `TSX`, `JSX` and `Unicode` (for example `f004`).

> Tip: Turn suggestions off with **Show Suggestions** in the view title menu, or set `font-awesome.settings.showSnippetSuggestion` to `false`.

## Custom icons

Bring your own icons and they will show up automatically in the gallery.

- Select **Manage Custom Icons Folders** from the view title menu to remove folders you no longer want (trash icon on each folder), or to browse for new ones.
- Right-click an icon and choose **Edit Icon** (below the copy items) to open its svg file and edit it. Reload the window after saving to see the change in the view.
- Select **Edit Icons Meta Details** from the view title menu to pick an icon family and edit its `_meta.json` (categories, keywords, ...). The icons are reloaded when you save the file.
- Add folder paths in `font-awesome.settings.customIconsFolderPaths`. The folders can contain `.jpeg`, `.png` or `.svg` icons. Each top-level folder is an icon family, and the icons that sit directly in the folder you add (no family folder) are one more family named after that folder. A `_meta.json` that is in the folder is read for the `categories` and `keywords` of its icons. Your folders are not changed unless you turn on `font-awesome.settings.writeCustomIconMeta`: then a `_meta.json` that lists the svg icons of the folder is created in it when it is missing, and rewritten when its icons no longer match the svg files (one was added, removed or renamed). Icons that are still there keep their `categories` and `keywords`, so you can edit them by hand. A file that cannot be parsed is never overwritten, and if the folder is read-only the icons still load.
- Add archive paths in `font-awesome.settings.customIconsArchivePaths`. The archives are `.json` files such as `archive.json`.
- Provide an icon object in `font-awesome.settings.customIcons`.

An icon needs only a `name` and an `svg`. The label (Title Case of the name) and the `html`, `base64`, `react`, `vue`, `tsx` and `jsx` snippets are generated when you copy or insert the icon. Add any of these fields to an icon to use your own value instead.

A `_meta.json` looks like `{ "family": "my-icons", "icons": [{ "name": "home", "categories": ["buildings"], "keywords": ["house"] }] }`. The family is given once at the top, not on each icon. Files in the older format (a plain list of icons, each with a `family`) are still read.

The built-in icons are different: their svg is not in the `icons/<family>/_meta.json` files but next to them in `icons/<family>/<name>.svg`, and is read when it is needed.

### Adding built-in icons

The svg files in `icons/` are the source of truth. Drop an `.svg` file into `icons/<family>/` and it shows up in the view, in the AI chat tools and in the `fa:` suggestions after a reload; no `_meta.json` entry is needed.

- The file name (without `.svg`) is the icon name, and the folder is the family.
- An icon that has no entry in `_meta.json` gets its label from its name and is listed in the **others** category.
- Folders inside a family folder are categories: `icons/bootstrap/shapes/square.svg` is in `shapes`, and `icons/bootstrap/shapes/filled/circle.svg` is in `shapes` and `shapes-filled`.
- Add the icon to `_meta.json` to give it keywords, a CSS class or a unicode value. Its categories are then the ones from `_meta.json` plus the ones from its folders.
- An entry in `_meta.json` without an svg file is hidden, unless the entry has an `svg` of its own.
- When a family has the same icon name in two folders, the first path in alphabetical order is used.

## Building and packaging

Run `npm ci` to install the exact dependency versions from `package-lock.json`, then `npm run compile` to build. The build (`scripts/build.mjs`, esbuild) bundles the extension, the MCP server and the webview (`media/*.js`, `media/main.css`) into `out/extension.js`, `out/mcp/server.js` and `out/webview/`, so the package contains no `node_modules`; every library is a dev dependency. A normal build and a package are minified and have no source map; only `npm run compile` and `npm run watch` write source maps. `npm run watch` rebuilds on every change. `npm run clean` removes the build output, and `vscode:prepublish` runs it and creates the minified build before every package so that no stale files are shipped.

The production build also packs the built-in svg files into one compressed file per family in `icons/.packs` (about 70 files instead of 56,000), and the package leaves the loose svg files out. `npm run compile` and `npm run watch` delete the packs and read the loose svg files, so edits to `icons/` take effect right away. The `_meta.json` files always stay loose.

Check what a package contains with `npx @vscode/vsce ls`. The `svgs/`, `scripts/` and `docs/` folders are left out on purpose. Nothing in the package is platform specific, so one package works on Windows, macOS and Linux.

## AI chat tools

The extension adds a **Font Awesome Icons** MCP server, so AI chat can look up real icon snippets instead of guessing them. VS Code asks you to trust the server the first time it starts. Check it with **MCP: List Servers**.

| Tool                                   | Description                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fa_search_icons`                      | Finds icons by `name` (required) and returns their snippets. Optional `family` and `category` (default `all`), `snippetType` (`svg`, `base64`, `react`, `tsx`, `jsx`, `class`, `html`, `vue`, `unicode`, `name`; default `svg`) and `offset`                                                                                                                                                                                                 |
| `fa_show_icons`                        | Shows the matching icons as a visual gallery in chat when you ask to see or preview an icon. Each icon has a **Copy SVG** button, and hovering (or focusing) it shows its name, family, categories, class, unicode, keywords and snippet types. Optional `family`, `category` (default `all`), `limit` (default 6, up to 48; the gallery says how many more matched) and `offset`. Hosts without MCP Apps support get the icon names as text |
| `fa_list_icon_families_and_categories` | Lists the available families and their categories                                                                                                                                                                                                                                                                                                                                                                                            |

- The server tells the model when and how to use these tools, so asking for an icon in chat is enough.
- Use the category `all` (the default) to search every category of a family. A category is only needed to search a specific one. The resource templates accept `all` too.
- At most 5 icons are returned per call. The reply says how many more matched, and `offset` pages through them.
- Icons from the families in `font-awesome.settings.disabledIconFamilies` are never returned. Your custom icons are included.
- Set `font-awesome.settings.enableMcpServer` to `false` to turn the tools off.

### Autocomplete in MCP clients

MCP only lets clients autocomplete the arguments of **prompts** and **resource templates**, not of tool arguments. So the server also offers these, with autocomplete for the family, category, icon name and snippet type:

| Item                                                                | Returns                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Prompt `fa_find_icon` (`name`, `family`, `category`, `snippetType`) | Up to 5 matching snippets                                           |
| `fontawesome-icons:///{family}/{category}.json`                     | The icons of a category (without snippets)                          |
| `fontawesome-icons:///{family}/{category}/{iconName}.json`          | One icon with all its details                                       |
| `fontawesome-icons:///{family}/{category}/{iconName}.{snippetType}` | The exact snippet as a file, for example `heart.svg` or `heart.tsx` |

The family comes after three slashes because family names contain spaces, which VS Code cannot keep in the part of a URL that follows `//`. Use the category `all` to search every category of a family.

Disabled icon families are left out here too. Copilot chat in VS Code does not show MCP prompts and resources, but it uses the tools.

To try the server with the MCP Inspector, run `npm run mcp:inspect`.

## Settings

| Setting                                         | Description                                                                                                                                                                        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `font-awesome.settings.showSnippetSuggestion`   | Show icon suggestions when typing `fa:`                                                                                                                                            |
| `font-awesome.settings.snippetSuggestionLanguages` | The language IDs of the files where `fa:` suggests icons |
| `font-awesome.settings.showIconHover`           | Show icon details on hover or keyboard focus; when disabled, show the icon name in a native tooltip. Also toggle from the view title menu                                          |
| `font-awesome.settings.showAnimations`          | Show the view animations (gliding icons, loader icon swaps). When disabled, scroll progress and simple color and size changes remain visible. Also toggle from the view title menu |
| `font-awesome.settings.disabledIconFamilies`    | Icon families to leave out of the view and the `fa:` suggestions. Also set from **Enable or Disable Icon Families** in the view title menu                                         |
| `font-awesome.settings.enableMcpServer`         | Let AI chat look up icon snippets through the **Font Awesome Icons** MCP server                                                                                                    |
| `font-awesome.settings.pngIconColor`            | Icon color used when saving an icon as `.png`                                                                                                                                      |
| `font-awesome.settings.pngDimensions`           | Width and height of the saved `.png`                                                                                                                                               |
| `font-awesome.settings.fillColor`               | SVG fill color used when converting an image to `svg`                                                                                                                              |
| `font-awesome.settings.customIconsFolderPaths`  | Folders that contain your custom icons                                                                                                                                             |
| `font-awesome.settings.customIconsArchivePaths` | Archive `.json` files that contain your custom icons                                                                                                                               |
| `font-awesome.settings.customIcons`             | Custom icons object                                                                                                                                                                |

## Troubleshooting

When a first-time walkthrough is wanted again, run **Font Awesome: Getting Started** from the Command Palette. If the view has no icons to show, it explains why and offers buttons to reload the icons, open the log, add a custom icons folder or manage the icon families.

Run **Font Awesome: Show Log** from the Command Palette to open the **Font Awesome** output channel. It lists icons and folders that could not be read, files that could not be saved and similar problems.

## Author

Sivaraman - [sendmsg2siva.siva@gmail.com](mailto:sendmsg2siva.siva@gmail.com)

## License

MIT

## Enjoy! 🎉
