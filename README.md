# OpenCode Usage HUD

**Lightweight, intuitive, efficient.**

**English** | [简体中文](README.zh-CN.md)

A floating usage monitor for OpenCode Desktop V2, packaged as a Rune GUI plugin named `usage-hud`. It shows how many tokens the current session has spent, along with today's, this month's and all-time usage, without leaving the desktop.

The compact window is always on top and small enough to park in a corner. Expanded, it becomes a dashboard with four tabs; the month tab adds a daily usage heatmap and, when the local server reports OpenCode Go or Console limits, a view of subscription quota usage. That view also tracks free daily-limit hits recorded in sessions and estimates how much usage went into each one, while the compact HUD and the side panel show the next free and paid quota resets. Output speed in tokens per second is shown for the current session, for every range, per model and per day, and for each free daily-limit window. A side panel and a title bar item bring the same numbers into the main window. Three colour styles — OpenCode, FreeCode and Terminal — can be switched from the HUD header or the command palette.

Everything is read from the local OpenCode server through the plugin host. The plugin does not modify sessions, prompts, or configuration, and it sends nothing to external services.

**About the screenshots.** Every image below was rendered from the plugin's own UI tree with fictional demo data; none is a capture of a real session or a live app window. The project, session titles, workspace, models in use and all numbers were invented for the demo. This page shows the English interface in the light theme, and the images switch to the dark theme when GitHub is in dark mode. The Chinese README shows the Chinese interface: [README.zh-CN.md](README.zh-CN.md). Inside the app, the interface follows the app's own language setting.

## What it shows

| Surface | Size | Content |
| --- | --- | --- |
| Compact HUD | 464 × 340 | Current session title and model, total tokens with cache hit rate, the token split bar, input / output / reasoning / cache read, tool calls, output speed, failures, cost, a one-line summary of this month, and a strip with the estimated free-tier reset and the next paid quota reset. |
| Expanded dashboard | 840 × 800 | Four tabs: Session, Today, Month, All time. |
| Side panel `Usage` | 460 wide | A vertical version for the session sidebar: current session card with output speed, three-column token cards, tool calls, month summary and a `Quota resets` card. The Chinese UI labels it `用量统计`. |
| Title bar item | — | The current session's token total, for example `1.28M tok` (`128.39万 tok` in the Chinese UI). Clicking it toggles the side panel. |

| Tab | Content |
| --- | --- |
| Session `当前会话` | Follows the session open on the left. Hero card with title, model, agent, total tokens, cache hit rate and cost; five token cards (input, output, reasoning, cache read, cache write); per-tool call list with call counts and success rate. |
| Today `本日` | Today from 00:00 to now, UTC+08:00: hero card, eight metric cards (including output speed), tool usage, model usage and active sessions. |
| Month `本月` | Natural month in UTC+08:00. A switch at the top toggles between Token usage `Token 消耗` and Subscription quota `月订阅额度消耗`. Below it sit the hero card, metric cards, the 16-week daily heatmap, the daily output-speed bar chart and rankings for tools, models and sessions. The subscription quota view adds a Free daily limit `免费日限额` card with the latest hit, its spend and the hit history. |
| All time `全部时间` | Everything from the first session to now: the same style of cards, a 30-day output-speed chart and cumulative rankings. |

The expanded state, active tab, month metric and colour style are kept in the host's plugin stores (`hud.expanded`, `hud.tab`, `hud.metric`, `hud.style`), so they survive a restart. Free-limit events, scan watermarks and cached episode usage live in a fifth store, `hud.freeLimit`, and the output-speed rounds live in a sixth, `hud.speed`. All of them are shared by every window. The compact HUD opens once after the plugin is first enabled; after that the shortcut or command palette toggles it.

## Language

The interface follows the language chosen in OpenCode Desktop. Simplified Chinese (`zh`) switches the HUD, side panel, commands and formatting to Chinese; English and all other languages use English. Number and date formatting follow the same choice: `128.39万` and `12月24日 周四` on the Chinese side, `1.28M` and `Thursday, December 24, 2026` in English.

Messages live in `locales/en.json` and `locales/zh.json`, with an embedded copy in `catalogs.js` so the plugin still renders on hosts that do not expose the `I18n` service. Changing the app language redraws the HUD and the side panel; the command titles and other strings the host registers at load time use the language active when the plugin loads.

