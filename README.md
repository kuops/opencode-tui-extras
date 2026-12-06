# opencode-tui-extras

[English](README.md) | [简体中文](README.zh-CN.md)

OpenCode v2 TUI enhancements: Context, Skills, and MCP sidebars, a transparent interface, Powerline-style prompt and sidebar status bars, and an Open in VS Code workflow action.

<p align="center">
  <img src="images/opencode-tui-extras.png" alt="OpenCode TUI Extras sidebar preview" width="600">
</p>

## Features

- Context, Skills, and MCP sidebars integrated with the OpenCode v2 TUI
- Optional transparent interface that follows the active theme and light/dark mode
- Optional theme-aware Powerline-style status bars for the prompt and sidebar
- Optional `Open in VS Code` action in the working-directory menu
- Usage taken from the most recent assistant message that reports tokens, ignoring anything before the latest compaction or revert
- Input, cache hit, cache miss, and cache write breakdown above the output breakdown
- Output, thinking, and response breakdown
- Context-usage and cache-hit gauges, each a label and percentage above a colored bar
- Context-window usage with green, yellow, and red thresholds
- The context limit, the tokens used, and the session cost, below the gauges
- Collapsible Context details with the current percentage in the collapsed title; the panel reopens as it was left
- Two columns in the sidebar, split by a vertical rule: token detail on the left, gauges and totals on the right
- A rule across the panel separates input from output
- Green `Connected` MCP status with native MCP management dialogs
- Searchable Skills manager with persistent per-project enable/disable state

The plugin works with any provider that reports standard OpenCode token usage fields.

## Install

OpenCode v2.4.0 or newer is required. That version's TUI runs on OpenTUI 0.9, which is what this plugin is built against.

### CLI/TUI (`cli.json`)

Add the TUI plugin to the global CLI config at `$XDG_CONFIG_HOME/opencode/cli.json` when `XDG_CONFIG_HOME` is set, or `~/.config/opencode/cli.json` otherwise:

```json
{
  "plugins": [
    "-opencode.sidebar.context",
    "-opencode.sidebar.mcp",
    {
      "package": "opencode-tui-extras",
      "options": {
        "context": true,
        "sidebarScrollbar": false,
        "transparent": true,
        "mcp": true,
        "skills": true,
        "powerline": true,
        "vscode": true
      }
    }
  ]
}
```

The two entries prefixed with `-` disable OpenCode's built-in Context and MCP sidebars because this example enables their replacements. Omit `-opencode.sidebar.context` when `context` is `false`, and omit `-opencode.sidebar.mcp` when `mcp` is `false`.

`context` and `sidebarScrollbar` are independent CLI/TUI options. With both set to `false`, the custom Context section is not loaded and the sidebar scrollbar is hidden as well.

### Skills server (`opencode.json(c)`)

