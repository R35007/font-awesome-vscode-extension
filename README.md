<h1>
    <img src="./images/logo.png" width="32px" alt="Font Awesome extension logo" />
    <span>Font Awesome</span>
</h1>

> Browse, search, copy and save **50,000+ icons** from your favorite icon libraries without ever leaving VS Code.

[![Buy Me a Coffee](https://r35007.github.io/Siva_Profile/images//buymeacoffee.png)](https://buymeacoffee.com/r35007)

## Preview

<!-- TODO: Replace the placeholder below with the preview gif -->
<img src="https://raw.githubusercontent.com/R35007/Assets/main/Font_Awesome/demo_v6.gif" width="100%" alt="Font Awesome extension preview" />

## What is this?

Despite the name, this extension is **not only for Font Awesome icons**. It is a universal icon gallery that puts **more than 50,000 icons** from many popular libraries, such as **Font Awesome**, **Bootstrap**, **Ant Design**, **Material Design**, **Feather**, **Lucide**, **Heroicons**, **Phosphor**, **Tabler**, **Remix**, **Ionicons**, **GitHub Octicons**, **Simple Icons** and more, right inside your sidebar.

It is also **scalable**. The extension automatically shows the appropriate icon based on the given path, so you can plug in your own icon folders, archives or objects and they will appear in the gallery alongside the built-in libraries. Pick an icon, copy it in the format your project needs, and keep coding.

## Features

- 🎨 **50,000+ icons**: Font Awesome 5, 6 and 7, Bootstrap, Ant Design, Material Design, Feather, Lucide, Heroicons, Phosphor, Tabler, Remix, Ionicons, Octicons, Simple Icons, Game Icons, Devicons and many more.
- 🔎 **Instant search**: Find any icon by name or keyword and filter by library or category.
- 📋 **Copy in any format**: `name`, `class`, `HTML`, `React`, `TSX`, `JSX`, `Vue`, `SVG`, `Base64` and `Unicode`.
- 🖱️ **Right-click to copy**: Right-click an icon to pick any snippet available for it.
- 💾 **Save icons**: Save as `.png`, `.svg`, `.jsx` or `.tsx`, or download a whole icon archive.
- 🗜️ **Download as ZIP**: **Download Icons as ZIP** in the view title menu saves the icons you are looking at (family, category, search and favorites filters apply) as `<Family>/<category>/<icon>.svg`. With no filters, every icon is downloaded. Before saving, a dialog shows how many icons, categories and families are included and lets you choose the layout: **All Categories** (an icon is copied into every category folder), **Unique Only** (each icon once, in its first category) or **Flat** (icons straight into the family folder, no category folders). A dialog afterwards lists how many SVG icons were saved per family and category, with a **Show in File Explorer** button.
- 🖼️ **Image to SVG**: Convert any `.png` or `.jpg` image to `svg` and `base64`.
- ⭐ **Favorites**: Star the icons you love and switch to them instantly, combined with the family and category filters. Favorites are saved globally. **Remove All Favorite Icons** clears the list after a confirmation.
- 🕘 **Recent icons**: **Show Recent Icons** lists the last 20 icons you copied, inserted or saved. **Clear Recently Used Icons** (Command Palette) empties the list.
- 📂 **Custom icons**: Add your own icon folders, archives or objects. They are picked up automatically.
- 🗂️ **Icon families**: **Enable or Disable Icon Families** in the view title menu lets you uncheck families to remove them from the view, the Family dropdown and the `fa:` suggestions.
- ⚡ **Snippet suggestions**: Type `fa:` and press `Ctrl+Space` to get icon code right in your editor.
- ⌨️ **Keyboard friendly**: `Tab` moves into the icon list once, then use the arrow keys, `Home` and `End` to move between icons. Press `Enter` to copy or insert, and `F` to toggle favorite.
- 🔃 **Flexible sorting and labels**: Sort by feature or alphabetically, and show the icon name or a category badge.
- ⚙️ **Easy settings**: Open the extension settings from the **Settings** item in the view title menu.

## Snippets

Type `fa:` in a JavaScript, TypeScript, React, HTML, SVG, XML, CSS, SCSS, Less or Sass file and press `Ctrl+Space` to see the icon snippets.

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

The same snippets work for every library. Try `fa:0-circle:bootstrap:svg` or `fa:fill-alert:ant-design:svg`.

The right-click menu on an icon also offers `name`, `TSX`, `JSX` and `Unicode` (for example `f004`).

> Tip: Turn suggestions off with **Show Suggestions** in the view title menu, or set `font-awesome.settings.showSnippetSuggestion` to `false`.

## Custom icons

Bring your own icons and they will show up automatically in the gallery.

- Select **Manage Custom Icons Folders** from the view title menu to untick folders you no longer want, or to browse for new ones.
- Add folder paths in `font-awesome.settings.customIconsFolderPaths`. The folders can contain `.jpeg`, `.png` or `.svg` icons.
- Add archive paths in `font-awesome.settings.customIconsArchivePaths`. The archives are `.json` files such as `archive.json`.
- Provide an icon object in `font-awesome.settings.customIcons`.

## Settings

| Setting                                         | Description                                           |
| ----------------------------------------------- | ----------------------------------------------------- |
| `font-awesome.settings.showSnippetSuggestion`   | Show icon suggestions when typing `fa:`               |
| `font-awesome.settings.showIconHover`           | Show icon details on hover or keyboard focus; when disabled, show the icon name in a native tooltip. Also toggle from the view title menu |
| `font-awesome.settings.showAnimations`          | Show the view animations (gliding icons, scroll progress bar, loader icon swaps). When disabled, only simple color and size changes remain, like reduced motion. Also toggle from the view title menu |
| `font-awesome.settings.disabledIconFamilies`    | Icon families to leave out of the view and the `fa:` suggestions. Also set from **Enable or Disable Icon Families** in the view title menu |
| `font-awesome.settings.pngIconColor`            | Icon color used when saving an icon as `.png`         |
| `font-awesome.settings.pngDimensions`           | Width and height of the saved `.png`                  |
| `font-awesome.settings.fillColor`               | SVG fill color used when converting an image to `svg` |
| `font-awesome.settings.customIconsFolderPaths`  | Folders that contain your custom icons                |
| `font-awesome.settings.customIconsArchivePaths` | Archive `.json` files that contain your custom icons  |
| `font-awesome.settings.customIcons`             | Custom icons object                                   |

## Author

Sivaraman - [sendmsg2siva.siva@gmail.com](mailto:sendmsg2siva.siva@gmail.com)

## License

MIT

## Enjoy! 🎉
