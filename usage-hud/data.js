// Data loading and normalization for the OpenCode usage HUD.
// All network reads go through `request(method, path)` and target the local server.
"use strict";

const F = require("./format.js");
const I = require("./i18n.js");

const EMPTY_TOKENS = Object.freeze({ input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 });

// Calendar math follows the stats API timezone (Asia/Shanghai, UTC+08:00), not the VM clock.
const STATS_TIMEZONE = "Asia/Shanghai";
const DAY_MS = 86400000;

// Free-tier daily-limit tracking. The local server reports the limit as a message error
// (`provider.free-limit`) on idle messages; hits within the same burst are merged into one
// episode. `retryAfterMs` is only an estimate of when requests may be accepted again.
const FREE_LIMIT_ERROR = "provider.free-limit";
const FREE_EPISODE_GAP_MS = 20 * 60 * 1000;
const FREE_SCAN_PAGE_SIZE = 200;
const FREE_SCAN_MAX_PAGES = 10;
const FREE_SCAN_CONCURRENCY = 5;
const FREE_SCAN_MAX_SESSIONS = 200;
const FREE_SCAN_EXTRA_PAGES = 4;
const FREE_STORE_VERSION = 1;
const FREE_STORE_MAX_EVENTS = 400;
const FREE_STORE_MAX_USAGE = 48;

// Output speed (tok/s). The stats API has no timing fields, so rounds come from assistant
// messages: `genMs = time.streamed - time.created` covers time to first token plus streaming
// but not tool execution or idle time; `out = tokens.output + tokens.reasoning`. Rounds shorter
// than 250 ms or longer than 15 minutes are ignored as unreliable (same window as Codex HUD).
const SPEED_STORE_VERSION = 1;
const SPEED_MIN_MS = 250;
const SPEED_MAX_MS = 15 * 60 * 1000;
const SPEED_SCAN_PAGE_SIZE = 40;
const SPEED_SCAN_MAX_PAGES = 50;
const SPEED_SCAN_CONCURRENCY = 3;
const SPEED_SCAN_MAX_SESSIONS = 200;
const SPEED_SCAN_EXTRA_PAGES = 4;
const SPEED_STORE_MAX_SESSIONS = 200;
const SPEED_STORE_MAX_ROUNDS = 6000;

function num(value) {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
}

/**
 * Accepts either the API shape `{ input, output, reasoning, cache: { read, write } }` or an
 * already-normalized `{ input, output, reasoning, cacheRead, cacheWrite }`, so helpers can
 * safely pass normalized tokens to each other.
 */
function normalizeTokens(tokens) {
    const t = tokens && typeof tokens === "object" ? tokens : {};
    const cache = t.cache && typeof t.cache === "object" ? t.cache : null;
    return {
        input: num(t.input),
        output: num(t.output),
        reasoning: num(t.reasoning),
        cacheRead: cache ? num(cache.read) : num(t.cacheRead),
        cacheWrite: cache ? num(cache.write) : num(t.cacheWrite),
    };
}

function totalTokens(tokens) {
    const t = normalizeTokens(tokens);
    return t.input + t.output + t.reasoning + t.cacheRead + t.cacheWrite;
}

function cacheHitRate(tokens) {
    const t = normalizeTokens(tokens);
    const denom = t.input + t.cacheRead;
    return denom > 0 ? t.cacheRead / denom : null;
}

function emptyToolSummary() {
    return { calls: 0, succeeded: 0, failed: 0, unfinished: 0, byName: {}, steps: 0, prompts: 0, messages: 0 };
}

function summarizeMessages(messages, acc) {
    const summary = acc || emptyToolSummary();
    if (!Array.isArray(messages)) return summary;
    for (const message of messages) {
        if (!message || typeof message !== "object") continue;
        summary.messages += 1;
        if (message.type === "user") summary.prompts += 1;
        if (message.type !== "assistant") continue;
        summary.steps += 1;
        const content = Array.isArray(message.content) ? message.content : [];
        for (const part of content) {
            if (!part || part.type !== "tool") continue;
            const name = typeof part.name === "string" && part.name ? part.name : "unknown";
            let entry = summary.byName[name];
            if (!entry) entry = summary.byName[name] = { name, calls: 0, succeeded: 0, failed: 0, unfinished: 0 };
            summary.calls += 1;
            entry.calls += 1;
            const status = part.state && part.state.status;
            if (status === "completed") {
                summary.succeeded += 1;
                entry.succeeded += 1;
            } else if (status === "error") {
                summary.failed += 1;
                entry.failed += 1;
            } else {
                // "running" and "streaming" are still in flight.
                summary.unfinished += 1;
                entry.unfinished += 1;
            }
        }
    }
    return summary;
}

function toolsFromSummary(summary) {
    if (!summary) return null;
    return {
        calls: num(summary.calls),
        succeeded: num(summary.succeeded),
        failed: num(summary.failed),
        unfinished: num(summary.unfinished),
    };
}

function topToolEntries(byName, limit) {
    const items = Object.keys(byName || {}).map((name) => {
        const e = byName[name];
        return {
            name,
            calls: num(e.calls),
            succeeded: num(e.succeeded),
            failed: num(e.failed),
            unfinished: num(e.unfinished),
            rate: e.calls > 0 ? e.succeeded / e.calls : null,
            durationP50: null,
        };
    });
    items.sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
    return limit ? items.slice(0, limit) : items;
}

