# OpenCode Usage HUD

**轻量，直观，高效。**

[English](README.md) | **简体中文**

一个常驻桌面的 OpenCode Desktop V2 用量悬浮窗，形式是名为 `usage-hud` 的 Rune GUI 插件。它显示当前会话用了多少 Token，也能看到本日、本月和全部时间的累计用量，不用离开桌面。

收起时是一条置顶的小窗，放在屏幕角落不占地方。展开后是带四个页签的仪表盘；本月页附每日用量热力图，本地服务返回 OpenCode Go 或 Console 额度时，还能切到「月订阅额度消耗」。这个视图也会追踪会话里记下的免费日限额触发，估算每次触发前用掉了多少；紧凑悬浮窗和侧栏面板则显示免费与付费额度的下次重置时间。主窗口里另有侧栏面板和标题栏项，不打开悬浮窗也能看同一份数据。另有 OpenCode、FreeCode、终端三种配色风格，可在悬浮窗标题栏或命令面板切换。

所有数据都通过插件宿主从本机 OpenCode 服务读取。插件不修改会话、提示词或配置，也不向外部服务发送数据。

**关于截图。** 下面的截图由插件的界面渲染生成，不是本机真实会话或运行窗口的截屏。其中的项目、会话标题、工作区、所用模型和数字均为虚构演示数据。本页展示中文界面和白底浅色主题，GitHub 处于深色模式时会自动换成对应的深色主题截图；英文界面见 [README.md](README.md)。应用内的界面语言跟随宿主设置。

## 显示内容

| 入口 | 尺寸 | 内容 |
| --- | --- | --- |
| 紧凑悬浮窗 | 464 × 340 | 当前会话标题与模型、总 Token 与缓存命中率、Token 构成条、输入 / 输出 / 推理 / 缓存读四项指标、工具调用次数、步数、失败数、成本、一行本月摘要，以及一条显示免费额度预计重置与付费额度下次重置时间的状态条 |
| 展开仪表盘 | 840 × 800 | 四个页签：当前会话、本日、本月、全部时间 |
| 侧栏面板 `用量统计` | 宽 460 | 会话侧栏里的纵向版：当前会话卡片、三列 Token 卡、工具调用、本月累计和「额度重置」卡片。英文界面标题为 `Usage` |
| 标题栏项 | — | 当前会话的 Token 总量，例如 `128.39万 tok`（英文界面为 `1.28M tok`），点击打开或关闭侧栏面板 |

| 页签 | 内容 |
| --- | --- |
| 当前会话 | 跟随主窗口左侧正在查看的会话。Hero 卡显示标题、模型、Agent、总 Token、缓存命中率与成本；五张 Token 卡分别是输入、输出、推理、缓存读、缓存写；下方是按工具列出的调用次数与成功率 |
| 本日 | 今天 00:00 至当前（UTC+08:00）：Hero 卡、八张指标卡、工具调用、模型用量和活跃会话 |
| 本月 | UTC+08:00 的自然月。顶部在 `Token 消耗` 与 `月订阅额度消耗` 间切换；下方是 Hero 卡、指标卡、近 16 周每日热力图、每日活跃柱状图，以及工具、模型、会话排行。月订阅额度视图里还有「免费日限额」卡片，列出最近一次触发、花费和历史触发 |
| 全部时间 | 从第一个会话至今：同样的卡片、近 30 天活跃度与累计排行 |

展开状态、当前页签、本月口径和配色风格保存在宿主的持久化存储中（`hud.expanded`、`hud.tab`、`hud.metric`、`hud.style`），重启后仍会保留。免费限额事件、扫描水位和缓存的花费统计放在第五个存储 `hud.freeLimit` 里，由各个窗口共用。紧凑悬浮窗只在插件首次启用后自动打开一次，之后用快捷键或命令面板开关。

## 界面语言

界面语言跟随 OpenCode Desktop 的设置。简体中文（`zh`）下，悬浮窗、侧栏面板、命令和格式都显示中文；英文及其他语言使用英文。数字和日期的写法也随语言变化：中文是 `128.39万`、`12月24日 周四`，英文是 `1.28M`、`Thursday, December 24, 2026`。

