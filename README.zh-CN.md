# opencode-tui-extras

[English](README.md) | [简体中文](README.zh-CN.md)

面向 OpenCode v2 的 TUI 增强插件：加上 Context、Skills 和 MCP 侧边栏，提供透明界面、输入框和侧边栏的 Powerline 风格状态栏，以及 Open in VS Code 操作。

<p align="center">
  <img src="images/opencode-tui-extras.png" alt="OpenCode TUI Extras 侧边栏预览" width="600">
</p>

## 功能

- 在 OpenCode v2 的 TUI 里加上 Context、Skills 和 MCP 三个侧边栏
- 可选的透明界面，跟随当前主题和浅色/深色模式
- 可选的 Powerline 风格状态栏，颜色跟随主题
- 可选：在工作目录菜单里加一个 `Open in VS Code`
- 用量取自最近一条带 Token 用量的助手消息，上下文压缩或回退之前的不算
- 输入拆成缓存命中、缓存未命中、缓存写入三项显示，排在输出用量上方
- 输出拆成思考和响应两项显示
- 上下文用量和缓存命中率各有一条进度条
- 上下文用量到 80% 变黄、90% 变红，之前是绿色
- 进度条下方显示上下文上限、已用 Token 和会话累计花费
- 点标题可以折叠 Context 面板，折叠后标题上显示当前百分比，并记住折叠状态
- Context 面板分左右两栏，中间一条竖线：左边是 Token 明细，右边是进度条和汇总数字
- 左栏的输入和输出之间有一条横线，长度跟随侧边栏宽度
- MCP 侧边栏里的 `Connected` 显示为绿色；管理 MCP 的弹窗仍是 OpenCode 原生的
- Skills 管理弹窗可以搜索，启用和禁用的状态按项目保存

只要模型提供商按 OpenCode 的标准字段上报 Token 用量，插件就能正常工作。

## 安装

需要 OpenCode v2.4.0 或更高版本。这个版本的 TUI 自带 OpenTUI 0.9，插件是按它开发的。

### CLI/TUI（`cli.json`）

在全局 CLI 配置里加上 TUI 插件。配置文件的位置：设置了 `XDG_CONFIG_HOME` 时是 `$XDG_CONFIG_HOME/opencode/cli.json`，否则是 `~/.config/opencode/cli.json`。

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

示例里前两项带 `-`，作用是关掉 OpenCode 内置的 Context 和 MCP 侧边栏，换成本插件提供的。如果 `context` 设为 `false`，就不用写 `-opencode.sidebar.context`；`mcp` 设为 `false` 时同理，不用写 `-opencode.sidebar.mcp`。

`context` 和 `sidebarScrollbar` 是两个独立的选项，都只影响 TUI。两个都设为 `false` 时，Context 面板不加载，右侧侧边栏的滚动条也会隐藏。

### Skills 的服务端配置（`opencode.json(c)`）

在 `cli.json` 里启用 `skills` 后，还要在服务端配置里再加载一次这个包，同样设 `skills: true`。可以写在全局的 `~/.config/opencode/opencode.json(c)`，也可以写在项目根目录的 `opencode.json(c)`：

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

两端各有分工：服务端负责过滤 Skill 清单、提供管理接口，并按项目保存被禁用的 Skill；客户端负责渲染侧边栏和管理弹窗。连接远程服务端时，服务端配置写在远端，本地的 `cli.json` 里保留客户端插件。

改完任一配置文件后重启 OpenCode。

## 选项

Context 面板和侧边栏滚动条默认显示，其它功能默认关闭。

| 选项 | 默认值 | 行为 |
| --- | --- | --- |
| `context` | `true` | 显示 Context 面板；设为 `false` 时不加载 |
| `sidebarScrollbar` | `true` | 显示右侧侧边栏的滚动条；设为 `false` 时隐藏，但鼠标滚轮、触控板和键盘仍然能滚动 |
| `transparent` | `false` | 把当前主题的一部分背景色清成透明，弹窗周围的界面保持透明并压暗；跟随主题和浅色/深色模式 |
| `mcp` | `false` | 加上本插件的 MCP 侧边栏；需要同时关掉内置的那个，否则会出现两个 |
| `skills` | `false` | 加上紧凑的 Skills 侧边栏和 `/skills-settings` 管理弹窗；禁用状态由服务端按项目保存 |
| `powerline` | `false` | 给输入框和侧边栏的状态栏换上跟随主题的 Powerline 配色和分隔符 |
| `powerlineSeparators` | `"classic"` | 段与段之间的分隔符：`classic` 箭头、`rounded` 圆角、`angled` 斜角，`flat` 不画 |
| `powerlineFill` | `"solid"` | `solid` 每段用主题色填满；`soft` 每段用带一点主题色的浅底色，文字用同色系里看得清的深浅 |
| `powerlineContrast` | `7` | 文字和底色之间至少保持的对比度。`solid` 填充下，主题色达不到这个值时，会把底色调亮或调暗到刚好达标；设为 `4.5` 就完全不改主题色 |
| `vscode` | `false` | 点击输入框或侧边栏里的路径时，在弹出的工作目录菜单里加一项 `Open in VS Code` |