function normalizeStats(raw) {
    const data = raw && typeof raw === "object" ? raw : {};
    const rawTools = data.tools && typeof data.tools === "object" ? data.tools : {};
    const rawTotals = rawTools.totals && typeof rawTools.totals === "object" ? rawTools.totals : {};
    const usage = Array.isArray(rawTools.usage)
        ? rawTools.usage
              .filter((item) => item && typeof item.name === "string")
              .map((item) => ({
                  name: item.name,
                  calls: num(item.calls),
                  succeeded: num(item.succeeded),
                  failed: num(item.failed),
                  unfinished: num(item.unfinished),
                  durationP50: item.durationP50 === undefined || item.durationP50 === null ? null : num(item.durationP50),
                  rate: num(item.calls) > 0 ? num(item.succeeded) / num(item.calls) : null,
              }))
              .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name))
        : [];

    const activity = Array.isArray(data.activity)
        ? data.activity
              .filter((day) => day && typeof day.date === "string")
              .map((day) => ({ date: day.date, steps: num(day.steps) }))
              .sort((a, b) => a.date.localeCompare(b.date))
        : [];

    const models = Array.isArray(data.models)
        ? data.models
              .filter((entry) => entry && typeof entry === "object")
              .map((entry) => {
                  const t = normalizeTokens(entry.tokens);
                  const model = entry.model && typeof entry.model === "object" ? entry.model : {};
                  return {
                      model: {
                          id: typeof model.id === "string" ? model.id : "unknown",
                          providerID: typeof model.providerID === "string" ? model.providerID : "",
                          variant: typeof model.variant === "string" ? model.variant : "",
                      },
                      steps: num(entry.steps),
                      tokens: t,
                      total: totalTokens(t),
                      cost: num(entry.cost),
                  };
              })
              .sort((a, b) => b.total - a.total)
        : [];

    return {
        range: {
            from: num(data.range && data.range.from),
            to: num(data.range && data.range.to),
        },
        sessions: num(data.sessions),
        subagents: num(data.subagents),
        prompts: num(data.prompts),
        steps: num(data.steps),
        tokens: normalizeTokens(data.tokens),
        cost: num(data.cost),
        tools: {
            mode: typeof rawTools.mode === "string" ? rawTools.mode : "summary",
            totals: {
                calls: num(rawTotals.calls),
                succeeded: num(rawTotals.succeeded),
                failed: num(rawTotals.failed),
                unfinished: num(rawTotals.unfinished),
            },
            usage,
        },
        activeDays: num(data.activeDays),
        streak: num(data.streak),
        activity,
        models,
    };
}

// ---- Date helpers (local timezone) -------------------------------------------------------

function localTimeZone() {
    return STATS_TIMEZONE;
}

/** Epoch ms of 00:00 on the Asia/Shanghai calendar day containing `ts`. */
function startOfDay(ts) {
    return F.startOfZoneDay(ts);
}

/** Epoch ms of 00:00 on the first day of the Asia/Shanghai month containing `ts`. */
function startOfMonth(ts) {
    return F.startOfZoneMonth(ts);
}

/** `YYYY-MM-DD` in Asia/Shanghai for a timestamp or Date. */
function dateKeyLocal(date) {
    return F.zoneDateKey(date instanceof Date ? date.getTime() : date);
}

/**
 * Build one entry per Asia/Shanghai calendar day from startTs through endTs, filling gaps with 0.
 * `speedByDay` maps `YYYY-MM-DD` to a `speedOverview().byDay` bucket and adds the day's speed
 * and output tokens to each entry.
 */
function buildDaySeries(activity, startTs, endTs, speedByDay) {
    const byDate = Object.create(null);
    for (const day of activity || []) {
        if (day && typeof day.date === "string") byDate[day.date] = Math.max(byDate[day.date] || 0, num(day.steps));
    }
    const speedDays = speedByDay && typeof speedByDay === "object" ? speedByDay : {};
    const series = [];
    const end = startOfDay(endTs);
    let t = startOfDay(startTs);
    for (let i = 0; i < 400; i++) {
        if (t > end) break;
        const p = F.zoneParts(t);
        const key = F.zoneDateKey(t);
        const sp = speedDays[key];
        series.push({
            key,
            steps: byDate[key] || 0,
            speed: sp && sp.tokPerSec !== null && sp.tokPerSec !== undefined ? num(sp.tokPerSec) : null,
            out: sp ? num(sp.out) : 0,
            rounds: sp ? num(sp.n) : 0,
            day: p.day,
            month: p.month,
            year: p.year,
        });
        t += 86400000;
    }
    return series;
}

// ---- Server reads ------------------------------------------------------------------------

function httpError(res) {
    if (!res) return I.t("error.noResponse");
    if (res.error) return String(res.error);
    return "HTTP " + res.status;
}

async function loadSession(request, sessionId, options) {
    if (!sessionId) return { ok: false, status: 0, error: I.t("error.noActiveSession") };
    const maxPages = Math.max(1, Math.min(50, num(options && options.maxPages) || 6));
    const encodedId = encodeURIComponent(sessionId);
    const info = await request("GET", "/api/session/" + encodedId);
    if (!info || !info.ok || !info.json || !info.json.data) {
        const status = info ? info.status : 0;
        return {
            ok: false,
            status,
            notFound: status === 404 || status === 400,
            error: status === 404 ? I.t("error.sessionNotFound") : httpError(info),
        };
    }

    const tools = emptyToolSummary();
    let toolsOk = true;
    let path = "/api/session/" + encodedId + "/message?limit=200&order=asc";
    let previousCursor = null;
    for (let page = 0; page < maxPages; page++) {
        const res = await request("GET", path);
        if (!res || !res.ok || !res.json || !Array.isArray(res.json.data)) {
            toolsOk = false;
            break;
        }
        summarizeMessages(res.json.data, tools);
        const next = res.json.cursor && typeof res.json.cursor.next === "string" ? res.json.cursor.next : null;
        if (!next || next === previousCursor || res.json.data.length === 0) break;
        previousCursor = next;
        path = "/api/session/" + encodedId + "/message?limit=200&cursor=" + encodeURIComponent(next);
    }

    return { ok: true, session: info.json.data, tools: toolsOk ? tools : null };
}

/** Parses the payload of `/api/experimental/usage/limits` (Go allowance + Console budgets). */
function normalizeLimits(raw) {
    if (!raw || typeof raw !== "object") return null;
    const v = raw.data && typeof raw.data === "object" ? raw.data : raw.data === null ? null : raw;
    if (!v || typeof v !== "object") return null;
    const w = v.workspace;
    if (!w || typeof w !== "object" || typeof w.usageURL !== "string") return null;
    const meter = (m) =>
        m && typeof m === "object" && typeof m.percent === "number" && typeof m.limited === "boolean" && typeof m.resetsAt === "number"
            ? { percent: Math.max(0, Math.min(100, num(m.percent))), limited: m.limited, resetsAt: num(m.resetsAt) }
            : null;
    let go = null;
    if (v.go && typeof v.go === "object") {
        const rolling = meter(v.go.rolling);
        const weekly = meter(v.go.weekly);
        const monthly = meter(v.go.monthly);
        if (rolling && weekly && monthly) go = { rolling, weekly, monthly };
    }
    const budgets = Array.isArray(v.budgets)
        ? v.budgets
              .filter((b) => b && typeof b === "object" && typeof b.id === "string" && typeof b.limit === "number" && typeof b.spent === "number")
              .map((b) => ({
                  id: b.id,
                  limit: num(b.limit),
                  spent: num(b.spent),
                  resetsAt: num(b.resetsAt),
                  shared: b.shared === true,
              }))
        : [];
    return {
        workspace: {
            id: typeof w.id === "string" ? w.id : "",
            name: typeof w.name === "string" ? w.name : "",
            usageURL: w.usageURL,
        },
        go,
        budgets,
    };
}