文案放在 `locales/en.json` 和 `locales/zh.json`，并在 `catalogs.js` 里保留一份内嵌副本，这样宿主没有提供 `I18n` 服务时插件仍能正常显示。切换应用语言后悬浮窗和侧栏面板会重绘；命令标题等由宿主在加载时登记的文字，使用插件加载时的语言。

## 配色风格

悬浮窗和侧栏面板提供三种配色风格。风格是一组宿主语义颜色 Token 的调色板，只改变强调色、Token 构成条的序列色（输入、输出、推理、缓存读、缓存写）、图表柱色、热力图和额度进度条，其他部分不变。

| 风格 | 界面里的名称 | 配色 |
| --- | --- | --- |
| `opencode` | `OpenCode` | 默认。输入蓝、输出绿、推理紫、缓存读青、缓存写橙；热力图蓝；额度条青与紫。 |
| `freecode` | `FreeCode` | 输入紫、输出青、推理黄、缓存读绿、缓存写粉；热力图紫；额度条青与黄。 |
| `terminal` | `终端`（英文界面为 `Terminal`） | 输入蓝、输出青、推理黄、缓存读绿、缓存写紫；热力图绿；额度条绿与黄。 |

切换方式有两种：

| 操作 | 方式 |
| --- | --- |
| 循环切换 | 点击悬浮窗（紧凑与展开均可）或侧栏面板右上角的风格名称按钮。每点一次按 OpenCode → FreeCode → 终端 → OpenCode 循环；悬停提示会说明当前风格和下一次点击切到的风格。 |
| 直接选择 | 在命令面板运行「用量悬浮窗风格：OpenCode」「用量悬浮窗风格：FreeCode」「用量悬浮窗风格：终端」（英文界面为 `Usage HUD style: …`）。 |

选择结果保存在 `hud.style`，悬浮窗与侧栏面板同时生效。值缺失或无法识别时回退为 `OpenCode`，且不会改写存储里的值。

风格只改颜色。插件通过宿主提供的声明式界面原语绘制，颜色只能取语义 Token，不能写 CSS、十六进制色值或字体；字体、间距和布局在所有风格下保持一致，所以「终端」是在宿主 Token 上实现的霓虹配色，并非字面意义上的终端外观。下面的截图为当前版本的界面，标题栏里可以看到风格按钮。

## 截图

下面默认显示白底浅色主题；GitHub 处于深色模式时会自动换成对应的深色主题截图。所有截图都使用前面说明的虚构演示数据。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/compact.png">
  <img src="assets/zh/light/compact.png" width="520" alt="紧凑悬浮窗，当前会话为虚构的 Add CSV export to reports">
</picture>

*紧凑悬浮窗（464 × 340）。*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/session.png">
  <img src="assets/zh/light/session.png" width="840" alt="展开后的当前会话页签">
</picture>

*当前会话页签（840 × 800）。*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/today.png">
  <img src="assets/zh/light/today.png" width="840" alt="本日页签">
</picture>

*本日页签。*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/month.png">
  <img src="assets/zh/light/month.png" width="840" alt="本月页签的 Token 消耗视图">
</picture>

*本月页签，Token 消耗视图，滚动到顶部。*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/heatmap.png">
  <img src="assets/zh/light/heatmap.png" width="840" alt="本月页签的每日用量热力图">
</picture>

*本月页签，滚动到 16 周热力图与每日活跃度。*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/quota.png">
  <img src="assets/zh/light/quota.png" width="840" alt="本月页签切到月订阅额度消耗">
</picture>

*本月页签切到月订阅额度消耗。*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/limits.png">
  <img src="assets/zh/light/limits.png" width="840" alt="本月页签里的免费日限额卡片与历史触发记录">
</picture>

*本月页签，滚动到免费日限额卡片与历史触发记录。*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/zh/dark/day.png">
  <img src="assets/zh/light/day.png" width="840" alt="从热力图进入的当日明细">