## Styles

The HUD and the side panel come with three colour styles. A style is a palette of the host's semantic colour tokens: it changes the accent, the token series (input, output, reasoning, cache read, cache write), the chart bars, the heatmap and the quota meters, and nothing else.

| Style | Name in the UI | Palette |
| --- | --- | --- |
| `opencode` | `OpenCode` | The default. Blue input, green output, purple reasoning, cyan cache read, orange cache write; blue heatmap; cyan and purple quota meters. |
| `freecode` | `FreeCode` | Purple input, cyan output, yellow reasoning, green cache read, pink cache write; purple heatmap; cyan and yellow quota meters. |
| `terminal` | `Terminal` (`终端` in the Chinese UI) | Blue input, cyan output, yellow reasoning, green cache read, purple cache write; green heatmap; green and yellow quota meters. |

Switch styles in either of two ways:

| Action | How |
| --- | --- |
| Cycle styles | Click the style name at the top right of the HUD (compact or expanded) or of the side panel. Each click moves OpenCode → FreeCode → Terminal → OpenCode; the hover tooltip names the current style and the one a click switches to. |
| Pick a style | Run `Usage HUD style: OpenCode`, `Usage HUD style: FreeCode` or `Usage HUD style: Terminal` from the command palette (Chinese UI: `用量悬浮窗风格：…`). |

The choice is stored in `hud.style` and applies to the HUD and the side panel together. A missing or unknown value falls back to `OpenCode` without rewriting the store.

Styles are colour-only. The plugin draws through the host's declarative UI primitives, which take semantic colour tokens rather than CSS, hex colours or fonts; typography, spacing and layout are the same in every style, so `Terminal` is a neon palette on host tokens, not a literal terminal look. The screenshots below show the current version, including the style button in the header.

## Screenshots

Light-theme images are the default below; in GitHub dark mode the matching dark-theme images appear automatically. All screenshots use the fictional fixture described above.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/compact.png">
  <img src="assets/en/light/compact.png" width="520" alt="Compact floating HUD showing a fictional session called Add CSV export to reports">
</picture>

*Compact HUD (464 × 340).*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/session.png">
  <img src="assets/en/light/session.png" width="840" alt="Expanded current session tab">
</picture>

*Session tab (840 × 800).*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/today.png">
  <img src="assets/en/light/today.png" width="840" alt="Today tab">
</picture>

*Today tab.*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/month.png">
  <img src="assets/en/light/month.png" width="840" alt="Month tab in token view">
</picture>

*Month tab, token view, scrolled to the top.*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/heatmap.png">
  <img src="assets/en/light/heatmap.png" width="840" alt="Daily usage heatmap on the month tab">
</picture>

*Month tab, scrolled to the 16-week heatmap and the daily activity chart.*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/quota.png">
  <img src="assets/en/light/quota.png" width="840" alt="Month tab switched to subscription quota">
</picture>

*Month tab switched to subscription quota.*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/limits.png">
  <img src="assets/en/light/limits.png" width="840" alt="Free daily limit card and hit history on the month tab">
</picture>

*Month tab, scrolled to the free daily limit card and its hit history.*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/en/dark/day.png">
  <img src="assets/en/light/day.png" width="840" alt="Day detail opened from the heatmap">
</picture>

*A single day opened by clicking a heatmap cell.*

## Install

OpenCode Desktop V2 is required, with GUI plugin support enabled; the GUI plugin API is still experimental. The plugin declares contract `1.20`, so it loads on a 1.20 host and later 1.x hosts. It was built and tested on the Windows stable build. `plugin.toml` lists Windows, macOS and Linux, but the other two platforms have not been tried yet.

### Copy to your Agent for one-click install

Copy this to your Agent:

```text
Install this plugin for me: https://github.com/ZetaOvO/opencode-usage-hud
```

Or install it by hand:

Copy the `usage-hud` folder from this repository into the `plugins` directory of your OpenCode data folder. On Windows stable that is `%APPDATA%\rune-opencode.stable\plugins\usage-hud`; on the regular Windows channel use `%APPDATA%\rune-opencode\plugins\usage-hud`. On macOS look for the `rune-opencode` or `rune-opencode.stable` folder under `~/Library/Application Support` and use its `plugins` subfolder in the same way.