/** Fetches normalized stats for one time range. `withTools` adds the per-tool breakdown. */
async function loadStats(request, from, to, withTools) {
    const tz = encodeURIComponent(localTimeZone());
    const path =
        "/api/experimental/session/stats?from=" +
        num(from) +
        "&to=" +
        num(to) +
        "&timezone=" +
        tz +
        (withTools ? "&tools=detail" : "");
    const res = await request("GET", path);
    if (!res || !res.ok || !res.json || !res.json.data) {
        return { ok: false, status: res ? res.status : 0, stats: null, error: httpError(res) };
    }
    return { ok: true, status: res.status || 200, stats: normalizeStats(res.json.data), error: null };
}

/** Fetches stats for one display-zone calendar day (`YYYY-MM-DD`); today is clamped to `now`. */
async function loadDayStats(request, key, now, withTools) {
    const bounds = F.zoneDayBounds(key);
    if (!bounds) return { ok: false, status: 0, stats: null, error: I.t("error.invalidDate") };
    const at = typeof now === "number" ? now : Date.now();
    let from = bounds.from;
    let to = bounds.to;
    if (to > at) to = Math.max(from, at);
    return loadStats(request, from, to, withTools);
}

async function loadAggregates(request, now) {
    const at = typeof now === "number" ? now : Date.now();
    const monthStart = startOfMonth(at);
    const dayStart = startOfDay(at);
    const tz = encodeURIComponent(localTimeZone());
    const statsPath = (from, to, withTools) =>
        "/api/experimental/session/stats?from=" +
        from +
        "&to=" +
        to +
        "&timezone=" +
        tz +
        (withTools ? "&tools=detail" : "");

    const [monthRes, allRes, listRes, todayRes, limitsRes] = await Promise.all([
        request("GET", statsPath(monthStart, at, true)),
        request("GET", statsPath(0, at, true)),
        request("GET", "/api/session?limit=50&order=desc"),
        request("GET", statsPath(dayStart, at, true)),
        request("GET", "/api/experimental/usage/limits"),
    ]);

    const readStats = (res) =>
        res && res.ok && res.json && res.json.data ? normalizeStats(res.json.data) : null;
    const todayStats = readStats(todayRes);
    const limitsReady = limitsRes && limitsRes.ok && limitsRes.json !== undefined;

    return {
        monthStart,
        fetchedAt: Date.now(),
        month: readStats(monthRes),
        all: readStats(allRes),
        today: todayStats,
        limits: limitsReady ? normalizeLimits(limitsRes.json) : null,
        sessions: listRes && listRes.ok && listRes.json && Array.isArray(listRes.json.data) ? listRes.json.data : null,
        sessionsCursor:
            listRes && listRes.ok && listRes.json && listRes.json.cursor && typeof listRes.json.cursor.next === "string"
                ? listRes.json.cursor.next
                : null,
        errors: {
            month: monthRes && monthRes.ok && monthRes.json && monthRes.json.data ? null : httpError(monthRes),
            all: allRes && allRes.ok && allRes.json && allRes.json.data ? null : httpError(allRes),
            today: todayStats ? null : httpError(todayRes),
            limits: limitsReady ? null : httpError(limitsRes),
            sessions: listRes && listRes.ok && listRes.json && Array.isArray(listRes.json.data) ? null : httpError(listRes),
        },
    };
}

/** Root conversations (subagent sessions excluded) ordered by token total for a time range. */
function rankSessions(sessions, rangeStart, limit) {
    if (!Array.isArray(sessions)) return [];
    const rows = [];
    for (const s of sessions) {
        if (!s || s.parentID) continue;
        const created = num(s.time && s.time.created);
        const updated = num(s.time && s.time.updated);
        if (rangeStart && created < rangeStart && updated < rangeStart) continue;
        const tokens = normalizeTokens(s.tokens);
        rows.push({
            id: s.id,
            title: typeof s.title === "string" && s.title ? s.title : I.t("data.untitledSession"),
            model: s.model || null,
            agent: s.agent || "",
            created,
            updated,
            cost: num(s.cost),
            tokens,
            total: totalTokens(tokens),
            hit: cacheHitRate(tokens),
        });
    }
    rows.sort((a, b) => b.total - a.total || b.updated - a.updated);
    return limit ? rows.slice(0, limit) : rows;
}

// ---- Free daily limit: events, episodes, usage and persisted store ------------------------
//
// The free daily limit is not exposed by any allowance endpoint. What the local server does
// record is the provider error on the session's idle (retry) messages:
//   { type: "idle", id, time: { created }, error: { type: "provider.free-limit", retryAfterMs, ... } }
// Compaction summaries may mention the same text but are neither assistant nor idle messages,
// and assistant messages duplicate every idle error, so only idle rows are treated as events.
// Events are deduplicated by message id; hits within 20 minutes of an episode's first hit are
// merged into one episode. A "hit" is the episode's first event; the estimated reset time is
// max(time.created + retryAfterMs) over its events.

function normalizeFreeEvent(raw) {
    if (!raw || typeof raw !== "object") return null;
    const id = typeof raw.id === "string" && raw.id ? raw.id : null;
    const sid = typeof raw.sid === "string" && raw.sid ? raw.sid : null;
    const t = Math.round(num(raw.t));
    if (!id || !sid || !(t > 0)) return null;
    return { id, sid, t, r: Math.max(0, Math.round(num(raw.r))) };
}

function freeLimitEventFromMessage(sessionId, message) {
    if (!message || typeof message !== "object" || message.type !== "idle") return null;
    const error = message.error;
    if (!error || typeof error !== "object" || error.type !== FREE_LIMIT_ERROR) return null;
    const t = Math.round(num(message.time && message.time.created));
    const id = typeof message.id === "string" ? message.id : "";
    if (!sessionId || !id || !(t > 0)) return null;
    return { id, sid: sessionId, t, r: Math.max(0, Math.round(num(error.retryAfterMs))) };
}

