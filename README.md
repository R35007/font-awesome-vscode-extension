<h1>
    <img src="./images/logo.png" width="32px" alt="Font Awesome extension logo" />
    <span>Font Awesome</span>
</h1>

> Browse **55,000+ free icons** and **230+ CSS animations** right inside VS Code.
> Preview, copy and save icons, or copy animation CSS for your own elements.
> MCP tools let AI chat find real icons and animations while you build.

<a href="https://buymeacoffee.com/r35007"><img src="https://r35007.github.io/Siva_Profile/images//buymeacoffee.png" width="120" alt="Buy Me a Coffee" align="absmiddle" /></a> If this extension saves you time, consider contributing. Even **$1** helps me improve it and create more useful extensions.

💡 Have a suggestion or found a bug? [Open an issue](https://github.com/R35007/font-awesome-vscode-extension/issues/new). I'll review it and release a fix if needed.

## Preview

<img src="https://raw.githubusercontent.com/R35007/Assets/main/Font_Awesome/demo_v7.gif" width="100%" alt="Font Awesome extension preview" />

## Features

Open **Font Awesome** in the Secondary Side Bar. It has two views: **Icons** and **Animations**.

- 🎨 **Large icon catalog**: Font Awesome 5–7, Material, Bootstrap, Lucide, Tabler, Phosphor and more.
- ✨ **Animations view**: Browse, tune and copy CSS animations.
- 🔎 **Search and filter**: Find by name or keyword, then narrow by category or icon family.
- 📋 **Copy or insert**: Class, HTML, React, Vue, TSX, JSX, SVG, Base64 and more.
- 💾 **Export icons**: Save as SVG, PNG, JSX or TSX, or download the listed icons as a ZIP.
- 🆚 **Compare**: Pin an icon or animation next to your current selection.
- ⭐ **Favorites and recent**: Keep favorites and revisit the last 20 items used.
- 📂 **Custom icons**: Add your own SVG, PNG and JPEG folders.
- 🤖 **AI tools**: MCP tools for icons and animations, with an in-chat gallery.
- 🧩 **Your layout**: Four layouts, adjustable size, color invert and sort options.

**Keyboard**: arrow keys move, `Enter` or `Space` copies or inserts, `F` favorites, `Delete` removes a recent item.

## ⚡ Snippets

Type `fa:` in your code to get icon suggestions.

```text
fa:<icon-name>:<icon-library>:<snippet-type>
```

- **Example**: `fa:heart:font-awesome-7-solid:svg`
- **Suggested types**: `class`, `html`, `react`, `vue`, `svg`, `base64`
- **Languages**: JS, TS, React, Vue, Svelte, Astro, HTML, PHP, Markdown, CSS and more
- **Turn off**: **Show Suggestions** in the Icons view title menu

### Snippet types

Output for **heart** from **Font Awesome 7 - solid**:

| Type      | Output                                           |
| --------- | ------------------------------------------------ |
| `class`   | `fa-solid fa-heart`                              |
| `html`    | `<i class="fa-solid fa-heart"></i>`              |
| `react`   | `<FontAwesomeIcon icon="fa-solid fa-heart" />`   |
| `vue`     | `<font-awesome-icon icon="fa-solid fa-heart" />` |
| `unicode` | `f004`                                           |
| `svg`     | Inline `<svg>` markup                            |
| `base64`  | `data:image/svg+xml;base64,...`                  |

- The view and right-click menu also offer `name`, `TSX` and `JSX`
- Not every icon supports every type
- `react` and `vue` need the Font Awesome packages and `library.add(...)`
- Many other libraries use [React Icons](https://react-icons.github.io/react-icons/) style component names

## ✨ Animations

The **Animations** view has **230+ CSS animations** in 20 categories, such as entrance, exit, loader, attention and 3D.

- **Copy**: Click a card to copy its CSS
- **Tune**: Set duration, delay, easing, iterations and direction
- **Preview**: Try it on the icon selected in the Icons view
- **Playback**: **Play All** and **Pause on Hover** in the view title menu
- **Organize**: Search, filter, favorite, sort or shuffle

### Use it on any element

The copied code is plain CSS, so it is not limited to icons.

1. Copy an animation, for example **Beat**.
2. Paste the CSS into your stylesheet.
3. Add its class to your element. Built-ins use `animate-<id>`.

```html
<button class="animate-beat">Subscribe</button>
```

### Good to know

- Some animations, such as **Draw** and **Light Trace**, need an inline SVG
- Transforms do not apply to inline elements like `<span>`, so use `display: inline-block`
- Your tuned values are included in the copied CSS
- **Pause on Hover** is on by default and adds a `:hover` rule to the CSS
- Entrance and exit previews repeat, but the copied CSS does not unless you set **Iterations**
- The copied CSS has no `prefers-reduced-motion` rule, so add your own

### Animate icon snippets

Pick an animation next to the search box in the **Icons** view.

- The selected and hovered icons preview it
- Copied and inserted snippets get the animation class, where the type supports classes
- Built-ins in the `fontawesome` category add `fa-*` classes, for Font Awesome icons only
- Snippets do not include the CSS: copy it from the dropdown, or use Font Awesome's stylesheet for `fa-*`

### Customize

- **Edit**: **Edit Animations** opens your `animate.json`, and the views update on save
- **Reset**: Run **Font Awesome: Reset Animations** to delete your file
- Your entries override built-ins with the same id, and new built-ins still appear
- Set `"hidden": true` to remove a built-in

```json
{
  "wobble": {
    "label": "Wobble",
    "className": "animate-wobble",
    "categories": ["attention"],
    "css": {
      "@keyframes wobble": {
        "50%": { "transform": "rotate(15deg)" }
      },
      ".animate-wobble": { "animation": "wobble 1s ease-in-out infinite" }
    }
  }
}
```

| Property       | Description                                                         |
| -------------- | ------------------------------------------------------------------- |
| `css`          | Required, unless `hidden`. Selectors and at-rules with declarations |
| `label`        | Display name. Defaults to the id in title case                      |
| `className`    | Class your CSS targets. If empty, target `.animate-<id>`            |
| `categories`   | Used by the category filter                                         |
| `keywords`     | Extra search words                                                  |
| `icon`         | Inline SVG used for the preview                                     |
| `faClass`      | Class added to Font Awesome snippets only                           |
| `previewSpace` | Room around the large preview. `1` is none, default is `1.45`       |
| `hidden`       | `true` removes a built-in                                           |

Ids use lowercase letters, digits and `-`.

## 📂 Custom icons

Use **Custom Icon Folders** in the Icons view title menu.

- **Formats**: `.svg`, `.png`, `.jpg`, `.jpeg`
- **PNG and JPEG**: Traced into single-color SVGs using `fillColor`
- **Edit**: Right-click an SVG icon → **Edit Icon**, then **Refresh**
- **Metadata**: **Edit Icons Meta Details** changes categories and keywords

### Folder rules

- The added folder is the icon family
- Sub-folders become categories
- Files in the added folder itself go to **others**
- Keep file names unique within a family

### Metadata

A `_meta.json` applies to SVG icons:

```json
{ "family": "my-icons", "icons": [{ "name": "home", "categories": ["buildings"], "keywords": ["house"] }] }
```

- By default it is created in the extension's global storage, so your folder stays unchanged
- A `_meta.json` already in your folder is used instead
- Enable `writeCustomIconMeta` to create it in your folder

## 🛠️ Building and packaging

- `npm ci` installs exact dependencies
- `npm run compile` type-checks and builds with source maps
- `npm run watch` rebuilds on change
- `npm run lint` lints the source
- `npm run test:icons` and `npm run test:animations` run tests
- `npm run clean` removes build output
- `vscode:prepublish` creates the minified build and packs the SVGs per family
- `npx @vscode/vsce ls` lists the package contents

To add a built-in icon, drop an `.svg` into `icons/<family>/`. Sub-folders become categories.

## 🤖 AI chat tools

The **Font Awesome Icons** MCP server gives AI chat real icons and animations instead of guesses. Check it with **MCP: List Servers**.

| Tool                                   | What it does                                 |
| -------------------------------------- | -------------------------------------------- |
| `fa_search_icons`                      | Finds icon names and families                |
| `fa_get_icons`                         | Returns snippets for the chosen icons        |
| `fa_show_icons`                        | Shows an icon gallery, optionally animated   |
| `fa_list_icon_families_and_categories` | Lists icon families and categories           |
| `fa_search_animations`                 | Finds animations                             |
| `fa_get_animations`                    | Returns animation CSS and class names        |

- Just ask, for example _"Show me heart icons with the bounce animation"_
- Searches return 5 results by default
- Custom icons and animations are included
- Disabled icon families are never returned
- Toggle **MCP Icon Tools** and **MCP Animation Tools** from their view title menus

### Autocomplete in MCP clients

| Item                                                                | Returns                |
| ------------------------------------------------------------------- | ---------------------- |
| Prompt `fa_find_icon` (`name`, `family`, `category`, `snippetType`) | Matching icons         |
| `fontawesome-icons:///{family}/{category}.json`                     | Icons of a category    |
| `fontawesome-icons:///{family}/{category}/{iconName}.json`          | One icon with details  |
| `fontawesome-icons:///{family}/{category}/{iconName}.{snippetType}` | One snippet of an icon |

- Use category `all` to search every category
- Try it with `npm run mcp:inspect`

## ⚙️ Settings

All settings start with `font-awesome.settings.`

| Setting                      | Description                                            |
| ---------------------------- | ------------------------------------------------------ |
| `showSnippetSuggestion`      | Suggest icons when typing `fa:`                        |
| `snippetSuggestionLanguages` | Languages that show suggestions                        |
| `showIconHover`              | Show icon details on hover or focus                    |
| `preferReducedMotion`        | Reduce motion in the Icons view                        |
| `syncComparison`             | Sync the compared preview with your selection          |
| `randomizeShuffle`           | Shuffle across `all`, or within `family` or `category` |
| `disabledIconFamilies`       | Icon families to hide                                  |
| `customIconsFolderPaths`     | Your custom icon folders                               |
| `writeCustomIconMeta`        | Keep `_meta.json` inside custom folders                |
| `fillColor`                  | Fill color for traced PNG and JPEG icons               |
| `pngIconColor`               | Color of saved PNGs, or `Prompt` to ask                |
| `pngDimensions`              | Size of saved PNGs, from 200 to 1000                   |
| `enableMcpIconTools`         | Enable the MCP icon tools                              |
| `enableMcpAnimationTools`    | Enable the MCP animation tools                         |

## 🩺 Troubleshooting

- **Walkthrough**: **Font Awesome: Getting Started**
- **Logs**: **Font Awesome: Show Log**
- **Stale list?** Use **Refresh** in the view title bar
- **Broken `animate.json`?** A warning offers **Open File** and **Show Log**
- **Empty Icons view?** It explains why and offers a fix

## 👤 Author

Sivaraman - [sendmsg2siva.siva@gmail.com](mailto:sendmsg2siva.siva@gmail.com)

## 📄 License

MIT

## Enjoy! 🎉
