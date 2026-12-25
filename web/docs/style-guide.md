# Gantt Box style: Catppuccin Mocha

## One dark theme — "Catppuccin Mocha"

* **What it is.** The Catppuccin dark palette, **Mocha** flavor (MIT license).
  Official sources: <https://github.com/catppuccin/catppuccin>.
* **Where.** The single palette block is `:root` in `renderer/style.css`. There are
  no separate "light theme" rules: every rule is painted with `--*` tokens.
* **No switcher.** The project must not have a light theme, a `data-theme`
  attribute, or `theme.js`.

## Palette

| Role | Token | Value | Catppuccin |
| --- | --- | --- | --- |
| screen background | `--bg` | `#1e1e2e` | `base` |
| panel | `--panel` | `#181825` | `mantle` |
| row highlight | `--hover` | `#313244` | `surface0` |
| border | `--line` | `#585b70` | `surface2` |
| strong border | `--line-strong` | `#6c7086` | `overlay0` |
| text | `--text` | `#cdd6f4` | `text` |
| secondary text | `--muted` | `#a6adc8` | `subtext0` |
| accent | `--accent` | `#cba6f7` | `mauve` |
| accent hover | `--accent-hover` | `#f5c2e7` | `pink` |
| accent background | `--accent-soft` | `#45475a` | `surface1` |
| text on accent | `--on-accent` | `#1e1e2e` | `base` |
| weekend | `--weekend` | `#181825` | `mantle` |
| error | `--danger` | `#f38ba8` | `red` |
| error background | `--danger-soft` | `#f38ba833` | `red` 20% |
| selection | `--sel` | `#9399b240` | `overlay2` 25% |
| root bar | `--bar` | `#89b4fa` | `blue` |
| subtask bar | `--bar-child` | `#94e2d5` | `teal` |
| shadow | `--shadow` | `#11111b80` | `crust` 50% |
| bar shadow | `--shadow-bar` | `#11111b66` | `crust` 40% |
| toast | `--toast-bg`, `--toast-text`, `--toast-line` | `#45475a`, `#cdd6f4`, `#585b70` | `surface1`, `text`, `surface2` |

## Icon

`scripts/make-icon.py` reads the colors from `renderer/style.css` and updates
`renderer/favicon.svg`, `renderer/favicon.ico`,
`renderer/apple-touch-icon.png` and `assets/icon.ico`.

## Rules

1. Colors come from `--*` tokens; CSS rules contain no new HEX literals.
2. A new token is added to `:root` and to this table right away.
3. Region boundaries are drawn with panel borders, not filled strips.
4. Deletions use `--danger`, ordinary actions use `--accent`.
5. After changing the palette or icon shape, run
   `python3 scripts/make-icon.py`, then `npm run package:win`.