function normalizeUsageSpeed(raw) {
    if (!raw || typeof raw !== "object") return null;
    const s = finalizeSpeed(raw.out, raw.ms, raw.n);
    if (!(s.out > 0) || !(s.ms > 0) || !(s.n > 0)) return null;
    const rate = raw.tokPerSec === null || raw.tokPerSec === undefined ? NaN : num(raw.tokPerSec);
    if (Number.isFinite(rate) && rate > 0) s.tokPerSec = Math.round(rate * 10) / 10;
    return s;
}

function normalizeUsageLite(raw) {
    if (!raw || typeof raw !== "object") return null;
    const t = normalizeTokens(raw.tokens);
    const models = Array.isArray(raw.models)
        ? raw.models
              .filter((m) => m && typeof m === "object" && typeof m.id === "string" && m.id)
              .slice(0, 4)
              .map((m) => ({
                  id: m.id,
                  v: typeof m.v === "string" ? m.v : "",
                  steps: num(m.steps),
                  total: num(m.total),
              }))
        : [];
    return {
        tokens: { input: t.input, output: t.output, reasoning: t.reasoning, cacheRead: t.cacheRead, cacheWrite: t.cacheWrite },
        cost: num(raw.cost),
        steps: num(raw.steps),
        prompts: num(raw.prompts),
        sessions: num(raw.sessions),
        tools: num(raw.tools),
        speed: normalizeUsageSpeed(raw.speed),
        models,
    };
}

/**
 * Shrinks normalized stats to the fields kept in the persisted per-episode usage cache.
 * `speed` is the optional output-speed summary for the episode window.
 */
function compactUsageLite(stats, speed) {
    if (!stats || typeof stats !== "object") return null;
    const s = normalizeStats(stats);
    return normalizeUsageLite({
        tokens: s.tokens,
        cost: s.cost,
        steps: s.steps,
        prompts: s.prompts,
        sessions: s.sessions,
        tools: s.tools.totals.calls,
        speed,
        models: s.models.slice(0, 4).map((m) => ({ id: m.model.id, v: m.model.variant || "", steps: m.steps, total: m.total })),
    });
}

function freeUsageKey(episode) {
    return episode.id + "|" + episode.from + "|" + episode.to;
}

function normalizeFreeStore(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const events = [];
    const seen = new Set();
    for (const item of Array.isArray(src.events) ? src.events : []) {
        const ev = normalizeFreeEvent(item);
        if (!ev || seen.has(ev.id)) continue;
        seen.add(ev.id);
        events.push(ev);
    }
    events.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const scanned = {};
    if (src.scanned && typeof src.scanned === "object") {
        for (const sid of Object.keys(src.scanned)) {
            const v = Math.round(num(src.scanned[sid]));
            if (sid && v >= 0) scanned[sid] = v;
        }
    }
    const usage = {};
    if (src.usage && typeof src.usage === "object") {
        for (const key of Object.keys(src.usage)) {
            const lite = normalizeUsageLite(src.usage[key]);
            if (key && lite) usage[key] = lite;
        }
    }
    return { v: FREE_STORE_VERSION, events, scanned, usage };
}

/**
 * Builds episodes from deduplicated events and attaches cached usage. Each episode carries the
 * stats window used for its "cost": from 00:00 or the previous episode's estimated reset up to
 * the first hit. If the previous reset had not passed yet, the window collapses to the hit
 * timestamp, which captures only the failed request (no new usage).
 */
function buildFreeLimitEpisodes(events, usageCache) {
    const list = (Array.isArray(events) ? events : []).map(normalizeFreeEvent).filter(Boolean);
    list.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const episodes = [];
    let current = null;
    for (const ev of list) {
        if (!current || ev.t - current.startAt > FREE_EPISODE_GAP_MS) {
            current = { id: ev.id, startAt: ev.t, endAt: ev.t, resetAt: 0, eventCount: 0, sessions: [], _seen: new Set() };
            episodes.push(current);
        }
        if (ev.t > current.endAt) current.endAt = ev.t;
        current.eventCount += 1;
        if (!current._seen.has(ev.sid)) {
            current._seen.add(ev.sid);
            current.sessions.push(ev.sid);
        }
        if (ev.r > 0) {
            const reset = ev.t + ev.r;
            if (reset > current.resetAt) current.resetAt = reset;
        }
    }
    const cache = usageCache && typeof usageCache === "object" ? usageCache : {};
    let prev = null;
    for (const ep of episodes) {
        delete ep._seen;
        const dayStart = F.startOfZoneDay(ep.startAt);
        let from = dayStart;
        if (prev) {
            if (prev.resetAt >= ep.startAt) from = ep.startAt;
            else if (prev.resetAt > dayStart) from = prev.resetAt;
        }
        ep.dayStart = dayStart;
        ep.from = from;
        ep.to = ep.startAt;
        ep.usageKey = freeUsageKey(ep);
        const cached = cache[ep.usageKey] ? normalizeUsageLite(cache[ep.usageKey]) : null;
        ep.usage = cached;
        ep.total = cached ? totalTokens(cached.tokens) : 0;
        ep.retryOnly = !!cached && ep.total <= 0;
        prev = ep;
    }
    return episodes;
}

function pruneFreeStore(store) {
    let events = store.events;
    if (events.length > FREE_STORE_MAX_EVENTS) events = events.slice(events.length - FREE_STORE_MAX_EVENTS);
    const episodes = buildFreeLimitEpisodes(events, store.usage);
    const withUsage = episodes.filter((ep) => ep.usage).slice(-FREE_STORE_MAX_USAGE);
    const usage = {};
    for (const ep of withUsage) usage[ep.usageKey] = ep.usage;
    return { v: FREE_STORE_VERSION, events, scanned: store.scanned, usage };
}