### Context 交互

点 `Context` 标题可以折叠或展开明细，折叠状态会记住。折叠后标题上显示上下文用量的百分比。没有可用的 Token 用量，或所选消息查不到有效的上下文上限时，显示 `0.0%`。低于 80% 是绿色，80% 到 90% 之间是黄色，90% 起是红色。

用量取自最近一条带 Token 用量的助手消息：只看最近一次上下文压缩之后的，并且不越过当前回退到的位置。

### MCP 行为

MCP 侧边栏只改显示：`Connected` 文字用和状态圆点一样的主题 success 色。服务器超过两个时，点 `MCP` 标题可以折叠或展开列表，折叠后标题上显示已连接和有问题的数量。有问题的包括连接失败的和需要认证的。

点某个服务器会触发 OpenCode 原生的 `mcp.list` 命令。打开的弹窗里，高亮会落在你刚点的那个服务器上；如果原生命令不支持这样做，就保持原生默认选中的那个。连接、断开、重试、认证、错误详情、空格键操作和实时状态更新都还是 OpenCode 原生的。

### Skills 管理

Skills 侧边栏的用法和原生的 MCP 侧边栏一样：展开时列出全部 Skills，折叠时只显示状态汇总。列表和原生 `/skills` 选择器用的是同一份 Skill 清单，所以两边总是相同的，插件重载后也一样。点某一行，或者运行 `/skills-settings`，会打开可以搜索的管理弹窗。在弹窗里按 `space` 直接切换高亮那一行的状态，弹窗不关，只有失败时才有提示；按 `enter` 切换后关闭弹窗。标着 `Manual` 的 Skill 是设了 `autoinvoke: false` 的：可以手动调用，但不会自动推荐给模型。

禁用状态由服务端按 OpenCode 的项目保存，重启服务端或 TUI 后仍然有效。插件只是把这些 Skill 从 OpenCode 的 Skill 清单里滤掉，不会修改或移动原始的 `SKILL.md`，重新启用后它就回来了。状态一变，TUI 会刷新 OpenCode 的 Skill 缓存，所以 `/skills` 和 `@skill` 补全立刻跟着更新。

OpenCode 加载一个 Skill 分两步。第一步只把已启用、允许自动调用的 Skill 的 `id`、`name` 和 `description` 告诉模型；`Manual` 的 Skill 要通过 `/skills` 或 `@skill` 手动选用。第二步才是读正文：只有模型调用了 Skill 工具，或者你手动附加了 Skill，OpenCode 才会把 `SKILL.md` 的正文放进 `<skill_content>` 里，并把这段文本存进会话。在已有会话里启用一个 Skill，从下一次模型请求起它就可用了，但光是启用并不会把它的正文发出去。Skill 文件夹里的其它文件不会自动上传，OpenCode 只附上一部分文件路径，留着以后按需读取。

启用或禁用只影响之后的加载，不改已经发生过的内容：

| 场景 | 行为 |
| --- | --- |
| 会话里还没加载过这个 Skill 时禁用 | 立即生效，之后的请求不能再加载它，自动和手动都不行 |
| 会话里已经加载过这个 Skill 后禁用 | 之后不能再加载，但之前已经注入的正文还留在会话历史里 |
| 退出后重新打开同一个会话 | 历史原样恢复，包括之前注入的 Skill 正文 |
| 禁用期间新建会话 | 新会话里没有这个 Skill，也加载不了 |
| 在已有会话里启用 | 下一次请求就能用上；正文要到真正调用时才注入 |

改状态影响不到已经在进行中的那次模型请求。上下文压缩也不保证能把它去掉：Skill 的正文可能原样留着，也可能被写进压缩后的摘要。OpenCode 目前没有按会话卸载 Skill 的接口，所以想确保上下文里不再有之前加载的 Skill 正文，只能新建会话。

### 透明模式

透明模式直接配普通主题用（比如 `one-dark`），不需要另外找为透明改过的主题。插件会把主题的一部分背景色清成透明，主界面、侧边栏、输入框和工具区域通常都会透出终端背景。文字颜色如果对着终端背景还看得清就不动，看不清的向终端前景色靠。插件还会去掉和输入框阴影同色的长条，并跟随主题和浅色/深色模式。

打开弹窗时，只有弹窗本身保留主题的不透明底色，周围的界面仍然透明并压暗。被弹窗压在下面的图片会暂时藏起来；原生的边框和输入框阴影，认得出来的也会一起藏起来；中文、Emoji 这类特殊文字始终保留。