When `skills` is enabled in `cli.json`, also load the server plugin with `skills: true`. Add it to the global `~/.config/opencode/opencode.json(c)` or a project-level `opencode.json(c)`:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-tui-extras",
      "options": {
        "skills": true
      }
    }
  ]
}
```

The server plugin filters the Skill catalog, provides the management calls, and stores disabled Skill IDs per project. The CLI/TUI plugin renders the sidebar and dialogs. When connecting to a remote server, configure the server plugin there and keep the CLI/TUI plugin in the local `cli.json`.

Restart OpenCode after changing either configuration file.

## Options

The Context section and sidebar scrollbar are shown by default. Optional enhancements are disabled by default.

| Option | Default | Behavior |
| --- | --- | --- |
| `context` | `true` | Shows the Context usage section; set to `false` to omit it |
| `sidebarScrollbar` | `true` | Shows the right sidebar's vertical scrollbar; set to `false` to hide it while preserving mouse, trackpad, and keyboard scrolling |
| `transparent` | `false` | Clears some of the active theme's background colors, keeps the area around modal dialogs transparent and dimmed, and follows theme and light/dark mode changes |
| `mcp` | `false` | Adds the custom MCP status sidebar; disable the built-in MCP sidebar to avoid duplicates |
| `skills` | `false` | Adds a compact Skills sidebar and `/skills-settings` manager; the server plugin stores per-project disabled IDs |
| `powerline` | `false` | Applies theme-aware Powerline colors and separators to the prompt and sidebar status bars |
| `powerlineSeparators` | `"classic"` | Glyphs between Powerline segments: `classic` arrows, `rounded`, `angled`, or `flat` without glyphs |
| `powerlineFill` | `"solid"` | `solid` fills each segment with its theme color; `soft` tints the theme surface and writes in a readable shade of that color |
| `powerlineContrast` | `7` | The minimum contrast between text and its segment. A solid segment whose theme color falls short is lightened or darkened just enough to reach it; `4.5` leaves every theme color as it is |
| `vscode` | `false` | Adds `Open in VS Code` to the menu shown when the prompt or sidebar path is clicked |

### Context interaction

Click the `Context` title to collapse or expand its details. The choice is kept, so the panel reopens as it was left. The collapsed title shows the computed context-window percentage. It displays `0.0%` when no eligible token usage exists or when the selected message has no valid positive context limit. Colors are green below 80%, yellow from 80% to below 90%, and red at 90% or above.

The plugin takes the latest assistant message that reports tokens after the most recent completed compaction, and stops at the active revert boundary.

### MCP behavior

The optional MCP sidebar changes only sidebar presentation. The `Connected` label uses the same theme success color as its status dot. When there are more than two servers, clicking the `MCP` title collapses or expands the server list; the collapsed title summarizes connected servers and issues. The issue count combines failed servers and servers that require authentication.

Clicking a server dispatches OpenCode's native `mcp.list` command. When the native selection commands are available, the plugin moves the dialog selection to the clicked server; otherwise the dialog keeps its native default selection. Connect, disconnect, retry, authentication, error details, the native Space-key action, and live status updates remain managed by OpenCode.

### Skills management

The optional Skills sidebar follows the native MCP sidebar behavior: it shows every Skill while expanded and a status summary while collapsed. Its rows come from the same Skill catalog as the native `/skills` picker, so the two agree, also right after a plugin reload. Click a row or run `/skills-settings` to open the searchable manager. Press `space` to toggle the highlighted entry in place, like the native MCP dialog: the list stays open and only failures get a notice. Press `enter` to toggle the highlighted entry and close the manager. `Manual` means the Skill has `autoinvoke: false`: it remains available for explicit use but is not advertised to the model automatically.

Disabled Skill IDs are stored by the server plugin per OpenCode project and survive server and TUI restarts. The plugin filters them from OpenCode's Skill registry without modifying or moving the original `SKILL.md`, so enabling it again brings the Skill back. The TUI refreshes OpenCode's native Skill cache after a change, so `/skills` and `@skill` completion update immediately in running clients.

OpenCode loads a Skill in two stages. At first the model sees only the `id`, `name`, and `description` of enabled Skills that may be invoked automatically; enabled `Manual` Skills are picked by hand through `/skills` and `@skill`. The body is read only when the model invokes the Skill tool or the user attaches the Skill explicitly: OpenCode then puts the Markdown body of `SKILL.md` inside a `<skill_content>` block and stores that text in the session. Enabling a Skill during a session makes it available on the next model request, but enabling it alone does not send its body. Files elsewhere in the Skill directory are not uploaded automatically; OpenCode includes only a list of some of the file paths, for reading on demand later.

The switch affects what gets loaded from now on, not text already in the history:

| Situation | Behavior |
| --- | --- |
| Disable before the Skill is loaded in the current session | Takes effect immediately; later requests cannot load it, automatically or by hand |
| Disable after the Skill is loaded | Blocks future loads, but the previously injected text remains in that session's history |
| Disconnect and reopen the same session | Restores the same persisted history, including previously injected Skill text |
| Start a new session while the Skill is disabled | Starts without that Skill and cannot load it |
| Enable during an existing session | Available on the next request; the full body is injected only if the Skill is then invoked |

Changing the setting cannot alter a model request that is already in flight. Context compaction is not guaranteed to remove it either: Skill text may stay verbatim in the recent window or be carried into the generated summary. The current OpenCode API cannot unload a Skill from a session, so starting a new session is the reliable way to make sure previously loaded Skill text is gone.

### Transparent mode

Use transparent mode with a regular theme (for example, `one-dark`), not a theme modified for transparency. The plugin clears some of the theme's base and raised background colors, which typically makes the main view, sidebar, prompt, and tool surfaces transparent. Foreground colors are preserved when they remain readable against the terminal's detected background; low-contrast text is adjusted toward the terminal's foreground color. It also removes long runs of cells in the prompt-shadow color and follows theme and light/dark mode changes automatically.

While a modal dialog is open, only the dialog panel keeps its opaque theme surface; the surrounding interface stays transparent and is dimmed in the same frame. Images underneath are hidden while the dialog is open, as are native borders and prompt shadows wherever they can be recognized for certain; specially encoded text such as CJK and emoji is always kept.

### Powerline mode

Powerline mode keeps OpenCode's existing status-bar content, layout, responsive behavior, and click actions. It only applies theme-derived foreground and background colors plus Powerline separators to the prompt and sidebar status bars. Path, activity, context, cost, and command segments update with theme or light/dark mode changes. The context segment turns yellow and red at the same thresholds as the Context panel. While a panel, such as the debug tools, is laid over the bars, they are left as OpenCode drew them.

The state cues OpenCode draws into these bars are kept. A segment that a second `esc` would interrupt turns warning-colored, the working animation keeps the agent's color, the shortcut in a hint stays brighter than its description, and a clickable segment changes shade under the pointer.

Two options restyle the bars without changing their layout. `powerlineSeparators` chooses the glyph between segments: `classic` arrows (the default), `rounded`, `angled`, which leans like italic text, or `flat`, which draws no glyphs. `powerlineFill: "soft"` replaces the saturated fills with tints of the theme surface, written in a readable shade of each segment's color; the glyphs then take that text color so they stay visible between two tints. `rounded` and `angled` need a font with the extended Powerline glyphs, such as a Nerd Font.

Text is pure black or white, whichever reads best on each segment, and the description in a hint is dimmed, but only as far as a contrast of 7. A solid segment whose theme color is a mid-tone, where neither black nor white reaches that, is lightened or darkened just enough: its hue stays and only its lightness changes. `powerlineContrast` sets that target; `4.5` keeps every theme color exactly as it is.

If the arrows between segments render as boxes, configure the terminal to use a Powerline-compatible font or a Nerd Font. Powerline styling pauses while a modal dialog is open, so the dialog stands out from what is behind it.

### VS Code action

When `vscode` is enabled, clicking the working-directory path opens OpenCode's native menu with one more entry, `Open in VS Code`. It launches `code --reuse-window <directory>`. The `code` command must be available in the environment where the OpenCode TUI runs. Copy path, system file manager, and Workspaces actions remain available.

## How It Works

The plugin uses data already normalized by OpenCode; it does not call provider APIs directly.

```text
Provider response
  -> OpenCode normalizes token usage
  -> Plugin selects the most recent eligible assistant message
  -> Sidebar calculates and renders the breakdown