/** Union of two persisted stores: events by id, scanned watermarks by max, usage by key. */
function mergeFreeStore(base, incoming) {
    const a = normalizeFreeStore(base);
    const b = normalizeFreeStore(incoming);
    const byId = new Map();
    for (const ev of a.events) byId.set(ev.id, ev);
    for (const ev of b.events) if (!byId.has(ev.id)) byId.set(ev.id, ev);
    const events = Array.from(byId.values()).sort((x, y) => x.t - y.t || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const scanned = Object.assign({}, a.scanned);
    for (const sid of Object.keys(b.scanned)) {
        const v = b.scanned[sid];
        if (typeof scanned[sid] !== "number" || v > scanned[sid]) scanned[sid] = v;
    }
    const usage = Object.assign({}, a.usage, b.usage);
    return pruneFreeStore({ v: FREE_STORE_VERSION, events, scanned, usage });
}

/** Reads one session's idle messages (newest first) and collects free-limit events. */
async function loadSessionLimitEvents(request, sessionId, maxPages) {
    const encoded = encodeURIComponent(sessionId);
    const events = [];
    let rows = 0;
    let path = "/api/session/" + encoded + "/message?type=idle&limit=" + FREE_SCAN_PAGE_SIZE + "&order=desc";
    let previousCursor = null;
    for (let page = 0; page < maxPages; page++) {
        const res = await request("GET", path);
        if (!res || !res.ok || !res.json || !Array.isArray(res.json.data)) {
            return { ok: false, events, rows, status: res ? res.status : 0 };
        }
        rows += res.json.data.length;
        for (const message of res.json.data) {
            const ev = freeLimitEventFromMessage(sessionId, message);
            if (ev) events.push(ev);
        }
        const next = res.json.cursor && typeof res.json.cursor.next === "string" ? res.json.cursor.next : null;
        if (!next || next === previousCursor || res.json.data.length === 0) break;
        previousCursor = next;
        path = "/api/session/" + encoded + "/message?type=idle&limit=" + FREE_SCAN_PAGE_SIZE + "&cursor=" + encodeURIComponent(next);
    }
    return { ok: true, events, rows };
}

/**
 * Scans sessions whose `time.updated` changed since the last successful scan (all sessions on
 * the first scan) for free-limit idle messages. `sessions` is the first page from
 * `/api/session?limit=50&order=desc`; `cursor` walks further pages when there are more sessions.
 */
async function scanFreeLimitEvents(request, sessions, opts) {
    const o = opts || {};
    const scanned = o.scanned && typeof o.scanned === "object" ? o.scanned : {};
    const list = [];
    const seen = new Set();
    const addSession = (s) => {
        if (!s || typeof s.id !== "string" || !s.id || seen.has(s.id) || list.length >= FREE_SCAN_MAX_SESSIONS) return;
        seen.add(s.id);
        list.push(s);
    };
    for (const s of Array.isArray(sessions) ? sessions : []) addSession(s);

    let cursor = typeof o.cursor === "string" && o.cursor ? o.cursor : null;
    let previousCursor = null;
    for (let page = 0; cursor && cursor !== previousCursor && page < FREE_SCAN_EXTRA_PAGES && list.length < FREE_SCAN_MAX_SESSIONS; page++) {
        const res = await request("GET", "/api/session?limit=50&cursor=" + encodeURIComponent(cursor));
        if (!res || !res.ok || !res.json || !Array.isArray(res.json.data)) break;
        for (const s of res.json.data) addSession(s);
        previousCursor = cursor;
        cursor = res.json.cursor && typeof res.json.cursor.next === "string" ? res.json.cursor.next : null;
        if (res.json.data.length === 0) break;
    }

    const force = !!o.force;
    const targets = [];
    for (const s of list) {
        const updated = Math.round(num(s.time && s.time.updated));
        const before = scanned[s.id];
        if (!force && typeof before === "number" && updated > 0 && before === updated) continue;
        targets.push({ id: s.id, updated });
    }
    const nextScanned = Object.assign({}, scanned);
    const events = [];
    const failed = [];
    let next = 0;
    const worker = async () => {
        while (next < targets.length) {
            const target = targets[next++];
            let res;
            try {
                res = await loadSessionLimitEvents(request, target.id, FREE_SCAN_MAX_PAGES);
            } catch (_) {
                res = { ok: false, events: [] };
            }
            if (!res.ok) {
                failed.push(target.id);
                continue;
            }
            for (const ev of res.events) events.push(ev);
            nextScanned[target.id] = target.updated > 0 ? target.updated : 0;
        }
    };
    const workers = [];
    for (let i = 0; i < Math.min(FREE_SCAN_CONCURRENCY, targets.length); i++) workers.push(worker());
    await Promise.all(workers);
    return { ok: failed.length === 0, scanned: nextScanned, events, scannedCount: targets.length, failed };
}

function freeResetInfo(episodes, now) {
    const at = typeof now === "number" ? now : Date.now();
    const list = Array.isArray(episodes) ? episodes : [];
    const latest = list.length ? list[list.length - 1] : null;
    if (!latest) return { state: "none", episode: null, resetAt: 0, at };
    if (!(latest.resetAt > 0)) return { state: "unknown", episode: latest, resetAt: 0, at };
    return { state: latest.resetAt > at ? "upcoming" : "passed", episode: latest, resetAt: latest.resetAt, at };
}

/** Paid reset times from OpenCode Go windows and Console budgets, soonest first. */
function paidResetList(limits) {
    const out = [];
    if (!limits || typeof limits !== "object") return out;
    const go = limits.go;
    if (go && typeof go === "object") {
        for (const key of ["monthly", "weekly", "rolling"]) {
            const meter = go[key];
            if (meter && num(meter.resetsAt) > 0) {
                out.push({
                    id: key,
                    kind: key,
                    resetsAt: num(meter.resetsAt),
                    percent: num(meter.percent),
                    limited: !!meter.limited,
                });
            }
        }
    }
    for (const b of Array.isArray(limits.budgets) ? limits.budgets : []) {
        if (b && num(b.resetsAt) > 0) {
            out.push({
                id: "budget-" + b.id,
                kind: "budget",
                resetsAt: num(b.resetsAt),
                percent: b.limit > 0 ? Math.max(0, Math.min(100, (b.spent / b.limit) * 100)) : 0,
                limited: b.limit > 0 && b.spent >= b.limit,
                shared: b.shared === true,
            });
        }
    }
    out.sort((a, b) => a.resetsAt - b.resetsAt);
    return out;
}

function paidResetInfo(limits, now) {
    const at = typeof now === "number" ? now : Date.now();
    const list = paidResetList(limits);
    // Prefer the soonest reset still in the future; if every meter is already past, show the
    // most recent one as passed so a stale entry cannot hide the upcoming resets.
    let next = null;
    for (const item of list) {
        if (item.resetsAt > at) {
            next = item;
            break;
        }
    }
    const upcoming = !!next;
    if (!next && list.length) next = list[list.length - 1];
    return {
        state: !next ? "none" : upcoming ? "upcoming" : "passed",
        next,
        list,
        limited: list.some((item) => item.limited),
        at,
    };
}

// ---- Output speed (tok/s): rounds, persisted store, scanning and aggregation ---------------
//
// One assistant message is one model round. The server records `time.created`, `time.streamed`
// (last generated token) and `time.completed`; only `streamed - created` is generation time.
// `tokens.output` and `tokens.reasoning` are both generated tokens, so output speed counts both.
//
// Persisted store (`hud.speed`): { v, models: [modelKey], sessions: { [sid]: { updated, rounds } } }
// where a round is the compact tuple [messageId, createdMs, outTokens, genMs, modelIndex].
// Entries are append-only per session; incremental scans stop at the previous newest round and
// a scan that reaches the start of a session rebuilds that session (handles reverts/deletes).

function speedModelKey(model) {
    const m = model && typeof model === "object" ? model : {};
    return (
        (typeof m.providerID === "string" ? m.providerID : "") +
        "|" +
        (typeof m.id === "string" && m.id ? m.id : "unknown") +
        "|" +
        (typeof m.variant === "string" ? m.variant : "")
    );
}

/** Converts one assistant message into a qualifying speed round, or null. */
function speedRoundFromMessage(message) {
    if (!message || typeof message !== "object" || message.type !== "assistant") return null;
    const id = typeof message.id === "string" && message.id ? message.id : null;
    const time = message.time && typeof message.time === "object" ? message.time : null;
    const tokens = message.tokens && typeof message.tokens === "object" ? message.tokens : null;
    if (!id || !time || !tokens) return null;
    const t = Math.round(num(time.created));
    const out = num(tokens.output) + num(tokens.reasoning);
    const ms = Math.round(num(time.streamed) - t);
    if (!(t > 0) || !(out > 0) || !(ms >= SPEED_MIN_MS) || ms > SPEED_MAX_MS) return null;
    return { id, t, out, ms, model: speedModelKey(message.model) };
}

function finalizeSpeed(out, ms, n) {
    const o = num(out);
    const m = num(ms);
    const c = Math.max(0, Math.round(num(n)));
    const rate = m > 0 && o > 0 ? Math.round((o / (m / 1000)) * 10) / 10 : null;
    return { tokPerSec: rate, out: o, ms: m, n: c };
}

function normalizeSpeedStore(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const models = [];
    const modelIndex = new Map();
    const intern = (key) => {
        const k = typeof key === "string" && key ? key : "|unknown|";
        let i = modelIndex.get(k);
        if (i === undefined) {
            i = models.length;
            models.push(k);
            modelIndex.set(k, i);
        }
        return i;
    };
    const rawModels = Array.isArray(src.models) ? src.models : [];
    const sessionsSrc = src.sessions && typeof src.sessions === "object" ? src.sessions : {};
    const sids = Object.keys(sessionsSrc)
        .filter((sid) => sid && sessionsSrc[sid] && typeof sessionsSrc[sid] === "object")
        .sort();
    const staged = [];
    for (const sid of sids) {
        const entry = sessionsSrc[sid];
        const byId = new Map();
        for (const rawRound of Array.isArray(entry.rounds) ? entry.rounds : []) {
            if (!Array.isArray(rawRound) || rawRound.length < 5) continue;
            const id = typeof rawRound[0] === "string" && rawRound[0] ? rawRound[0] : null;
            const t = Math.round(num(rawRound[1]));
            const out = num(rawRound[2]);
            const ms = Math.round(num(rawRound[3]));
            if (!id || !(t > 0) || !(out > 0) || !(ms >= SPEED_MIN_MS) || ms > SPEED_MAX_MS || byId.has(id)) continue;
            const mi = Math.round(num(rawRound[4]));
            const key = typeof rawModels[mi] === "string" && rawModels[mi] ? rawModels[mi] : "|unknown|";
            byId.set(id, { id, t, out, ms, model: key });
        }
        const rounds = Array.from(byId.values()).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        const kept = rounds.length > SPEED_STORE_MAX_ROUNDS ? rounds.slice(rounds.length - SPEED_STORE_MAX_ROUNDS) : rounds;
        staged.push({ sid, updated: Math.max(0, Math.round(num(entry.updated))), rounds: kept });
    }
    let selected = staged;
    if (staged.length > SPEED_STORE_MAX_SESSIONS) {
        selected = staged
            .slice()
            .sort((a, b) => b.updated - a.updated || (a.sid < b.sid ? -1 : 1))
            .slice(0, SPEED_STORE_MAX_SESSIONS);
    }
    selected.sort((a, b) => (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0));
    const sessions = {};
    for (const item of selected) {
        sessions[item.sid] = {
            updated: item.updated,
            rounds: item.rounds.map((r) => [r.id, r.t, r.out, r.ms, intern(r.model)]),
        };
    }
    return { v: SPEED_STORE_VERSION, models, sessions };
}

/** Flat list of rounds `{ sid, id, t, out, ms, model }` used by every aggregation helper. */
function flattenSpeedRounds(store) {
    const out = [];
    if (!store || typeof store !== "object" || !store.sessions || typeof store.sessions !== "object") return out;
    const models = Array.isArray(store.models) ? store.models : [];
    for (const sid of Object.keys(store.sessions)) {
        const entry = store.sessions[sid];
        if (!entry || !Array.isArray(entry.rounds)) continue;
        for (const r of entry.rounds) {
            if (!Array.isArray(r) || r.length < 5) continue;
            out.push({
                sid,
                id: r[0],
                t: num(r[1]),
                out: num(r[2]),
                ms: num(r[3]),
                model: typeof models[r[4]] === "string" && models[r[4]] ? models[r[4]] : "|unknown|",
            });
        }
    }
    return out;
}

/**
 * Entry-level merge for the shared store: for each session the entry with the newer
 * `updated` watermark wins (then more rounds, then canonical JSON). A newer scan always saw
 * every round an older scan saw, including a full rebuild after reverts, so no round union is
 * needed and incremental appends cannot be double counted across windows.
 */
function mergeSpeedStores(base, incoming) {
    const a = normalizeSpeedStore(base);
    const b = normalizeSpeedStore(incoming);
    const models = a.models.slice();
    const modelIndex = new Map(models.map((key, i) => [key, i]));
    const intern = (key) => {
        const k = typeof key === "string" && key ? key : "|unknown|";
        let i = modelIndex.get(k);
        if (i === undefined) {
            i = models.length;
            models.push(k);
            modelIndex.set(k, i);
        }
        return i;
    };
    const sessions = {};
    const sids = Array.from(new Set(Object.keys(a.sessions).concat(Object.keys(b.sessions)))).sort();
    for (const sid of sids) {
        const ea = a.sessions[sid] || null;
        const eb = b.sessions[sid] || null;
        let chosen = ea;
        let source = a.models;
        if (!ea) {
            chosen = eb;
            source = b.models;
        } else if (eb) {
            let takeB = false;
            if (eb.updated !== ea.updated) takeB = eb.updated > ea.updated;
            else if (eb.rounds.length !== ea.rounds.length) takeB = eb.rounds.length > ea.rounds.length;
            else takeB = JSON.stringify(eb) > JSON.stringify(ea);
            if (takeB) {
                chosen = eb;
                source = b.models;
            }
        }
        sessions[sid] = {
            updated: chosen.updated,
            rounds: chosen.rounds.map((r) => [r[0], r[1], r[2], r[3], intern(source[r[4]] || "|unknown|")]),
        };
    }
    return normalizeSpeedStore({ v: SPEED_STORE_VERSION, models, sessions });
}

/** Reads one session's assistant messages (newest first) until `head` or the oldest message. */
async function loadSessionSpeedRounds(request, sessionId, opts) {
    const o = opts || {};
    const head = typeof o.head === "string" && o.head ? o.head : null;
    const limit = Math.max(1, Math.min(200, Math.round(num(o.limit)) || SPEED_SCAN_PAGE_SIZE));
    const maxPages = Math.max(1, Math.min(200, Math.round(num(o.maxPages)) || SPEED_SCAN_MAX_PAGES));
    const encoded = encodeURIComponent(sessionId);
    let path = "/api/session/" + encoded + "/message?type=assistant&limit=" + limit + "&order=desc";
    let previousCursor = null;
    let rows = 0;
    let pages = 0;
    let sawHead = false;
    let hitEnd = false;
    let headId = null;
    const rounds = [];
    for (let page = 0; page < maxPages; page++) {
        const res = await request("GET", path);
        if (!res || !res.ok || !res.json || !Array.isArray(res.json.data)) {
            return { ok: false, status: res ? res.status : 0, rounds: [], rows, pages, head: headId, sawHead, hitEnd };
        }
        pages += 1;
        rows += res.json.data.length;
        let stop = false;
        for (const message of res.json.data) {
            if (!message || message.type !== "assistant") continue;
            if (head && typeof message.id === "string" && message.id === head) {
                sawHead = true;
                stop = true;
                break;
            }
            const round = speedRoundFromMessage(message);
            if (!round) continue;
            if (!headId) headId = round.id;
            rounds.push(round);
        }
        if (stop) break;
        const next = res.json.cursor && typeof res.json.cursor.next === "string" ? res.json.cursor.next : null;
        if (!next || next === previousCursor || res.json.data.length === 0) {
            hitEnd = true;
            break;
        }
        previousCursor = next;
        path = "/api/session/" + encoded + "/message?type=assistant&limit=" + limit + "&cursor=" + encodeURIComponent(next);
    }
    return { ok: true, status: 200, rounds, rows, pages, head: headId, sawHead, hitEnd };
}

/**
 * Scans sessions whose `time.updated` changed since the last successful scan and returns an
 * updated speed store. Failed sessions keep their previous entry and watermark.
 */
async function scanSpeedStore(request, sessions, opts) {
    const o = opts || {};
    const base = normalizeSpeedStore(o.store);
    const list = [];
    const seen = new Set();
    const addSession = (s) => {
        if (!s || typeof s.id !== "string" || !s.id || seen.has(s.id) || list.length >= SPEED_SCAN_MAX_SESSIONS) return;
        seen.add(s.id);
        list.push(s);
    };
    for (const s of Array.isArray(sessions) ? sessions : []) addSession(s);
    let cursor = typeof o.cursor === "string" && o.cursor ? o.cursor : null;
    let previousCursor = null;
    for (let page = 0; cursor && cursor !== previousCursor && page < SPEED_SCAN_EXTRA_PAGES && list.length < SPEED_SCAN_MAX_SESSIONS; page++) {
        const res = await request("GET", "/api/session?limit=50&cursor=" + encodeURIComponent(cursor));
        if (!res || !res.ok || !res.json || !Array.isArray(res.json.data)) break;
        for (const s of res.json.data) addSession(s);
        previousCursor = cursor;
        cursor = res.json.cursor && typeof res.json.cursor.next === "string" ? res.json.cursor.next : null;
        if (res.json.data.length === 0) break;
    }
    const forceAll = !!o.forceAll;
    const targets = [];
    for (const s of list) {
        const updated = Math.round(num(s.time && s.time.updated));
        const before = base.sessions[s.id] || null;
        if (!forceAll && before && updated > 0 && before.updated === updated) continue;
        targets.push({ id: s.id, updated, before });
    }
    const models = base.models.slice();
    const modelIndex = new Map(models.map((key, i) => [key, i]));
    const intern = (key) => {
        const k = typeof key === "string" && key ? key : "|unknown|";
        let i = modelIndex.get(k);
        if (i === undefined) {
            i = models.length;
            models.push(k);
            modelIndex.set(k, i);
        }
        return i;
    };
    const sessionsOut = {};
    for (const sid of Object.keys(base.sessions)) {
        sessionsOut[sid] = { updated: base.sessions[sid].updated, rounds: base.sessions[sid].rounds.map((r) => r.slice()) };
    }
    const failed = [];
    let added = 0;
    let next = 0;
    const worker = async () => {
        while (next < targets.length) {
            const target = targets[next++];
            const before = target.before;
            const oldHead = !forceAll && before && before.rounds.length ? before.rounds[before.rounds.length - 1][0] : null;
            let res;
            try {
                res = await loadSessionSpeedRounds(request, target.id, { head: oldHead, maxPages: SPEED_SCAN_MAX_PAGES });
            } catch (_) {
                res = { ok: false, rounds: [] };
            }
            if (!res || !res.ok) {
                failed.push(target.id);
                continue;
            }
            let rounds = null;
            if (oldHead && res.sawHead) {
                const old = before.rounds.map((r) => ({
                    id: r[0],
                    t: r[1],
                    out: r[2],
                    ms: r[3],
                    model: models[r[4]] || "|unknown|",
                }));
                rounds = res.rounds.concat(old);
            } else if (res.hitEnd) {
                // Reached the first message: rebuild (covers first scans, reverts and deletes).
                rounds = res.rounds;
            } else {
                // Page cap hit before reaching the previous head: keep the old entry intact.
                failed.push(target.id);
                continue;
            }
            const byId = new Map();
            for (const r of rounds) {
                if (!r || byId.has(r.id)) continue;
                byId.set(r.id, r);
            }
            const sorted = Array.from(byId.values()).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
            const kept = sorted.length > SPEED_STORE_MAX_ROUNDS ? sorted.slice(sorted.length - SPEED_STORE_MAX_ROUNDS) : sorted;
            sessionsOut[target.id] = {
                updated: target.updated > 0 ? target.updated : before ? before.updated : 0,
                rounds: kept.map((r) => [r.id, r.t, r.out, r.ms, intern(r.model)]),
            };
            added += res.rounds.length;
        }
    };
    const workers = [];
    for (let i = 0; i < Math.min(SPEED_SCAN_CONCURRENCY, targets.length); i++) workers.push(worker());
    await Promise.all(workers);
    const store = normalizeSpeedStore({ v: SPEED_STORE_VERSION, models, sessions: sessionsOut });
    return { ok: failed.length === 0, store, scannedCount: targets.length, added, failed };
}

/** Accumulates speed over rounds in `[from, to]`, optionally only one session. */
function speedUpperBound(to) {
    if (to === undefined || to === null) return Infinity;
    const n = Number(to);
    return Number.isNaN(n) ? 0 : n;
}

function speedStats(rounds, from, to, sid) {
    const lo = num(from);
    const hi = speedUpperBound(to);
    let out = 0;
    let ms = 0;
    let n = 0;
    for (const r of Array.isArray(rounds) ? rounds : []) {
        if (!r || (sid && r.sid !== sid)) continue;
        const t = num(r.t);
        if (t < lo || t > hi) continue;
        out += num(r.out);
        ms += num(r.ms);
        n += 1;
    }
    return finalizeSpeed(out, ms, n);
}

/** Speed of one session across all stored rounds. */
function sessionSpeed(rounds, sid) {
    if (!sid) return finalizeSpeed(0, 0, 0);
    return speedStats(rounds, 0, Infinity, sid);
}

/** Overall, per-model and per-day speed for rounds in `[from, to]`. */
function speedOverview(rounds, from, to) {
    const lo = num(from);
    const hi = speedUpperBound(to);
    const total = { out: 0, ms: 0, n: 0 };
    const byModel = {};
    const byDay = {};
    for (const r of Array.isArray(rounds) ? rounds : []) {
        if (!r) continue;
        const t = num(r.t);
        if (t < lo || t > hi) continue;
        const out = num(r.out);
        const ms = num(r.ms);
        total.out += out;
        total.ms += ms;
        total.n += 1;
        const mk = r.model || "|unknown|";
        let mb = byModel[mk];
        if (!mb) mb = byModel[mk] = { out: 0, ms: 0, n: 0 };
        mb.out += out;
        mb.ms += ms;
        mb.n += 1;
        const dk = F.zoneDateKey(t);
        let db = byDay[dk];
        if (!db) db = byDay[dk] = { out: 0, ms: 0, n: 0 };
        db.out += out;
        db.ms += ms;
        db.n += 1;
    }
    const models = {};
    for (const key of Object.keys(byModel)) models[key] = finalizeSpeed(byModel[key].out, byModel[key].ms, byModel[key].n);
    const days = {};
    for (const key of Object.keys(byDay)) days[key] = finalizeSpeed(byDay[key].out, byDay[key].ms, byDay[key].n);
    return { summary: finalizeSpeed(total.out, total.ms, total.n), byModel: models, byDay: days };
}

/** Looks up a stats model entry's speed, tolerating a missing providerID in either key. */
function speedForModel(byModel, model) {
    if (!byModel || typeof byModel !== "object") return null;
    const m = model && typeof model === "object" ? model : {};
    const id = typeof m.id === "string" && m.id ? m.id : "unknown";
    const variant = typeof m.variant === "string" ? m.variant : "";
    const provider = typeof m.providerID === "string" ? m.providerID : "";
    if (byModel[speedModelKey(m)]) return byModel[speedModelKey(m)];
    let out = 0;
    let ms = 0;
    let n = 0;
    let hit = false;
    const suffix = "|" + id + "|" + variant;
    for (const key of Object.keys(byModel)) {
        if (key.slice(key.indexOf("|")) !== suffix) continue;
        if (provider && key !== provider + suffix) continue;
        hit = true;
        out += num(byModel[key].out);
        ms += num(byModel[key].ms);
        n += num(byModel[key].n);
    }
    return hit ? finalizeSpeed(out, ms, n) : null;
}

module.exports = {
    EMPTY_TOKENS,
    FREE_LIMIT_ERROR,
    FREE_EPISODE_GAP_MS,
    num,
    normalizeTokens,
    totalTokens,
    cacheHitRate,
    emptyToolSummary,
    summarizeMessages,
    toolsFromSummary,
    topToolEntries,
    normalizeStats,
    localTimeZone,
    startOfDay,
    startOfMonth,
    dateKeyLocal,
    buildDaySeries,
    normalizeLimits,
    loadStats,
    loadDayStats,
    loadSession,
    loadAggregates,
    rankSessions,
    freeLimitEventFromMessage,
    normalizeUsageLite,
    compactUsageLite,
    normalizeFreeStore,
    buildFreeLimitEpisodes,
    mergeFreeStore,
    loadSessionLimitEvents,
    scanFreeLimitEvents,
    freeResetInfo,
    paidResetList,
    paidResetInfo,
    SPEED_MIN_MS,
    SPEED_MAX_MS,
    speedModelKey,
    speedRoundFromMessage,
    normalizeSpeedStore,
    flattenSpeedRounds,
    mergeSpeedStores,
    loadSessionSpeedRounds,
    scanSpeedStore,
    speedStats,
    sessionSpeed,
    speedOverview,
    speedForModel,
};
