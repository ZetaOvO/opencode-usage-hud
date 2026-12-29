// OpenCode Usage HUD: a V2 (Rune) GUI plugin that shows Token, cache, tool-call and cost
// usage for the active conversation, the current month, and all time.
//
// Entry point (window half). Registers:
//   - a floating always-on-top "hud" window (compact bar <-> expanded dashboard)
//   - a session side panel "usage"
//   - palette commands (and keybinds) to toggle the floating window / side panel
//   - a titlebar item with the active session's Token count
//
// All network reads go through the host `Server` service against the local server.
"use strict";

const plugin = require("@opencode/plugin");
const F = require("./format.js");
const D = require("./data.js");
const H = require("./hud.js");
const P = require("./panel.js");
const I = require("./i18n.js");
const S = require("./styles.js");

const PLUGIN_ID = "usage-hud";
const HUD_ID = "hud";
const PANEL_ID = "usage";
const TABS = ["session", "today", "month", "all"];
const HEAT_WEEKS = 16;
const HEAT_TTL_MS = 20000;
const HEAT_RETRY_MS = 30000;
const HEAT_CONCURRENCY = 6;
const METRICS = ["tokens", "quota"];

// Logical content sizes in points.
const COMPACT = { w: 464, h: 340 };
const EXPANDED = { w: 840, h: 800 };

// Event bursts (streaming) are coalesced; aggregates are refreshed at most this often
// unless the user forces a refresh.
const DEBOUNCE_SEC = 0.65;
const AGG_TTL_MS = 20000;
const SESSION_TTL_MS = 2500;
const MAX_MESSAGE_PAGES = 6;

