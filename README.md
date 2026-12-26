<h1>
    <img src="./images/logo.png" width="32px" alt="Font Awesome extension logo" />
    <span>Font Awesome</span>
</h1>

> Browse **50,000+ free icons** from multiple popular libraries right inside VS Code.
> MCP tools let AI find and use these icons while building your pages.
> Search, copy and save icons in your preferred format, or add your own folders, archives and icon objects.

[![Buy Me a Coffee](https://r35007.github.io/Siva_Profile/images//buymeacoffee.png)](https://buymeacoffee.com/r35007)

## Preview

<img src="https://raw.githubusercontent.com/R35007/Assets/main/Font_Awesome/demo_v7.gif" width="100%" alt="Font Awesome extension preview" />

## Features

- 🎨 **50,000+ icons**: Browse Font Awesome 5–7 and many popular icon libraries.
- 🔎 **Instant search**: Search by name or keyword, then filter by library or category.
- 🤖 **AI icon tools**: MCP tools help AI find and use icons while building pages.
- 🖼️ **In-chat previews**: MCP Apps show icon galleries directly in AI chat.
- 📋 **Copy snippets**: Copy icons as HTML, React, TSX, JSX, SVG, Base64 and more.
- 🖱️ **Quick copy**: Right-click an icon to choose an available snippet.
- 💾 **Save icons**: Export icons as PNG, SVG, JSX, TSX or ZIP.
- 🖼️ **Image to SVG**: Convert PNG and JPG images to SVG or Base64.
- ⭐ **Favorites and recent**: Save favorites and revisit your 20 most recent icons.
- 📂 **Custom icons**: Add icons from your own folders, archives or objects.
- 🗂️ **Icon families**: Enable or disable families in the gallery and suggestions.
- ⚡ **Editor suggestions**: Type `fa:` and press `Ctrl+Space` to insert icon snippets.
- ⌨️ **Keyboard friendly**: Navigate, copy, insert and favorite icons using the keyboard.
- 🔃 **Sorting and labels**: Sort by featured or name, and show names or category badges.
- ✨ **Animations**: Preview animations on icons, copy their CSS, or add your own.
- ⚙️ **Easy settings**: Adjust extension options from the view title menu.

## ⚡ Snippets

Type `fa:` (or press `Ctrl+Space`) to get icon suggestions.

```text
fa:<icon-name>:<icon-library>:<snippet-type>
```

- **Example**: `fa:heart:font-awesome-7-solid:svg`
- **Library names**: lowercase, hyphenated, no spaces
- **Ranking**: exact name matches come first
- **Languages**: JS, TS, React, Vue, Svelte, Astro, HTML, PHP, Markdown, SVG, CSS and more (`font-awesome.settings.snippetSuggestionLanguages`)
- **Turn off**: **Show Suggestions** in the view title menu, or `font-awesome.settings.showSnippetSuggestion`

### Snippet types

Output for **heart** from **Font Awesome 7 - solid**:

| Type     | Inserted code                                    |
| -------- | ------------------------------------------------ |
| `class`  | `fa-solid fa-heart`                              |
| `html`   | `<i class="fa-solid fa-heart"></i>`              |
| `react`  | `<FontAwesomeIcon icon="fa-solid fa-heart" />`   |
| `vue`    | `<font-awesome-icon icon="fa-solid fa-heart" />` |
| `svg`    | Inline `<svg>` markup, no dependency             |
| `base64` | `data:image/svg+xml;base64,...`                  |

- The right-click menu also has `name`, `TSX`, `JSX` and `Unicode`
- `react` and `vue` need Font Awesome 7 packages and `library.add(faHeart)`
- Other libraries use [React Icons](https://react-icons.github.io/react-icons/) component names

## ✨ Animations

Pick an animation next to the search box to preview it on the selected and hovered icons. The copy button of an entry copies its CSS.

- **Edit**: **Edit Animations** in the view title menu opens your `animate.json`; the view updates when you save
- **Reset**: **Reset Animations** deletes your file and brings back the built-in animations
- Your file is shared by all workspaces and holds the full list, so animations added by later updates show up after a reset

Each key of the file is an animation, in dropdown order:

```json
{
  "wobble": {
    "label": "Wobble",
    "className": "animate-wobble",
    "icon": "<svg viewBox='0 0 16 16' fill='currentColor'><circle cx='8' cy='8' r='6'/></svg>",
    "css": {
      "@keyframes wobble": {
        "50%": { "transform": "rotate(15deg)" }
      },
      ".animate-wobble": { "animation": "wobble 1s ease-in-out infinite" }
    }
  }
}
```

| Property       | Description                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------- |
| `css`          | Required. Selectors and at-rules with their declarations; nesting is allowed                  |
| `label`        | Name in the dropdown; defaults to the key                                                     |
| `className`    | Added to copied and inserted snippets, next to their classes; empty adds nothing              |
| `icon`         | Inline SVG shown in the dropdown                                                              |
| `faClass`      | Added to the snippets of Font Awesome icons only (used by the built-ins, e.g. `fa-beat`)      |
| `previewSpace` | Room the large selected icon leaves for the movement; `1` is none, the default is `1.45`      |

- Target the icon in `css` with `.<className>`, or `.animate-<key>` when `className` is empty
- `className` is added to `class`, `html`, `react`, `vue`, `svg`, `jsx` and `tsx` snippets; `name`, `unicode` and `base64` cannot carry a class
- Snippets only get the class, so add the copied CSS to your project
- Saved files, `fa:` suggestions and the AI tools are not affected

## 📂 Custom icons

Your icons show up in the gallery automatically.

- **Folders**: add paths to `font-awesome.settings.customIconsFolderPaths` (`.svg`, `.png`, `.jpeg`)
- **Manage folders**: **Manage Custom Icons Folders** in the view title menu
- **Edit an icon**: right-click → **Edit Icon**, then reload the window
- **Edit metadata**: **Edit Icons Meta Details** in the view title menu

### Folder rules

- The added folder is the icon family, named after the folder
- Every folder below it is a category (`my-icons/arrows/thin/up.svg` → family `my-icons`, categories `arrows` and `thin`)
- Icons directly in the added folder go to the **others** category
- An optional `_meta.json` in the added folder adds `categories` and `keywords`
- Without one, the file is created in the extension's global storage and opened by **Edit Icons Meta Details**; the folder stays untouched unless `font-awesome.settings.writeCustomIconMeta` is on

### Icon format

An icon needs only a `name` and an `svg`. Labels and snippets are generated for you.

```json
{ "family": "my-icons", "icons": [{ "name": "home", "categories": ["buildings"], "keywords": ["house"] }] }
```

### Adding built-in icons

Drop an `.svg` into `icons/<family>/` and reload. No `_meta.json` entry needed.

- File name is the icon name, folder is the family
- Sub-folders become categories (`icons/bootstrap/shapes/square.svg` → `shapes`)
- Icons without metadata go to the **others** category
- Add a `_meta.json` entry for keywords, class or unicode

## 🛠️ Building and packaging

- `npm ci` installs exact dependencies
- `npm run compile` builds with esbuild (with source maps)
- `npm run watch` rebuilds on every change and reads loose svg files
- `npm run clean` removes the build output
- `vscode:prepublish` creates the minified build and packs svgs per family
- `npx @vscode/vsce ls` lists the package contents
- One package works on Windows, macOS and Linux

## 🤖 AI chat tools

The **Font Awesome Icons** MCP server lets AI chat look up real icons instead of guessing. VS Code asks you to trust it on first start. Check it with **MCP: List Servers**.

| Tool                                   | What it does                                                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `fa_search_icons`                      | Finds icons by `name` and returns snippets. Optional `family`, `category`, `snippetType`, `offset`              |
| `fa_show_icons`                        | Shows a visual icon gallery in chat with **Copy SVG** buttons. Optional `family`, `category`, `limit`, `offset` |
| `fa_list_icon_families_and_categories` | Lists families and categories                                                                                   |

- Just ask for an icon in chat
- Max 5 icons per `fa_search_icons` call, use `offset` to page
- Disabled families are never returned, custom icons are included
- Turn off with `font-awesome.settings.enableMcpServer`

### Autocomplete in MCP clients

| Item                                                                | Returns                         |
| ------------------------------------------------------------------- | ------------------------------- |
| Prompt `fa_find_icon` (`name`, `family`, `category`, `snippetType`) | Up to 5 matching snippets       |
| `fontawesome-icons:///{family}/{category}.json`                     | Icons of a category             |
| `fontawesome-icons:///{family}/{category}/{iconName}.json`          | One icon with details           |
| `fontawesome-icons:///{family}/{category}/{iconName}.{snippetType}` | Exact snippet, e.g. `heart.svg` |

- Use category `all` to search every category
- Copilot chat uses the tools, not MCP prompts or resources
- Try it with `npm run mcp:inspect`

## ⚙️ Settings

| Setting                                            | Description                                    |
| -------------------------------------------------- | ---------------------------------------------- |
| `font-awesome.settings.showSnippetSuggestion`      | Show suggestions when typing `fa:`             |
| `font-awesome.settings.snippetSuggestionLanguages` | Language IDs where `fa:` suggests icons        |
| `font-awesome.settings.showIconHover`              | Show icon details on hover or focus            |
| `font-awesome.settings.showAnimations`             | Show view animations                           |
| `font-awesome.settings.disabledIconFamilies`       | Families to hide from the view and suggestions |
| `font-awesome.settings.enableMcpServer`            | Enable the AI chat MCP server                  |
| `font-awesome.settings.pngIconColor`               | Icon color when saving as `.png`               |
| `font-awesome.settings.pngDimensions`              | Width and height of the saved `.png`           |
| `font-awesome.settings.fillColor`                  | SVG fill color when converting an image        |
| `font-awesome.settings.customIconsFolderPaths`     | Folders with your custom icons                 |
| `font-awesome.settings.writeCustomIconMeta`        | Keep `_meta.json` inside custom folders        |

## 🩺 Troubleshooting

- **Replay the walkthrough**: **Font Awesome: Getting Started**
- **See problems**: **Font Awesome: Show Log**
- **Empty view?** It explains why and offers reload, log, add folder and manage families buttons

## 👤 Author

Sivaraman - [sendmsg2siva.siva@gmail.com](mailto:sendmsg2siva.siva@gmail.com)

## 📄 License

MIT

## Enjoy! 🎉