</picture>

*点击热力图格子后打开的当日明细。*

## 安装

需要带 GUI 插件支持的 OpenCode Desktop V2；GUI 插件接口目前仍属实验性。插件声明 `contract = "1.20"`，可运行在 1.20 及之后的 1.x 宿主上。开发和验证都在 Windows stable 版上完成，`plugin.toml` 虽然写了 Windows、macOS、Linux，另外两个平台尚未实测。

### 复制给你的 Agent 一键安装

把下面这段复制给你的 Agent：

```text
帮我安装这个插件：https://github.com/ZetaOvO/opencode-usage-hud
```

也可以按下面的步骤手动安装：

把仓库里的 `usage-hud` 文件夹复制到 OpenCode 数据目录的 `plugins` 下。Windows stable 通道的路径是 `%APPDATA%\rune-opencode.stable\plugins\usage-hud`，常规通道是 `%APPDATA%\rune-opencode\plugins\usage-hud`。macOS 的 `~/Library/Application Support` 下是 `rune-opencode` 或 `rune-opencode.stable`，其下的 `plugins` 用法相同。

```powershell
git clone https://github.com/ZetaOvO/opencode-usage-hud.git
cd opencode-usage-hud
Copy-Item -Recurse .\usage-hud "$env:APPDATA\rune-opencode.stable\plugins\usage-hud"
```

然后重启 OpenCode Desktop。首次加载会弹出 **Enable plugin "Usage HUD"?** 确认框，列出它需要的 `windows` 能力（用于打开辅助窗口），允许后悬浮窗就会出现。授权与插件文件的哈希绑定，之后改动任一文件都会再次询问。较新的版本在「设置 → 扩展 → 插件」里提供 Reload 按钮。

想先试用而不安装，可以先退出正在运行的 App，再用 `--plugin-dir` 启动。这样启动的插件当次直接运行、不弹信任确认，保存文件即可热重载。

```powershell
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-desktop.exe" --plugin-dir "C:\path\to\opencode-usage-hud\usage-hud" --plugin-hot
```

## 使用