module.exports = plugin.defineWindow((ctx) => {
    const Server = ctx.GetService("Server");
    const Sessions = ctx.GetService("Sessions");
    const Store = ctx.GetService("Store");
    const Windows = ctx.GetService("Windows");
    const Layout = ctx.GetService("Layout");
    let i18n = null;
    try {
        i18n = typeof ctx.GetService === "function" ? ctx.GetService("I18n") : null;
    } catch (_) {}
    // Host locale (zh/en and any other language falling back to English). Hosts without
    // the service keep the embedded Chinese catalog.
    I.attach(i18n);

    const changed = ctx.CreateSignal();

    const expandedStore = Store.Value("hud.expanded", false);
    const tabStore = Store.Value("hud.tab", "session");
    const metricStore = Store.Value("hud.metric", "tokens");
    const styleStore = Store.Value("hud.style", S.DEFAULT_STYLE);
    const freeStore = Store.Value("hud.freeLimit", null);
    const speedStore = Store.Value("hud.speed", null);
    const autoOpenedStore = Store.Memory("hud.autoOpened", false);

    function normalizeTab(value) {
        return typeof value === "string" && TABS.indexOf(value) >= 0 ? value : "session";
    }

    function normalizeMetric(value) {
        return typeof value === "string" && METRICS.indexOf(value) >= 0 ? value : "tokens";
    }

    const state = {
        routedId: null,
        sessionId: null,
        session: null,
        sessionTools: null,
        sessionError: null,
        sessionLoading: false,
        sessionNotFound: false,
        monthStats: null,
        todayStats: null,
        allStats: null,
        limits: null,
        limitsFetchedAt: 0,
        aggErrors: { month: null, all: null, sessions: null, today: null, limits: null },
        aggLoading: false,
        aggFetchedAt: 0,
        recentSessions: null,
        monthStart: D.startOfMonth(Date.now()),
        refreshing: false,
        lastUpdated: 0,
        online: true,
        expanded: !!expandedStore.Get(),
        tab: normalizeTab(tabStore.Get()),
        metric: normalizeMetric(metricStore.Get()),
        style: S.normalizeStyle(styleStore.Get()),
        // Trailing daily usage board (month tab): filled lazily by `ensureHeatmap`.
        heat: { byKey: {}, loading: false, fetchedAt: 0, error: null, weeks: HEAT_WEEKS, startTs: 0, todayKey: "" },
        // Day opened from the heatmap: `{ key, stats, loading, error, fetchedAt }` or null.
        dayKey: null,
        dayDetail: null,
        // Free daily-limit events and episodes, merged with the persisted `hud.freeLimit` store.
        freeLimit: {
            events: [],
            scanned: {},
            usage: {},
            episodes: [],
            loading: false,
            fetchedAt: 0,
            error: null,
            usageError: null,
        },
        // Output-speed rounds (tok/s), merged with the persisted `hud.speed` store.
        speed: {
            store: D.normalizeSpeedStore(null),
            rounds: [],
            loading: false,
            fetchedAt: 0,
            error: null,
            scannedCount: 0,
        },
    };

    function messageOf(error) {
        if (!error) return I.t("error.unknown");
        if (typeof error === "string") return error;
        if (typeof error.message === "string" && error.message) return error.message;
        try {
            return String(error);
        } catch (_) {
            return I.t("error.unknown");
        }
    }

    function markOnline(up) {
        const next = !!up;
        if (state.online !== next) state.online = next;
    }

    // ---- Server access -----------------------------------------------------------------

    function normalizeResponse(res) {
        if (!res || typeof res !== "object") {
            return { ok: false, status: 0, json: undefined, text: "", error: I.t("error.localServerSilent") };
        }
        let json = res.json;
        if (json === undefined && typeof res.text === "string" && res.text) {
            try {
                json = JSON.parse(res.text);
            } catch (_) {
                json = undefined;
            }
        }
        return {
            ok: !!res.ok,
            status: typeof res.status === "number" ? res.status : 0,
            json,
            text: typeof res.text === "string" ? res.text : "",
            error: typeof res.error === "string" && res.error ? res.error : undefined,
        };
    }

    async function request(method, path, body) {
        try {
            const res = await Server.RequestAsync(method, path, body, { server: "local" });
            return normalizeResponse(res);
        } catch (error) {
            return { ok: false, status: 0, json: undefined, text: "", error: messageOf(error) };
        }
    }

    // ---- Session cache -----------------------------------------------------------------

    /** id -> { id, loading, fetchedAt, error, notFound, session, tools, promise } */
    const sessionCache = new Map();

    function syncRouted() {
        const entry = state.routedId ? sessionCache.get(state.routedId) || null : null;
        state.sessionId = state.routedId;
        state.session = entry ? entry.session : null;
        state.sessionTools = entry ? entry.tools : null;
        state.sessionError = entry && !entry.session && entry.error ? entry.error : null;
        state.sessionLoading = !!(entry && entry.loading && !entry.session) || !!(state.routedId && !entry);
        state.sessionNotFound = !!(entry && entry.notFound);
    }

    /** Creates the cache entry when missing and starts a load when stale/forced. Returns the entry. */
    function ensureSession(id, force) {
        if (!id) return null;
        let entry = sessionCache.get(id);
        if (!entry) {
            entry = {
                id,
                loading: false,
                fetchedAt: 0,
                error: null,
                notFound: false,
                session: null,
                tools: null,
                promise: null,
            };
            sessionCache.set(id, entry);
        }
        if (entry.loading) return entry;
        if (!force && entry.fetchedAt && Date.now() - entry.fetchedAt < SESSION_TTL_MS) return entry;
        entry.loading = true;
        if (id === state.routedId) {
            state.sessionLoading = !entry.session;
        }
        entry.promise = (async () => {
            let res;
            try {
                res = await D.loadSession(request, id, { maxPages: MAX_MESSAGE_PAGES });
            } catch (error) {
                res = { ok: false, status: 0, notFound: false, error: messageOf(error) };
            }
            entry.loading = false;
            entry.promise = null;
            entry.fetchedAt = Date.now();
            if (res && res.ok) {
                entry.session = res.session || null;
                entry.tools = res.tools || null;
                entry.error = null;
                entry.notFound = false;
                markOnline(true);
            } else {
                const failure = res || {};
                entry.error = failure.error || I.t("error.sessionLoadFailed");
                entry.notFound = !!failure.notFound;
                if (!failure.status) markOnline(false);
                if (entry.notFound) {
                    entry.session = null;
                    entry.tools = null;
                }
            }
            if (id === state.routedId) syncRouted();
            changed.Fire();
            refreshTitlebar();
        })();
        return entry;
    }

    function awaitSession(id, force) {
        const entry = ensureSession(id, force);
        return entry && entry.promise ? entry.promise : Promise.resolve();
    }

    /** Read-only entry getter for the side panel render (also refreshes stale entries). */
    function getSessionEntry(id) {
        if (!id) return null;
        const entry = ensureSession(id, false);
        return entry || null;
    }

    // ---- Aggregates (month / all time / recent sessions) -------------------------------

    async function loadAggregates() {
        state.aggLoading = true;
        if (!state.aggErrors) state.aggErrors = { month: null, all: null, sessions: null };
        try {
            const agg = await D.loadAggregates(request, Date.now());
            state.monthStart = agg.monthStart;
            state.aggFetchedAt = agg.fetchedAt;
            if (agg.month) state.monthStats = agg.month;
            if (agg.today) state.todayStats = agg.today;
            if (agg.all) state.allStats = agg.all;
            if (agg.sessions) state.recentSessions = agg.sessions;
            state.aggErrors.month = agg.errors.month || null;
            state.aggErrors.today = agg.errors.today || null;
            state.aggErrors.all = agg.errors.all || null;
            state.aggErrors.sessions = agg.errors.sessions || null;
            state.aggErrors.limits = agg.errors.limits || null;
            if (!agg.errors.limits) {
                state.limits = agg.limits || null;
                state.limitsFetchedAt = agg.fetchedAt;
            }
            markOnline(!!(agg.month || agg.today || agg.all || agg.sessions));
            if (Array.isArray(agg.sessions)) {
                // Speed and free-limit scans run in the background; they redraw when their
                // stores change, without holding up the regular refresh.
                task.spawn(() => refreshSpeed(agg));
                task.spawn(() => refreshFreeLimit(agg));
            }
        } catch (error) {
            state.aggErrors = state.aggErrors || { month: null, all: null, sessions: null, today: null, limits: null };
            state.aggErrors.month = state.aggErrors.month || messageOf(error);
            state.aggErrors.all = state.aggErrors.all || messageOf(error);
            state.aggErrors.today = state.aggErrors.today || messageOf(error);
        } finally {
            state.aggLoading = false;
        }
    }

    // ---- Free daily limit tracking -----------------------------------------------------
    //
    // Idle messages with `error.type = "provider.free-limit"` are scanned per session (only
    // sessions whose `time.updated` changed since the last scan) and persisted in the
    // `hud.freeLimit` Store.Value. Episodes and their stats windows are derived from that
    // store; each episode's usage (tokens, prompts, sessions, tool calls, models, output
    // speed) is fetched once via the stats API and cached by its window key.

    let freeScanRun = null;
    let freeUsageRun = null;
    // Set after a reconnect so the next scan ignores the persisted watermarks.
    let freeRescanAll = false;

    function freeStoreSnapshot() {
        return { v: 1, events: state.freeLimit.events, scanned: state.freeLimit.scanned, usage: state.freeLimit.usage };
    }

    function applyFreeStore(store) {
        state.freeLimit.events = store.events;
        state.freeLimit.scanned = store.scanned;
        state.freeLimit.usage = store.usage;
        state.freeLimit.episodes = D.buildFreeLimitEpisodes(store.events, store.usage);
    }

    /** Merges local state into the persisted store, adopting anything another window wrote. */
    function persistFreeStore() {
        try {
            const local = D.normalizeFreeStore(freeStoreSnapshot());
            const remote = D.normalizeFreeStore(freeStore.Get());
            const merged = D.mergeFreeStore(remote, local);
            applyFreeStore(merged);
            if (JSON.stringify(merged) !== JSON.stringify(remote)) freeStore.Set(merged);
        } catch (error) {
            console.warn("[usage-hud] free limit store unavailable: " + messageOf(error));
        }
    }

    async function ensureFreeLimitUsage() {
        if (freeUsageRun) return freeUsageRun;
        const missing = state.freeLimit.episodes.filter((ep) => !ep.usage);
        if (missing.length === 0) return;
        const targets = missing.slice(-24);
        freeUsageRun = (async () => {
            let fetched = 0;
            let lastError = null;
            let next = 0;
            const worker = async () => {
                while (next < targets.length) {
                    const episode = targets[next++];
                    let res;
                    try {
                        res = await D.loadStats(request, episode.from, episode.to, false);
                    } catch (error) {
                        res = { ok: false, stats: null, error: messageOf(error) };
                    }
                    if (res && res.ok && res.stats) {
                        const sp = D.speedStats(state.speed.rounds, episode.from, episode.to);
                        const lite = D.compactUsageLite(res.stats, sp.n > 0 ? sp : null);
                        if (lite) {
                            state.freeLimit.usage[episode.usageKey] = lite;
                            fetched += 1;
                            markOnline(true);
                            continue;
                        }
                    }
                    lastError = (res && res.error) || I.t("error.unknown");
                }
            };
            const workers = [];
            for (let i = 0; i < Math.min(3, targets.length); i++) workers.push(worker());
            await Promise.all(workers);
            freeUsageRun = null;
            if (fetched > 0) {
                state.freeLimit.usageError = null;
                persistFreeStore();
                changed.Fire();
            }
            if (lastError && fetched < targets.length) {
                state.freeLimit.usageError = lastError;
                changed.Fire();
            }
        })();
        return freeUsageRun;
    }

    async function refreshFreeLimit(agg) {
        if (!agg || !Array.isArray(agg.sessions) || freeScanRun) return freeScanRun;
        state.freeLimit.loading = true;
        freeScanRun = (async () => {
            let dirty = false;
            try {
                const local = D.normalizeFreeStore(freeStoreSnapshot());
                const base = D.mergeFreeStore(local, freeStore.Get());
                if (JSON.stringify(base) !== JSON.stringify(local)) {
                    applyFreeStore(base);
                    dirty = true;
                }
                const force = freeRescanAll;
                freeRescanAll = false;
                const res = await D.scanFreeLimitEvents(request, agg.sessions, {
                    cursor: agg.sessionsCursor || null,
                    scanned: base.scanned,
                    force,
                });
                if (res) {
                    const candidate = D.mergeFreeStore(base, {
                        v: 1,
                        events: res.events || [],
                        scanned: res.scanned || base.scanned,
                        usage: {},
                    });
                    if (JSON.stringify(candidate) !== JSON.stringify(local)) {
                        applyFreeStore(candidate);
                        dirty = true;
                    }
                    state.freeLimit.error =
                        res.failed && res.failed.length ? I.t("limit.partialError", { count: res.failed.length }) : null;
                    state.freeLimit.fetchedAt = Date.now();
                }
            } catch (error) {
                state.freeLimit.error = messageOf(error);
            } finally {
                state.freeLimit.loading = false;
                freeScanRun = null;
            }
            if (dirty) persistFreeStore();
            changed.Fire();
            // A reconnect arrived while this scan was in flight: scan again right away.
            if (freeRescanAll) requestRefresh({ delay: 0.2, force: true });
            await ensureFreeLimitUsage();
        })();
        return freeScanRun;
    }

    try {
        applyFreeStore(D.normalizeFreeStore(freeStore.Get()));
    } catch (_) {}

    freeStore.Changed.Connect((value) => {
        try {
            const local = D.normalizeFreeStore(freeStoreSnapshot());
            const merged = D.mergeFreeStore(local, value);
            if (JSON.stringify(merged) === JSON.stringify(local)) return;
            applyFreeStore(merged);
            changed.Fire();
            if (syncEpisodeSpeeds()) persistFreeStore();
            if (state.freeLimit.episodes.some((ep) => !ep.usage)) {
                task.spawn(() => ensureFreeLimitUsage());
            }
        } catch (_) {}
    });

    // ---- Output speed (tok/s) ----------------------------------------------------------
    //
    // Assistant message timestamps give per-round generation time and output tokens; rounds
    // are scanned per session only when `time.updated` changes and kept in the `hud.speed`
    // Store.Value. Free-limit episode usage recomputes its exact-window speed from the same
    // rounds whenever the speed store changes.

    let speedScanRun = null;
    let speedRescanAll = false;

    function speedStoreSnapshot() {
        return state.speed.store;
    }

    function applySpeedStore(store) {
        state.speed.store = D.normalizeSpeedStore(store);
        state.speed.rounds = D.flattenSpeedRounds(state.speed.store);
    }

    /** Recomputes cached free-limit episode speeds from the current speed rounds. */
    function syncEpisodeSpeeds() {
        let dirty = false;
        for (const ep of state.freeLimit.episodes) {
            if (!ep.usage) continue;
            const sp = D.speedStats(state.speed.rounds, ep.from, ep.to);
            const next = sp.n > 0 ? sp : null;
            const prev = ep.usage.speed || null;
            if (JSON.stringify(next) === JSON.stringify(prev)) continue;
            ep.usage.speed = next;
            state.freeLimit.usage[ep.usageKey] = ep.usage;
            dirty = true;
        }
        return dirty;
    }

    function persistSpeedStore() {
        try {
            const local = D.normalizeSpeedStore(speedStoreSnapshot());
            const remote = D.normalizeSpeedStore(speedStore.Get());
            const merged = D.mergeSpeedStores(remote, local);
            const current = D.normalizeSpeedStore(state.speed.store);
            if (JSON.stringify(merged) !== JSON.stringify(current)) applySpeedStore(merged);
            if (JSON.stringify(merged) !== JSON.stringify(remote)) speedStore.Set(merged);
        } catch (error) {
            console.warn("[usage-hud] speed store unavailable: " + messageOf(error));
        }
    }

    async function refreshSpeed(agg) {
        if (!agg || !Array.isArray(agg.sessions) || speedScanRun) return speedScanRun;
        state.speed.loading = true;
        speedScanRun = (async () => {
            let dirty = false;
            try {
                const local = D.normalizeSpeedStore(speedStoreSnapshot());
                const base = D.mergeSpeedStores(local, speedStore.Get());
                if (JSON.stringify(base) !== JSON.stringify(local)) {
                    applySpeedStore(base);
                    dirty = true;
                }
                const forceAll = speedRescanAll;
                speedRescanAll = false;
                const res = await D.scanSpeedStore(request, agg.sessions, {
                    cursor: agg.sessionsCursor || null,
                    store: base,
                    forceAll,
                });
                if (res) {
                    const candidate = D.mergeSpeedStores(base, res.store || base);
                    if (JSON.stringify(candidate) !== JSON.stringify(D.normalizeSpeedStore(state.speed.store))) {
                        applySpeedStore(candidate);
                        dirty = true;
                    }
                    state.speed.error =
                        res.failed && res.failed.length ? I.t("speed.partialError", { count: res.failed.length }) : null;
                    state.speed.fetchedAt = Date.now();
                    state.speed.scannedCount = res.scannedCount || 0;
                }
            } catch (error) {
                state.speed.error = messageOf(error);
            } finally {
                state.speed.loading = false;
                speedScanRun = null;
            }
            if (dirty) persistSpeedStore();
            if (syncEpisodeSpeeds()) persistFreeStore();
            changed.Fire();
            // A reconnect arrived while this scan was in flight: scan again right away.
            if (speedRescanAll) requestRefresh({ delay: 0.2, force: true });
        })();
        return speedScanRun;
    }

    try {
        applySpeedStore(D.normalizeSpeedStore(speedStore.Get()));
        if (syncEpisodeSpeeds()) persistFreeStore();
    } catch (_) {}

    speedStore.Changed.Connect((value) => {
        try {
            const local = D.normalizeSpeedStore(speedStoreSnapshot());
            const merged = D.mergeSpeedStores(local, value);
            if (JSON.stringify(merged) !== JSON.stringify(local)) {
                applySpeedStore(merged);
                changed.Fire();
            }
            if (syncEpisodeSpeeds()) {
                persistFreeStore();
                changed.Fire();
            }
        } catch (_) {}
    });

    // ---- Daily heatmap + day detail (month tab) ---------------------------------------
    //
    // The stats API only reports step counts in `activity`, so per-day Token totals come
    // from one stats request per display-zone calendar day (`loadDayStats`). Past days are
    // cached for the plugin's lifetime; today is refreshed with the usual 20s TTL.
    // Requests run through a small worker pool and the view redraws once the batch ends.

    /** `YYYY-MM-DD` -> { key, stats, detailed, fetchedAt, error, loading } */
    const dayCache = new Map();
    let heatRun = null;
    let heatAgain = false;

    function heatStartTs(now) {
        return F.addZoneDays(F.startOfZoneDay(now), -(HEAT_WEEKS * 7 - 1));
    }

    function dayNeedsFetch(key, todayKey, now, force) {
        const entry = dayCache.get(key);
        if (!entry) return true;
        if (key === todayKey) return !!force || !entry.fetchedAt || now - entry.fetchedAt >= HEAT_TTL_MS;
        if (!entry.fetchedAt) return true;
        return !!entry.error && now - entry.fetchedAt >= HEAT_RETRY_MS;
    }

    function publishHeat(key, entry) {
        if (!entry || !entry.stats) return;
        state.heat.byKey[key] = {
            total: D.totalTokens(entry.stats.tokens),
            sessions: entry.stats.sessions,
        };
    }

    /** Loads (or retries) the trailing `HEAT_WEEKS * 7` days of daily usage for the board. */
    function ensureHeatmap(force) {
        const now = Date.now();
        const todayKey = F.zoneDateKey(now);
        const startTs = heatStartTs(now);
        state.heat.weeks = HEAT_WEEKS;
        state.heat.startTs = startTs;
        state.heat.todayKey = todayKey;
        const keys = [];
        const stale = [];
        for (let i = 0; i < HEAT_WEEKS * 7; i++) {
            const key = F.zoneDateKey(startTs + i * 86400000);
            keys.push(key);
            const entry = dayCache.get(key);
            if (entry && entry.stats) publishHeat(key, entry);
            if (dayNeedsFetch(key, todayKey, now, !!force)) stale.push(key);
        }
        if (heatRun) {
            if (force) heatAgain = true;
            return heatRun;
        }
        if (stale.length === 0) {
            state.heat.loading = false;
            state.heat.error = null;
            state.heat.fetchedAt = Date.now();
            return Promise.resolve();
        }
        state.heat.loading = true;
        state.heat.error = null;
        changed.Fire();

        heatRun = (async () => {
            let cursor = 0;
            let failed = 0;
            let lastError = null;
            const worker = async () => {
                while (cursor < stale.length) {
                    const key = stale[cursor++];
                    let res;
                    try {
                        res = await D.loadDayStats(request, key, Date.now(), false);
                    } catch (error) {
                        res = { ok: false, status: 0, stats: null, error: messageOf(error) };
                    }
                    const at = Date.now();
                    if (res && res.ok && res.stats) {
                        const prev = dayCache.get(key);
                        if (prev && prev.detailed && prev.stats) {
                            // Keep the richer tools-detail payload already loaded for this day.
                            publishHeat(key, prev);
                        } else {
                            const entry = { key, stats: res.stats, detailed: false, fetchedAt: at, error: null, loading: false };
                            dayCache.set(key, entry);
                            publishHeat(key, entry);
                        }
                        if (state.dayDetail && state.dayDetail.key === key && !state.dayDetail.loading && !state.dayDetail.stats) {
                            state.dayDetail = { key, stats: res.stats, loading: false, error: null, fetchedAt: at };
                        }
                        markOnline(true);
                    } else {
                        failed++;
                        lastError = (res && res.error) || I.t("error.heatDayFailed");
                        const prev = dayCache.get(key) || { key, stats: null, detailed: false };
                        dayCache.set(key, Object.assign({}, prev, { fetchedAt: at, error: lastError, loading: false }));
                    }
                }
            };
            const workers = [];
            for (let i = 0; i < Math.min(HEAT_CONCURRENCY, stale.length); i++) workers.push(worker());
            await Promise.all(workers);
            state.heat.loading = false;
            state.heat.error = failed > 0 ? lastError || I.t("heat.error.daysFailed", { count: failed }) : null;
            state.heat.fetchedAt = Date.now();
            heatRun = null;
            changed.Fire();
            if (heatAgain) {
                heatAgain = false;
                ensureHeatmap(true);
            }
        })();
        return heatRun;
    }

    /** Loads full stats (with tool detail) for one calendar day and publishes `state.dayDetail`. */
    async function ensureDayDetail(key) {
        if (typeof key !== "string" || !F.zoneDayBounds(key)) return;
        const now = Date.now();
        const todayKey = F.zoneDateKey(now);
        const existing = dayCache.get(key);
        const fresh =
            existing &&
            existing.stats &&
            existing.detailed &&
            !existing.error &&
            (key !== todayKey || now - existing.fetchedAt < HEAT_TTL_MS);
        const current = state.dayDetail;
        if (fresh) {
            if (!current || current.key !== key || current.loading || current.stats !== existing.stats) {
                state.dayDetail = { key, stats: existing.stats, loading: false, error: null, fetchedAt: existing.fetchedAt };
                changed.Fire();
            }
            return;
        }
        if (current && current.key === key && current.loading) return;
        const fallback = existing && existing.stats ? existing.stats : null;
        state.dayDetail = { key, stats: fallback, loading: true, error: null, fetchedAt: 0 };
        changed.Fire();
        let res;
        try {
            res = await D.loadDayStats(request, key, Date.now(), true);
        } catch (error) {
            res = { ok: false, status: 0, stats: null, error: messageOf(error) };
        }
        if (!state.dayDetail || state.dayDetail.key !== key) return;
        if (res && res.ok && res.stats) {
            const at = Date.now();
            const entry = { key, stats: res.stats, detailed: true, fetchedAt: at, error: null, loading: false };
            dayCache.set(key, entry);
            publishHeat(key, entry);
            state.dayDetail = { key, stats: res.stats, loading: false, error: null, fetchedAt: at };
            markOnline(true);
        } else {
            state.dayDetail = { key, stats: fallback, loading: false, error: (res && res.error) || I.t("error.dayDetailLoadFailed"), fetchedAt: 0 };
        }
        changed.Fire();
    }

    // ---- Refresh scheduler -------------------------------------------------------------

    let refreshTimer = null;
    let running = null;
    let pendingForce = false;
    let pendingLoud = false;
    let pendingAgain = false;

    function requestRefresh(opts) {
        const o = opts || {};
        if (o.force) pendingForce = true;
        if (o.loud) pendingLoud = true;
        const delay = typeof o.delay === "number" ? Math.max(0.02, o.delay) : DEBOUNCE_SEC;
        if (refreshTimer) {
            try {
                task.cancel(refreshTimer);
            } catch (_) {}
            refreshTimer = null;
        }
        refreshTimer = task.delay(delay, () => {
            refreshTimer = null;
            task.spawn(() => runRefresh());
        });
    }

    function runRefresh() {
        if (running) {
            pendingAgain = true;
            return running;
        }
        const force = pendingForce;
        const loud = pendingLoud;
        pendingForce = false;
        pendingLoud = false;
        pendingAgain = false;
        state.refreshing = true;
        if (loud) changed.Fire();

        running = (async () => {
            try {
                let routed = null;
                try {
                    routed = Sessions.Routed();
                } catch (_) {}
                const id = routed && routed.id ? routed.id : null;
                if (id !== state.routedId) {
                    state.routedId = id;
                    syncRouted();
                }
                const now = Date.now();
                state.monthStart = D.startOfMonth(now);

                const jobs = [];
                if (id) jobs.push(awaitSession(id, true));
                const needAgg = force || !state.aggFetchedAt || now - state.aggFetchedAt >= AGG_TTL_MS;
                if (needAgg) jobs.push(loadAggregates());
                const monthVisible = state.expanded && state.tab === "month";
                if (monthVisible && state.dayKey) jobs.push(ensureDayDetail(state.dayKey));
                else if (monthVisible) jobs.push(ensureHeatmap(false));
                await Promise.all(jobs);
                state.lastUpdated = Date.now();
            } catch (error) {
                console.warn("[usage-hud] refresh failed: " + messageOf(error));
            } finally {
                running = null;
                state.refreshing = false;
                changed.Fire();
                refreshTitlebar();
                if (pendingAgain) requestRefresh({ delay: 0.12 });
            }
        })();
        return running;
    }

    // ---- Actions exposed to the views --------------------------------------------------

    function pickDisplay() {
        try {
            if (typeof Windows.Displays === "function") {
                const list = Windows.Displays();
                if (Array.isArray(list) && list.length > 0) return list;
            }
        } catch (_) {}
        return null;
    }

    function pickParentBounds() {
        try {
            if (typeof Windows.ParentBounds === "function") {
                const bounds = Windows.ParentBounds();
                if (bounds && typeof bounds.width === "number" && typeof bounds.height === "number") return bounds;
            }
        } catch (_) {}
        return null;
    }

    function pickDisplayFor(bounds) {
        const displays = pickDisplay();
        if (!displays) return null;
        if (bounds) {
            const cx = bounds.x + bounds.width / 2;
            const cy = bounds.y + bounds.height / 2;
            return (
                displays.find((d) => cx >= d.x && cx <= d.x + d.width && cy >= d.y && cy <= d.y + d.height) ||
                displays.find((d) => d.primary) ||
                displays[0]
            );
        }
        return displays.find((d) => d.primary) || displays[0];
    }

    function finite(value) {
        return typeof value === "number" && isFinite(value);
    }

    /**
     * Window options for the floating HUD: logical-point size, clamped to the monitor's work area,
     * anchored near the top-right of the parent window when the host reports geometry (1.22+).
     * `ParentBounds()` and `Displays()` are reported in physical pixels, with a scale factor;
     * `Windows.Open` takes logical points, so positions are divided by the scale.
     */
    function hudOptions(expanded) {
        const size = expanded ? EXPANDED : COMPACT;
        const opts = { width: size.w, height: size.h };
        try {
            let bounds = pickParentBounds();
            if (bounds && !(finite(bounds.x) && finite(bounds.y) && finite(bounds.width) && finite(bounds.height))) {
                bounds = null;
            }
            const display = pickDisplayFor(bounds);
            const dScale = display && finite(display.scale) && display.scale > 0 ? display.scale : 1;
            let work = null;
            if (display && finite(display.workX) && finite(display.workY) && finite(display.workWidth) && finite(display.workHeight)) {
                work = {
                    x: display.workX / dScale,
                    y: display.workY / dScale,
                    width: display.workWidth / dScale,
                    height: display.workHeight / dScale,
                };
            }
            const w = work ? Math.min(size.w, Math.max(320, work.width - 16)) : size.w;
            const h = work ? Math.min(size.h, Math.max(220, work.height - 16)) : size.h;
            opts.width = Math.round(w);
            opts.height = Math.round(h);
            const bScale = bounds && finite(bounds.scale) && bounds.scale > 0 ? bounds.scale : dScale;
            const anchor = bounds
                ? { x: bounds.x / bScale, y: bounds.y / bScale, width: bounds.width / bScale, height: bounds.height / bScale }
                : null;
            let x;
            let y;
            if (anchor) {
                x = anchor.x + anchor.width - w - 16;
                y = anchor.y + (expanded ? 48 : 64);
            } else if (work) {
                x = work.x + work.width - w - 16;
                y = work.y + 16;
            }
            if (work) {
                if (finite(x)) x = Math.max(work.x + 8, Math.min(x, work.x + work.width - w - 8));
                if (finite(y)) y = Math.max(work.y + 8, Math.min(y, work.y + work.height - h - 8));
            }
            if (finite(x)) opts.x = Math.round(x);
            if (finite(y)) opts.y = Math.round(y);
        } catch (_) {}
        return opts;
    }

    function openHud() {
        try {
            Windows.Open(
                HUD_ID,
                Object.assign({ title: "OpenCode Usage", alwaysOnTop: true }, hudOptions(state.expanded))
            );
        } catch (error) {
            console.warn("[usage-hud] unable to open the floating window: " + messageOf(error));
        }
        if (!state.lastUpdated) requestRefresh({ delay: 0.05, force: true });
    }

    function toggleHud() {
        let open = false;
        try {
            open = !!Windows.IsOpen(HUD_ID);
        } catch (_) {}
        if (open) {
            try {
                Windows.Close(HUD_ID);
            } catch (_) {}
        } else {
            openHud();
        }
    }

    function setExpanded(next) {
        const value = !!next;
        if (expandedStore.Get() !== value) expandedStore.Set(value);
        state.expanded = value;
        try {
            Windows.Open(
                HUD_ID,
                Object.assign({ title: "OpenCode Usage", alwaysOnTop: true }, hudOptions(value))
            );
        } catch (error) {
            console.warn("[usage-hud] unable to resize the floating window: " + messageOf(error));
        }
        changed.Fire();
        if (value && state.tab === "month") {
            if (state.dayKey) ensureDayDetail(state.dayKey);
            else ensureHeatmap(false);
        }
    }

    function toggleExpanded() {
        setExpanded(!state.expanded);
    }

    function setTab(id) {
        const next = normalizeTab(id);
        if (tabStore.Get() !== next) tabStore.Set(next);
        state.tab = next;
        if (next !== "month") state.dayKey = null;
        changed.Fire();
        if (state.expanded && next === "month") ensureHeatmap(false);
    }

    function setMetric(id) {
        const next = normalizeMetric(id);
        if (metricStore.Get() !== next) metricStore.Set(next);
        state.metric = next;
        changed.Fire();
    }

    /** Picks a colour style (see styles.js); the header buttons cycle, the palette commands pick. */
    function setStyle(id) {
        const next = S.normalizeStyle(id);
        if (styleStore.Get() !== next) styleStore.Set(next);
        state.style = next;
        changed.Fire();
    }

    function nextStyle() {
        setStyle(S.nextStyle(state.style));
    }

    /** Opens the day detail sub-view from the monthly heatmap. */
    function openDay(key) {
        if (typeof key !== "string" || !F.zoneDayBounds(key)) return;
        state.dayKey = key;
        state.dayDetail = null;
        changed.Fire();
        ensureDayDetail(key);
    }

    /** Leaves the day detail sub-view back to the monthly board. */
    function closeDay() {
        state.dayKey = null;
        state.dayDetail = null;
        changed.Fire();
        if (state.tab === "month") ensureHeatmap(false);
    }

    function refreshNow() {
        requestRefresh({ delay: 0.02, force: true, loud: true });
    }

    function refreshSession(id) {
        if (!id) return;
        ensureSession(id, true);
        state.aggFetchedAt = 0; // let the next cycle pick up fresh aggregates too
        requestRefresh({ delay: 0.02, force: true, loud: true });
    }

    function togglePanel() {
        try {
            Layout.TogglePanel(PANEL_ID);
        } catch (error) {
            console.warn("[usage-hud] unable to toggle the side panel: " + messageOf(error));
        }
    }

    const env = {
        state,
        actions: {
            refresh: refreshNow,
            refreshSession,
            toggleExpanded,
            setExpanded,
            setTab,
            setMetric,
            setStyle,
            nextStyle,
            openDay,
            closeDay,
            openHud,
            toggleHud,
            togglePanel,
        },
        getSessionEntry,
    };

    /** Re-asks the host to call the titlebar item's `show` (it also refreshes on fired signals). */
    let titlebarContribution = null;
    function refreshTitlebar() {
        if (!titlebarContribution) return;
        try {
            titlebarContribution.Refresh();
        } catch (_) {}
    }

    // ---- Store subscriptions -----------------------------------------------------------

    expandedStore.Changed.Connect((value) => {
        const next = !!value;
        if (state.expanded !== next) {
            state.expanded = next;
            changed.Fire();
        }
    });
    tabStore.Changed.Connect((value) => {
        const next = normalizeTab(value);
        if (state.tab !== next) {
            state.tab = next;
            if (next !== "month") state.dayKey = null;
            changed.Fire();
        }
    });
    metricStore.Changed.Connect((value) => {
        const next = normalizeMetric(value);
        if (state.metric !== next) {
            state.metric = next;
            changed.Fire();
        }
    });
    styleStore.Changed.Connect((value) => {
        const next = S.normalizeStyle(value);
        if (state.style !== next) {
            state.style = next;
            changed.Fire();
        }
    });

    // ---- Data subscriptions ------------------------------------------------------------

    try {
        Sessions.RoutedChanged.Connect((session) => {
            const id = session && typeof session === "object" && session.id ? session.id : null;
            const changedId = id !== state.routedId;
            state.routedId = id;
            syncRouted();
            if (id) ensureSession(id, false);
            changed.Fire();
            requestRefresh({ delay: changedId ? 0.08 : 0.35, force: changedId });
        });
    } catch (error) {
        console.warn("[usage-hud] RoutedChanged unavailable: " + messageOf(error));
    }

    try {
        Sessions.Changed.Connect((session) => {
            if (!session || typeof session !== "object" || !session.id) return;
            const entry = sessionCache.get(session.id);
            if (entry && session.id !== state.routedId) entry.fetchedAt = 0;
            if (!session.parentId || session.id === state.routedId) requestRefresh({ delay: DEBOUNCE_SEC });
        });
    } catch (error) {
        console.warn("[usage-hud] Sessions.Changed unavailable: " + messageOf(error));
    }

    try {
        const onServerEvent = () => requestRefresh({ delay: DEBOUNCE_SEC });
        for (const prefix of ["message.", "session."]) {
            const stream = Server.OnEvent(prefix, { server: "local" });
            if (stream && typeof stream.Connect === "function") stream.Connect(onServerEvent);
        }
    } catch (error) {
        console.warn("[usage-hud] server events unavailable: " + messageOf(error));
    }

    try {
        Server.Connected.Connect((up) => {
            const next = !!up;
            if (state.online !== next) {
                state.online = next;
                changed.Fire();
            }
            if (up) {
                for (const entry of sessionCache.values()) entry.fetchedAt = 0;
                // Daily heatmap numbers are cached per day; re-read them after a reconnect.
                dayCache.clear();
                state.heat.byKey = {};
                state.heat.fetchedAt = 0;
                state.dayDetail = null;
                // Re-scan every session for free-limit events and speed rounds after a reconnect.
                state.freeLimit.fetchedAt = 0;
                freeRescanAll = true;
                state.speed.fetchedAt = 0;
                speedRescanAll = true;
                requestRefresh({ delay: 0.25, force: true });
            }
        });
    } catch (error) {
        console.warn("[usage-hud] Connected unavailable: " + messageOf(error));
    }

    try {
        ctx.Disposing.Connect(() => {
            if (refreshTimer) {
                try {
                    task.cancel(refreshTimer);
                } catch (_) {}
                refreshTimer = null;
            }
        });
    } catch (_) {}

    // ---- Contributions -----------------------------------------------------------------

    ctx.AddWindow({
        id: HUD_ID,
        title: "OpenCode Usage",
        width: COMPACT.w,
        height: COMPACT.h,
        minWidth: 400,
        minHeight: 250,
        resizable: true,
        alwaysOnTop: true,
        frameless: false,
        render: (view, props) => {
            const version = [
                PLUGIN_ID,
                changed.Version(),
                expandedStore.Version(),
                tabStore.Version(),
                metricStore.Version(),
                styleStore.Version(),
                freeStore.Version(),
                speedStore.Version(),
                props.width,
                props.height,
                view.dark ? "d" : "l",
                I.locale(),
            ].join("|");
            return view.Memo("usage-hud-root", version, () => H.buildHud(view, env, props));
        },
    });

    ctx.AddPanel({
        id: PANEL_ID,
        title: I.t("panel.title"),
        description: I.t("panel.description"),
        icon: "window-analytics",
        order: 60,
        width: 460,
        mobile: { title: I.t("panel.mobile.title"), order: 60, kind: "menu", icon: "window-analytics" },
        render: (view, props) => {
            const version = [
                PLUGIN_ID + "-panel",
                changed.Version(),
                styleStore.Version(),
                freeStore.Version(),
                speedStore.Version(),
                props.sessionId || "",
                props.width || 0,
                props.height || 0,
                view.dark ? "d" : "l",
                I.locale(),
            ].join("|");
            return view.Memo("usage-panel-root", version, () => P.renderPanel(view, env, props));
        },
        onFocus: (props) => {
            if (props && props.sessionId) ensureSession(props.sessionId, false);
        },
    });

    ctx.AddCommand({
        id: "toggle-hud",
        title: I.t("command.toggleHud.title"),
        description: I.t("command.toggleHud.description"),
        keywords: I.t("command.toggleHud.keywords"),
        group: "Usage",
        order: 600,
        bind: "mod+shift+u",
        run: () => {
            toggleHud();
        },
    });

    ctx.AddCommand({
        id: "toggle-panel",
        title: I.t("command.togglePanel.title"),
        description: I.t("command.togglePanel.description"),
        keywords: I.t("command.togglePanel.keywords"),
        group: "Usage",
        order: 601,
        bind: "mod+shift+y",
        slash: { name: "usage-hud" },
        run: () => {
            togglePanel();
        },
    });

    ctx.AddCommand({
        id: "toggle-expanded",
        title: I.t("command.toggleExpanded.title"),
        description: I.t("command.toggleExpanded.description"),
        keywords: I.t("command.toggleExpanded.keywords"),
        group: "Usage",
        order: 602,
        run: () => {
            toggleExpanded();
        },
    });

    S.STYLES.forEach((style, i) => {
        const name = I.t("style." + style.id);
        ctx.AddCommand({
            id: "style-" + style.id,
            title: I.t("command.style.title", { name }),
            description: I.t("command.style.description", { name }),
            keywords: I.t("command.style.keywords"),
            group: "Usage",
            order: 610 + i,
            run: () => {
                setStyle(style.id);
            },
        });
    });

    try {
        titlebarContribution = ctx.AddTitlebarItem({
            id: "usage",
            show: () => {
                const session = state.session;
                if (!session || !session.tokens) return null;
                const total = D.totalTokens(session.tokens);
                if (total <= 0) return null;
                return {
                    label: F.fmtTokens(total) + " tok",
                    title: I.t("titlebar.help", { total: F.fmtInt(total) }),
                    icon: "window-analytics",
                };
            },
            run: () => {
                togglePanel();
            },
        });
    } catch (error) {
        console.warn("[usage-hud] titlebar item unavailable: " + messageOf(error));
    }

    // ---- Interface language ------------------------------------------------------------

    try {
        if (i18n && i18n.Changed && typeof i18n.Changed.Connect === "function") {
            i18n.Changed.Connect((locale) => {
                const id = typeof locale === "string" ? locale : locale && typeof locale.id === "string" ? locale.id : "";
                if (id) I.setLocale(id);
                else I.attach(i18n);
                changed.Fire();
                refreshTitlebar();
            });
        }
    } catch (error) {
        console.warn("[usage-hud] locale change hook unavailable: " + messageOf(error));
    }

    // ---- Initial load ------------------------------------------------------------------

    (function initRouting() {
        let routed = null;
        try {
            routed = Sessions.Routed();
        } catch (_) {}
        state.routedId = routed && routed.id ? routed.id : null;
        syncRouted();
        if (state.routedId) ensureSession(state.routedId, false);
    })();

    requestRefresh({ delay: 0.08, force: true });

    // Open the floating window automatically on the first load of this app session.
    try {
        if (!autoOpenedStore.Get()) {
            autoOpenedStore.Set(true);
            task.delay(0.7, () => {
                let alreadyOpen = false;
                try {
                    alreadyOpen = !!Windows.IsOpen(HUD_ID);
                } catch (_) {}
                if (!alreadyOpen) openHud();
            });
        }
    } catch (error) {
        console.warn("[usage-hud] auto-open skipped: " + messageOf(error));
    }
});