### Powerline 模式

Powerline 模式不改动 OpenCode 状态栏的内容、布局和点击操作，只给输入框和侧边栏的状态栏换上跟随主题的前景色、背景色和分隔符。路径、活动状态、上下文、费用和命令提示各段的颜色会随主题和浅色/深色模式变。其中上下文那一段的变色门槛和 Context 面板一样，也是 80% 和 90%。调试工具这类面板盖住状态栏时，状态栏就保持 OpenCode 原样，不上色。

OpenCode 画在状态栏里的状态提示都还在：按过一次 Esc、再按一次就会中断时，那一段变成警告色；加载动画保持 agent 本身的颜色；快捷键提示里，按键那一半比说明文字那一半亮；能点的段，鼠标移上去底色会变。

有两个选项只换外观、不动布局。`powerlineSeparators` 选段与段之间的分隔符：`classic` 是箭头（默认），`rounded` 是圆角，`angled` 是斜角，像斜体那样倾斜，`flat` 则不画。`powerlineFill: "soft"` 不用饱和的主题色填底，改成带一点主题色的浅底色，文字用同一色系里看得清的深浅；分隔符也改用这种文字颜色，夹在两种浅色之间仍然看得清。`rounded` 和 `angled` 需要字体带全 Powerline 字形，比如 Nerd Font。

文字只用纯黑和纯白，每段取对比度更高的那个。提示里说明文字那一部分会调暗一些，但暗到对比度还有 7 为止。`solid` 填充时，如果主题色不深不浅，黑字白字都到不了 7，就把底色调亮或调暗到刚好达标：只改明暗，不改色相。这个目标值由 `powerlineContrast` 设定，设成 `4.5` 就完全不动主题色。

如果段与段之间的箭头显示成方框，请给终端换一个带 Powerline 字形的字体，比如 Nerd Font。打开弹窗时 Powerline 配色会暂停，弹窗和后面的界面不会混在一起。

### VS Code 操作

启用 `vscode` 后，点击工作目录的路径会弹出 OpenCode 原生的菜单，里面多一项 `Open in VS Code`。它执行的是 `code --reuse-window <目录>`，所以运行 TUI 的环境里要能找到 `code` 命令。复制路径、打开系统文件管理器、Workspaces 这些原有操作都还在。

## 工作原理

插件只用 OpenCode 已经整理好的数据，不直接调用模型提供商的 API。

```text
模型提供商响应
  -> OpenCode 标准化 Token 用量
  -> 插件选择最近一条符合条件的助手消息
  -> 侧边栏计算并显示用量明细
```

| 界面上的名字 | OpenCode 字段 | 含义 |
| --- | --- | --- |
| Cache miss | `tokens.input` | 没从缓存读、也没写进缓存的普通输入 |
| Cache hit | `tokens.cache.read` | 从缓存复用的输入 |
| Cache write | `tokens.cache.write` | 写进缓存、留给后续请求用的输入 |
| Response | `tokens.output` | 不含思考过程的模型输出 |
| Thinking | `tokens.reasoning` | 模型上报的思考 Token |

界面上的数字这样算：

```text
Input         = Cache miss + Cache hit + Cache write
Output        = Response + Thinking
Used          = Input + Output
Cache hit rate = Cache hit / Input * 100%（Input 为零时取 0%）
Context usage = Used / 模型上下文上限 * 100%
Limit         = 模型上下文上限（查不到时显示 n/a）
```

缓存那条进度条按 Cache hit、Cache write、Cache miss 三者的比例划分 `Input`。两条进度条的样式一样：标签和百分比在上，15 格宽的条在下。上下文上限按所选助手消息里记下的提供商和模型去查，不看输入框里当前选的模型。费用直接取 OpenCode 累计的 `session.cost`，各家提供商的 Token 价格仍由 OpenCode 处理。缺失或无效的数据显示为零，不会出现 `NaN`。数字太长、名字右边放不下时会简写，比如 `12.3K` 或 `1.3M`。数据来自当前会话，所以每来一条新的助手消息，侧边栏都会更新。

## 从源码开发

克隆仓库后安装依赖并构建。发布到 npm 的包只包含生成的 `dist` 文件，不包含源码和构建脚本。

```bash
npm install
npm run build
```

只想在本地加载 TUI 功能时，先构建，再在 `~/.config/opencode/cli.json` 里把插件指到生成的 `dist` 目录。启用了 `mcp` 选项时才需要加 `-opencode.sidebar.mcp`：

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

想从源码测试 Skills 管理的话，`cli.json` 里保留上面指向 `dist` 的写法，在服务端配置里也加载同一个 `dist`：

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

## 许可证

MIT