| 操作 | 方式 |
| --- | --- |
| 打开或关闭悬浮窗 | `Ctrl+Shift+U`（macOS 为 `Cmd+Shift+U`），或命令「用量悬浮窗：打开 / 关闭」（英文界面为 `Usage HUD: open / close`） |
| 展开或收起 | 右上角 `展开` / `收起`，或命令「用量悬浮窗：展开 / 收起」（英文界面为 `Expand` / `Collapse`，命令 `Usage HUD: expand / collapse`） |
| 打开或关闭侧栏面板 | `Ctrl+Shift+Y`（macOS 为 `Cmd+Shift+Y`）、斜杠命令 `/usage-hud`，或点击标题栏的 Token 项 |
| 立即刷新 | 悬浮窗右上角的圆形箭头 `刷新用量`（英文界面为 `Refresh usage`） |
| 切换配色风格 | 悬浮窗或侧栏面板右上角的风格名称按钮循环切换 OpenCode、FreeCode、终端，详见[配色风格](#配色风格) |

四个页签按钮就在悬浮窗标题栏下方，右侧显示最近一次刷新时间。当前会话页签跟随主窗口左侧正在查看的会话，其余三个页签使用服务端聚合数据。

本月页的 `月订阅额度消耗` 展示当前登录工作区的 OpenCode Go 限额和 Console 预算，卡片右上角是工作区名称。月度、每周和 5 小时滚动三个窗口分别显示已用百分比与重置时间，被限流时也有提示；Console 预算显示已用金额和上限。本地服务没有额度数据时，这里会给出说明，不会自动改用 Token 数字；请求失败时保留上一次的有效值并附说明。无论哪种情况，点一下 `Token 消耗` 就能切回去。

紧凑悬浮窗底部的状态条和侧栏面板的 `额度重置` 卡片并排显示两个重置时间。免费额度取所有会话里最新一条 `provider.free-limit` 报错的 `retryAfterMs` 估算；付费额度取 OpenCode Go 各窗口和 Console 预算里最近一个还没到的 `resetsAt`，如果全部已经过去则显示最近过去的一次。悬停付费时间会列出每个窗口各自的重置时间。没有数据时分别显示「暂无触发记录」和「未检测到订阅」。

额度卡片下方是 `免费日限额` 卡片：最近一次触发，以及从上一次预计重置到这次触发之间统计到的 Token、缓存命中率、步数、提问数、会话数、工具调用、成本和模型；下面是「历史触发」，最新的在前。距一次触发开始 20 分钟内的其他触发会并入同一行，并带一个触发次数标记。如果上一次预计重置还没到就又重试了，这个窗口里没有新增 Token，该行显示「未新增用量」/「限流中重试」。个别会话读不到时，卡片会在已有记录下方说明有几个会话读取失败，并在下次扫描时重试那个会话。

热力图覆盖近 16 周、共 112 个本地日，按周排成 16 列 × 7 行，每格一天。有用量的日子按相对区间峰值分 4 档蓝色，无用量为灰色，本周尚未到来的日期留空，今天带描边。悬停显示日期与当日 Token，点击进入当日明细，包括 Hero 卡、指标卡、五张 Token 卡、工具调用和模型用量，`返回本月`（英文界面为 `Back to month`）回到月视图。在额度视图下，格子仍按 Token 用量着色，悬停提示会多一行「约占月额度」估算（英文界面为 `about N% of the monthly quota`），算法是当日 Token ÷ 本月 Token × 本月额度已用百分比。这是估算，不是服务端给出的逐日账单。

## 数据来源与口径

所有请求都经宿主的 `Server` 服务发往本机服务，由宿主自动附带鉴权，插件不直接访问端口。

| 数据 | 接口 | 说明 |
| --- | --- | --- |
| 当前会话 | `GET /api/session/{id}` | `tokens{input,output,reasoning,cache{read,write}}`、`cost`、`title`、`model`、`time`、`agent` |
| 工具调用 | `GET /api/session/{id}/message?limit=200&order=asc` 加 `cursor` 翻页 | 统计 assistant 消息里 `type == "tool"` 的片段：`completed` 记为成功，`error` 记为失败，其余（包括仍在运行）记为未完成。步数取 assistant 消息数，提问数取 user 消息数 |
| 本月与全部时间 | `GET /api/experimental/session/stats?from=…&to=…&timezone=Asia/Shanghai&tools=detail` | 会话数、提问数、步数、Token、成本、工具总计与按工具的调用次数和 P50 耗时、活跃天数、连续天数、每日活跃、模型排行。全部时间从 `from=0` 开始 |
| 本日 | 同一个统计接口，从今日 00:00 到当前 | 字段与本月相同 |
| 会话排行 | `GET /api/session?limit=50&order=desc` | 过滤子会话后，按所选时间范围内的累计 Token 降序取前 8 个 |
| 每日热力图 | 同一个统计接口，按天请求，共 112 天 | 并发 6 个请求。历史日按插件生命周期缓存，今天每 20 秒更新一次；失败的日子 30 秒后重试 |
| 当日明细 | 同一个统计接口，查询所选日期 | 点击时加载，缓存方式与历史日相同 |
| 订阅额度 | `GET /api/experimental/usage/limits` | OpenCode Go 的月度、每周、5 小时滚动额度（`percent`、`limited`、`resetsAt`），Console 的 `budgets`（`limit`、`spent`、`resetsAt`、`shared`），以及工作区 id 与名称 |
| 免费日限额触发 | `GET /api/session/{id}/message?type=idle&limit=200&order=desc` 加 `cursor` 翻页 | 只取 `type == "idle"` 且 `error.type` 为 `provider.free-limit` 的消息，按消息 id 去重。每次扫描最多覆盖 200 个会话（首屏 50 个加 4 页游标续页），每个会话最多 10 页、并发 5 个会话。只重扫 `time.updated` 相对上次成功扫描有变化的会话；读取失败的会话保留旧水位 |
| 免费限额花费 | 同一个统计接口（不带 `tools=detail`），查询每次触发的窗口 | 按窗口缓存在 `hud.freeLimit`；每轮最多补拉 24 个缺失窗口，并发 3 个 |
| 额度重置时间 | 由上两项推算 | 免费额度：`time.created + error.retryAfterMs`，同一段触发里取最晚的一次估算。付费额度：取 `/api/experimental/usage/limits` 返回的全部 `resetsAt` |

口径上，总 Token 为 `input + output + reasoning + cache.read + cache.write`；缓存命中率为 `cache.read / (input + cache.read)`，缓存写不进入分母；成本直接取服务返回的 `cost`，免费模型显示 `$0.00`。日期边界与标签固定按 UTC+08:00 计算，统计请求统一传 `timezone=Asia/Shanghai`，与运行机器的本地时区无关。

免费限额的原始事件按时间排序后合并成一段段触发：距该段第一次触发 20 分钟内的都并入同一段，一段的预计重置时间取其所有事件里最晚的 `time.created + retryAfterMs`（没有正的 `retryAfterMs` 就不更新）。每段的花费窗口从上一段的预计重置时间开始，如果那个时间早于当天 00:00 就从 00:00 开始，到本段第一次触发为止；如果上一段的预计重置还没到，窗口为空，记为未新增用量。事件、水位和缓存的花费统计保存在 `hud.freeLimit`（保留最新 400 条事件和 48 个缓存窗口），多个窗口和重启后共用同一份记录。

刷新由 `message.*` 和 `session.*` 事件驱动，带 0.65 秒防抖。会话数据最快每 2.5 秒取一次，聚合数据最快每 20 秒取一次，点刷新按钮则全部强制重取。本地服务重连后会清空热力图缓存，从头重扫一遍限额记录，并重新加载会话、聚合与额度数据。

## 已知限制

| 方面 | 说明 |
| --- | --- |
| 工具调用计数 | 单个会话最多翻 6 页 × 200 条，即 1200 条消息。更长的会话工具调用次数可能偏低；Token 总量与成本仍取会话汇总，保持准确 |
| 实验性接口 | 本月、全部时间与热力图依赖 `/api/experimental/session/stats` 和 `/api/experimental/usage/limits`，OpenCode 升级后字段可能变化。缺失字段会归一为零或空值，加载失败会提示并可重试；接口结构若改动，界面可能还需要适配 |
| 额度视图 | 需要已登录的本地服务返回 OpenCode Go 或 Console 预算数据。否则只显示说明或错误，并保留上一次的有效值，也不会自动切回 Token 视图 |
| 免费限额重置时间 | 免费日限额没有查询接口，重置时间只是按报错里的 `retryAfterMs` 估算，不是精确时间，能否重试由服务端决定。估算时间过了之后重试仍可能被拒，新报错会再给出一次新的估算 |
| 免费限额记录 | 只扫描会话列表返回的会话（每次最多 200 个），每个会话最多读 10 页、每页 200 条 idle 消息。更早消息里的触发，或服务端已不再列出的会话，不会被看到。花费窗口跟着估算重置时间走，精度也只到估算这一级 |
| 付费重置时间 | 只展示 `/api/experimental/usage/limits` 返回的 `resetsAt`。只有工作区、没有 Go 额度或预算的免费账号会显示「未检测到订阅」 |
| 统计范围 | 只统计主窗口当前路由的本地会话和本地服务的聚合，不含远程服务器上的会话 |
| 热力图请求 | 每次插件生命周期内第一次打开本月页会发出 112 个按日统计请求，每次并发 6 个，多数本地服务能很快返回，机器较慢时热力图会稍晚填满。悬浮窗关闭期间不预取，本月页打开时也只刷新今天 |
| 窗口外观 | 辅助窗口没有无边框拖动接口，所以保留了系统标题栏，也做不成点击穿透的桌面挂件。贴靠主窗口右上角并按显示器工作区做 DPI 夹取，依赖宿主 1.22 及以上的 `Windows.ParentBounds()` 与 `Windows.Displays()`；在 1.20 宿主上初始位置由系统决定 |
| 语言 | 界面跟随应用语言，目前提供简体中文与英文两套文案。其他语言（包括繁体中文 `zht`）暂时回退为英文 |
| 配色风格 | 风格只重映射宿主的语义颜色 Token，字体与布局共用，三种风格只在颜色上有区别 |
| 平台 | 只在 Windows 上开发和验证。清单允许 macOS 与 Linux，但都未实测 |

## 仓库结构

```
opencode-usage-hud/
├─ README.md           英文说明
├─ README.zh-CN.md     中文说明（本文件）
├─ LICENSE
├─ assets/             使用虚构演示数据的截图
│  ├─ en/light/        英文界面，白底浅色主题
│  ├─ en/dark/         英文界面，深色主题
│  ├─ zh/light/        中文界面，白底浅色主题
│  └─ zh/dark/         中文界面，深色主题
└─ usage-hud/          插件文件夹，复制到 <data>/plugins/ 即可
   ├─ plugin.toml      清单：id "usage-hud"、contract 1.20、capabilities ["windows"]
   ├─ init.js          窗口半入口：注册窗口、面板、命令、标题栏项，以及缓存与刷新调度
   ├─ hud.js           紧凑悬浮窗与展开仪表盘
   ├─ widgets.js       通用组件：指标卡、构成条、活跃图、排行列表、热力图
   ├─ panel.js         会话侧栏面板
   ├─ styles.js        配色风格调色板（OpenCode、FreeCode、终端），全部取宿主颜色 Token
   ├─ data.js          请求与归一化（会话、消息分页与工具统计、统计聚合、排行、额度、免费限额扫描与重置时间计算）
   ├─ format.js        按语言格式化的数字、Token、百分比、成本、时间与时长
   ├─ i18n.js          宿主 I18n 绑定与回退翻译
   ├─ catalogs.js      由词典文件生成的内嵌副本
   └─ locales/
      ├─ en.json       英文文案
      └─ zh.json       简体中文文案
```

插件目录只接受 `plugin.toml`、宿主认可的文件类型和 `locales/<id>.json` 词典，所以 README、许可证和图片都放在仓库根目录，插件放在单独的 `usage-hud/` 子文件夹里。

## 开发与测试

插件是纯 CommonJS、ES2021 语法，不需要构建，所有文件都通过 `node --check`。界面只使用契约 1.20 已有的 `ui.*` 原语和 `view.Memo` / `view.Handler`，颜色取语义 Token，跟随应用的浅色和深色主题，不依赖 1.22 才有的组件。`catalogs.js` 由 `locales/en.json` 与 `locales/zh.json` 生成，并保持同步。

验证用的 Node 脚本模拟了宿主（`@opencode/plugin`、`@opencode/ui` 以及 `Server`、`Sessions`、`Store`、`Windows`、`Layout`、`I18n` 服务），覆盖启动、自动开窗、紧凑与展开渲染、四个页签、额度切换、免费日限额卡片与重置状态条、点热力图进入当日明细再返回本月、侧栏面板、标题栏项和离线错误态，并按 1.20 类型声明校验了每一处 `ui.*` 调用的属性名、类型、图标名和颜色 Token。风格方面覆盖了点击循环、命令直选、三个风格下全部页签的渲染，以及所有输出颜色都属于宿主颜色 Token 的校验。免费限额方面覆盖了 idle 消息翻页、按水位跳过未变化的会话、部分会话失败与恢复、重连全量重扫、多窗口共享存储的合并，以及触发合并、花费窗口和重置时间的纯函数用例，另外也对真实本地服务跑过一遍。同一套流程分别用中文词典、英文词典、不提供 `I18n` 服务的模拟宿主（使用内嵌中文词典）和会回退为英文的第三种语言跑过。模拟宿主只是开发工具，不在仓库内发布；截图里的数字是同一套模拟再配一份虚构数据渲染出来的，浅色与深色两套主题各出一份。

## 许可

MIT，见 [LICENSE](LICENSE)。
