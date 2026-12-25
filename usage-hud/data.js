// Data loading and normalization for the OpenCode usage HUD.
// All network reads go through `request(method, path)` and target the local server.
"use strict";

const F = require("./format.js");
const I = require("./i18n.js");

const EMPTY_TOKENS = Object.freeze({ input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 });

// Calendar math follows the stats API timezone (Asia/Shanghai, UTC+08:00), not the VM clock.
const STATS_TIMEZONE = "Asia/Shanghai";
const DAY_MS = 86400000;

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

module.exports = {
    EMPTY_TOKENS,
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
};