```powershell
git clone https://github.com/ZetaOvO/opencode-usage-hud.git
cd opencode-usage-hud
Copy-Item -Recurse .\usage-hud "$env:APPDATA\rune-opencode.stable\plugins\usage-hud"
```

Restart OpenCode Desktop. On first load a dialog asks to enable **Usage HUD** and lists the `windows` capability it uses for auxiliary windows. Allow it and the HUD opens. The approval is tied to the hash of the plugin files, so after editing any file the question comes up again. Recent builds also provide a Reload button under Settings → Extensions → Plugins.

To try the plugin without installing it, quit the running app and launch it with `--plugin-dir`. That launch runs the folder without a trust prompt, and saving a file reloads the plugin in place.

```powershell
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-desktop.exe" --plugin-dir "C:\path\to\opencode-usage-hud\usage-hud" --plugin-hot
```

## Use

| Action | How |
| --- | --- |
| Show or hide the HUD | `Ctrl+Shift+U`, or `Cmd+Shift+U` on macOS, or the command `Usage HUD: open / close` (`用量悬浮窗：打开 / 关闭` in the Chinese UI) |
| Expand or collapse | `Expand` / `Collapse` at the top right, or the command `Usage HUD: expand / collapse` (`展开` / `收起`, command `用量悬浮窗：展开 / 收起`) |
| Open or hide the side panel | `Ctrl+Shift+Y` (`Cmd+Shift+Y` on macOS), the slash command `/usage-hud`, or a click on the token item in the title bar |
| Refresh now | The circular arrow `Refresh usage` at the top right of the HUD |
| Switch colour style | The style name at the top right of the HUD or the side panel cycles between OpenCode, FreeCode and Terminal; see [Styles](#styles) |

The four tab buttons sit right below the HUD title bar, with the last refresh time on the right. The Session tab follows the session routed on the left side of the main window; the other three tabs use server-side aggregates.

On the Month tab, `Subscription quota` (`月订阅额度消耗`) shows the OpenCode Go limits and Console budgets reported for the signed-in workspace. The workspace name appears at the top right of the card. Monthly, weekly and 5-hour rolling windows each show the percentage used, the reset time and whether the window is limited; each Console budget shows spent against limit. If the local server has no quota data, the view explains that instead of falling back to token numbers. After an error the last good values stay on screen with a note. Switching back to `Token usage` (`Token 消耗`) is one click either way.

The compact HUD's bottom strip and the side panel's `Quota resets` (`额度重置`) card show two reset times side by side. The free-tier time is estimated from `retryAfterMs` on the newest `provider.free-limit` error found in any session. The paid time is the nearest `resetsAt` still in the future among the OpenCode Go windows and Console budgets, or the most recent one once every meter has passed; hovering the value lists every reset time. Both read `No limit hits yet` / `No paid quota` when there is nothing to show.

Below the quota card, `Free daily limit` (`免费日限额`) shows the latest hit with the tokens, cache hit rate, output speed, prompts, sessions, tool calls, cost and model counted between the previous estimated reset and that hit, followed by the hit history, newest first. Hits within 20 minutes of an episode's first hit merge into one row with a hit-count badge. When a retry landed before the previous estimate had passed, the window has no new tokens and the row reads `No new usage` / `Retried while limited` (`未新增用量` / `限流中重试`). If some session could not be read, the card says how many sessions failed next to the history it already has; the missing session is retried on the next scan.

Output speed appears as `tok/s` in the compact HUD, the side panel, the session hero card, the metric cards and model rows of the Today, Month, All time and day views, and the free-limit card. Hovering the value explains the method: output tokens per second while the model is generating, including reasoning tokens, with tool wait excluded. The activity charts at the bottom of the Month and All time tabs plot the same speed per local day, scaled to the fastest day in the range, and hovering a bar shows that day's speed and output tokens. A range with no qualifying rounds reads `—` instead of a number.

The heatmap covers the last 16 weeks, 112 local days ending today, one cell per day. Cells use four shades of blue relative to the busiest day in that window; days without usage are grey, future days in the current week stay blank, and today is outlined. Hovering a cell reads out the date and token total, and clicking one opens that day's detail: hero card, metric cards, the five token cards, tool calls and model usage. `Back to month` (`返回本月`) goes back. While the quota view is active the cells are still coloured by token use, and the tooltip adds an estimated share of the month's quota (`about N% of the monthly quota` in English, `约占月额度` in Chinese). That estimate is the day's tokens divided by the month's tokens, multiplied by the current monthly quota percentage. It is not a per-day bill from the server.

## Data and calculations

All requests go through the host's `Server` service against the local server, which attaches authentication. The plugin never talks to a port directly.

| Data | Endpoint | Notes |
| --- | --- | --- |
| Current session | `GET /api/session/{id}` | `tokens{input,output,reasoning,cache{read,write}}`, `cost`, `title`, `model`, `time`, `agent` |
| Tool calls | `GET /api/session/{id}/message?limit=200&order=asc` plus `cursor` pages | Counts `type == "tool"` parts in assistant messages. `completed` counts as succeeded, `error` as failed, anything else as unfinished. Prompts are user messages. |
| Output speed | `GET /api/session/{id}/message?type=assistant&limit=40&order=desc` plus `cursor` pages | A round qualifies when the assistant message carries `tokens` and `time.streamed - time.created` is between 250 ms and 15 minutes, with output above zero. Output is `tokens.output + tokens.reasoning`; duration is `streamed - created`, so the wait for the first token is included and tool execution is not. Rounds are kept per session in `hud.speed`, up to 6,000 rounds each for up to 200 recently updated sessions. |
| Month and all time | `GET /api/experimental/session/stats?from=…&to=…&timezone=Asia/Shanghai&tools=detail` | Sessions, prompts, tokens, cost, tool totals and per-tool usage with P50 duration, active days, streak, daily activity and model ranking. All time starts at `from=0`. The step counts the server returns are not displayed. |
| Today | The same stats endpoint, from today's 00:00 to now | Same fields as Month. |
| Session ranking | `GET /api/session?limit=50&order=desc` | Sub-sessions are skipped, then root sessions are sorted by tokens within the selected range; the top 8 are shown. |
| Daily heatmap | The same stats endpoint, one request per day for 112 days | Six concurrent requests. Past days are cached for the life of the plugin; today is refreshed every 20 seconds. Failed days are retried after 30 seconds. |
| Day detail | The same stats endpoint for the selected day | Loaded on click and cached like a past heatmap day. |
| Subscription quota | `GET /api/experimental/usage/limits` | OpenCode Go monthly, weekly and 5-hour rolling limits with `percent`, `limited` and `resetsAt`; Console `budgets` with `limit`, `spent`, `resetsAt`, `shared`; workspace id and name. |
| Free daily-limit hits | `GET /api/session/{id}/message?type=idle&limit=200&order=desc` plus `cursor` pages | Only `type == "idle"` messages whose `error.type` is `provider.free-limit`; deduplicated by message id. Up to 200 sessions per scan (the 50-session page plus four cursor pages), ten pages per session, five sessions at a time. Only sessions whose `time.updated` changed since the last successful scan are read; a session that fails to load keeps its old watermark. |
| Free-limit spend | The same stats endpoint, without `tools=detail`, over each episode's window | Cached per window in `hud.freeLimit`; up to 24 missing windows per pass, three at a time. The episode's output speed is computed from the speed rounds over the same window and cached with it. |
| Quota reset times | Derived from the rows above | Free: `time.created + error.retryAfterMs`, keeping the latest estimate inside each episode. Paid: every `resetsAt` reported by `/api/experimental/usage/limits`. |

A few definitions worth writing down. Total tokens are `input + output + reasoning + cache.read + cache.write`. Cache hit rate is `cache.read / (input + cache.read)`; cache writes are not part of the denominator. Cost is the `cost` value the server returns, so free models show `$0.00`. Day boundaries and date labels use a fixed UTC+08:00 offset, and stats requests pass `timezone=Asia/Shanghai`, regardless of the machine's own time zone.

Output speed is a time-weighted average: the output tokens of the selected rounds divided by their combined generation time, rounded to one decimal place. It is shown overall, per model (keyed by provider, model id and variant) and per local day. Messages without timing data, such as user messages or assistant messages without `streamed`, contribute nothing. A range with no qualifying rounds shows `—`. The same calculation gives the output speed of a free-limit episode's spend window.

Free-limit events are grouped into episodes: sorted by time, a hit within 20 minutes of the episode's first hit joins it, and the episode's estimated reset is the latest `time.created + retryAfterMs` among its events (events without a positive `retryAfterMs` add nothing). An episode's spend window runs from the previous episode's estimated reset, or from local midnight if that reset is earlier, up to the episode's first hit. If the previous estimate had not passed yet, the window is empty and the request shows as no new usage. Events, watermarks and cached windows are kept in the `hud.freeLimit` store (newest 400 events and 48 cached windows), so several windows and restarts share one history. The episode's speed is recomputed from the speed rounds whenever they change, so it always covers exactly that window.

Refreshes are driven by `message.*` and `session.*` events with a 0.65 second debounce. Session data is fetched at most every 2.5 seconds and aggregates at most every 20 seconds; the refresh button forces both. The output-speed scan starts after the aggregate load. It reads only sessions whose `time.updated` changed since the last successful scan, pages backwards until it reaches the newest round it already had and appends from there, or rebuilds a session from its first message when it reaches the end (which covers reverts and deletions). Results are merged per session into `hud.speed`, so a scan in one window is reused by the others. When the server reconnects, the heatmap cache is dropped, limit history and output speed are re-scanned from scratch, and session, aggregate and quota data are loaded again.

## Known limitations

| Area | Detail |
| --- | --- |
| Tool call counts | Per session, messages are read from up to 6 pages of 200, so 1,200 messages. Longer sessions can undercount tool calls. Token totals and cost still come from the session summary and stay accurate. |
| Output speed | Derived from local message timestamps rather than provider-side timing, so it includes the wait for the first token and excludes tool wait. Rounds faster than 250 ms or slower than 15 minutes are skipped as outliers, and messages without `streamed` timing are not counted. A range with no qualifying rounds shows `—`. |
| Speed scan cost | The first scan reads assistant messages for every listed session: pages of 40, up to 50 pages per session, three sessions at a time. On a large history this can take a few seconds and transfer a sizeable amount of message data once; afterwards only sessions whose `time.updated` changed are read, and stored rounds survive restarts. A session that fails, or cannot be paged back to its previous newest round within the page cap, keeps its old rounds and is counted as failed. |
| Experimental endpoints | Month, all-time and heatmap data come from `/api/experimental/session/stats` and `/api/experimental/usage/limits`, which may change between OpenCode releases. Missing fields are normalised to zero or empty values, and a failed load shows an error with retry; the layout may still need an update if the API changes shape. |
| Quota view | Requires a signed-in local server that reports OpenCode Go or Console budget data. Otherwise the view shows an explanation or an error and keeps the previous values. It never switches back to the token view on its own. |
| Free-limit reset time | The free daily limit has no query endpoint. Reset times are estimated from `retryAfterMs`; they are not exact, and the server decides when a retry is accepted. A retry can still be rejected after the estimate has passed, and that new error then produces a new estimate. |
| Free-limit history | Only sessions returned by the session list (up to 200 per scan) are read, ten pages of 200 idle messages each. Hits in older messages beyond that, or in sessions the server no longer lists, are not seen. Spend windows and their output speeds follow the estimated resets, so they are as approximate as the estimates. |
| Paid reset times | Only `resetsAt` values returned by `/api/experimental/usage/limits` are shown. A free account with just a workspace and no Go meters or budgets sees `No paid quota`. |
| Scope | Only the routed local session and the local server's aggregates are counted. Remote server sessions are not included. |
| Heatmap requests | The first visit to the Month tab sends 112 daily stat requests, six at a time. Most local servers answer quickly, but on a slow machine the heatmap takes a moment to fill in. Nothing is prefetched while the HUD is closed; only today is refreshed while the Month tab is open. |
| Window chrome | Auxiliary plugin windows have no borderless drag API, so the HUD keeps the system title bar and cannot be made click-through. Docking to the top-right of the main window, with DPI-aware clamping to the display work area, uses `Windows.ParentBounds()` and `Windows.Displays()` from host 1.22 and later; on a 1.20 host the system chooses the initial position. |
| Language | The interface follows the app language and ships English and Simplified Chinese catalogs. Other languages, including Traditional Chinese (`zht`), fall back to English for now. |
| Colour styles | Styles remap the host's semantic colour tokens only; typography and layout are shared, so the three styles differ in colour, not in shape. |
| Platforms | Developed and tested on Windows. The manifest allows macOS and Linux, but neither has been verified. |

## Repository layout

```
opencode-usage-hud/
├─ README.md           English README (this file)
├─ README.zh-CN.md     Chinese README
├─ LICENSE
├─ assets/             Screenshots with fictional demo data
│  ├─ en/light/        English UI, light theme
│  ├─ en/dark/         English UI, dark theme
│  ├─ zh/light/        Chinese UI, light theme
│  └─ zh/dark/         Chinese UI, dark theme
└─ usage-hud/          The plugin folder; copy this into <data>/plugins/
   ├─ plugin.toml      Manifest: id "usage-hud", contract 1.20, capability "windows"
   ├─ init.js          Window half: windows, panel, commands, title bar item, caching and refresh scheduling
   ├─ hud.js           Compact HUD and expanded dashboard
   ├─ widgets.js       Shared widgets: metric cards, split bar, activity chart, ranking lists, heatmap
   ├─ panel.js         Session side panel
   ├─ styles.js        Colour style palettes (OpenCode, FreeCode, Terminal) as host colour tokens
   ├─ data.js          Requests and normalisation for sessions, messages, stats, limits, rankings, free-limit scanning, output-speed scanning and aggregation, and quota reset helpers
   ├─ format.js        Language-aware number, token, percent, cost, speed, time and duration formatting
   ├─ i18n.js          Host I18n binding and fallback translator
   ├─ catalogs.js      Generated embedded copy of the locale catalogs
   └─ locales/
      ├─ en.json       English messages
      └─ zh.json       Simplified Chinese messages
```

Only `plugin.toml`, the allowed script and data files, and the host's `locales/<id>.json` catalogs belong in `usage-hud/`, so the READMEs, license and images stay at the repository root. That is why the plugin lives in its own subfolder.

## Development

The plugin is plain CommonJS written for ES2021, with no build step; `node --check` passes on every file. The UI uses only the `ui.*` primitives and `view.Memo` / `view.Handler` available in contract 1.20, with semantic theme tokens for colour, so it follows the app's light and dark themes and does not depend on 1.22 widgets. `catalogs.js` is generated from `locales/en.json` and `locales/zh.json` and kept in sync with them.

Development was checked with a Node script that mocks the host (`@opencode/plugin`, `@opencode/ui`, and the `Server`, `Sessions`, `Store`, `Windows`, `Layout` and `I18n` services). It covers startup, auto-open, compact and expanded rendering, all four tabs, the quota switch, the free-limit card and reset strip, opening a day from the heatmap, returning to the month, the side panel, the title bar item and offline error states, and validates every `ui.*` call against the 1.20 type declarations. For styles it cycles and picks all three, renders every tab in each of them, and checks that every colour the plugin emits is a host colour token. For free limits it exercises idle-message paging, watermark skipping, partial scan failures and recovery, reconnect rescans, store merges between windows, and the episode, window and reset helpers, and it was also run against a live local server. For output speed it checks per-message qualification, store normalisation and per-session merge, first scans, incremental scans that stop at the previous newest round, full rebuilds after reverts, page-cap failures that keep the old rounds, overall, per-model and per-day aggregation, and the speed shown on free-limit episodes. The scanner was also run against the live local server: a cold scan, a second pass with no changed sessions that issued no message requests, and a pass over one stale session that stopped at its existing newest round and reproduced the same rounds. The same flows are run with the Chinese catalog, the English catalog, a mock host without the `I18n` service (where the embedded Chinese catalog is used), and a third language that falls back to English. The mock host is a development tool and is not shipped here. The numbers in the screenshots came from a second pass against the same mock with the fictional fixture described at the top of this file.

## License

MIT. See [LICENSE](LICENSE).