```

| Shown as | OpenCode field | Meaning |
| --- | --- | --- |
| Cache miss | `tokens.input` | Regular input not read from or written to cache |
| Cache hit | `tokens.cache.read` | Input reused from cache |
| Cache write | `tokens.cache.write` | Input written to cache for later requests |
| Response | `tokens.output` | Generated output excluding reasoning |
| Thinking | `tokens.reasoning` | Reasoning tokens reported by the model |

The displayed totals are calculated as follows:

```text
Input         = Cache miss + Cache hit + Cache write
Output        = Response + Thinking
Used          = Input + Output
Cache hit rate = Cache hit / Input * 100% (or 0% when Input is zero)
Context usage = Used / model context limit * 100%
Limit         = model context limit (n/a when it cannot be looked up)
```

The cache distribution bar partitions `Input` into cache-hit, cache-write, and cache-miss proportions. Both gauges are drawn the same way: the label and percentage above a bar of 15 cells. The context limit is looked up from the provider and model recorded on the selected assistant message, not from the model currently selected in the prompt. The displayed cost is OpenCode's cumulative `session.cost`, so provider-specific token pricing remains OpenCode's responsibility. Missing or invalid values are displayed as zero instead of `NaN`. A count too long to fit beside its label is shortened, as `12.3K` or `1.3M`. Because the values are derived from the current session state, the sidebar updates as new assistant messages arrive.

## Development from a source checkout

Clone the repository, then install dependencies and build. The published npm package contains generated `dist` files, not the source tree or build scripts.

```bash
npm install
npm run build
```

For local TUI-only loading, build the project first, then point `~/.config/opencode/cli.json` to the generated `dist` directory. Add `-opencode.sidebar.mcp` only when the `mcp` option is enabled:

```json
{
  "plugins": [
    "-opencode.sidebar.context",
    {
      "package": "file:///absolute/path/to/opencode-tui-extras/dist",
      "options": {
        "context": true,
        "sidebarScrollbar": false,
        "transparent": true,
        "mcp": false,
        "powerline": true,
        "vscode": true
      }
    }
  ]
}
```

To test Skills management from a source checkout, keep the generated `dist` directory in `cli.json` as shown above and also load it as a server plugin:

```jsonc
{
  "plugins": [
    {
      "package": "file:///absolute/path/to/opencode-tui-extras/dist",
      "options": { "skills": true }
    }
  ]
}
```

## License

MIT
