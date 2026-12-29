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

/** Build one entry per Asia/Shanghai calendar day from startTs through endTs, filling gaps with 0. */
function buildDaySeries(activity, startTs, endTs) {
    const byDate = Object.create(null);
    for (const day of activity || []) {
        if (day && typeof day.date === "string") byDate[day.date] = Math.max(byDate[day.date] || 0, num(day.steps));
    }
    const series = [];
    const end = startOfDay(endTs);
    let t = startOfDay(startTs);
    for (let i = 0; i < 400; i++) {
        if (t > end) break;
        const p = F.zoneParts(t);
        const key = F.zoneDateKey(t);
        series.push({
            key,
            steps: byDate[key] || 0,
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
        models,
    };
}

/** Shrinks normalized stats to the fields kept in the persisted per-episode usage cache. */
function compactUsageLite(stats) {
    if (!stats || typeof stats !== "object") return null;
    const s = normalizeStats(stats);
    return normalizeUsageLite({
        tokens: s.tokens,
        cost: s.cost,
        steps: s.steps,
        prompts: s.prompts,
        sessions: s.sessions,
        tools: s.tools.totals.calls,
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
};
