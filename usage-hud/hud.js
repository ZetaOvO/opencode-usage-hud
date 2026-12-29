// Floating HUD window: a compact always-on-top bar and a full expandable dashboard.
"use strict";

const ui = require("@opencode/ui");
const F = require("./format.js");
const D = require("./data.js");
const W = require("./widgets.js");
const I = require("./i18n.js");
const S = require("./styles.js");

function handler(view, fn) {
    return view.Handler(fn);
}

function daysAgo(now, days) {
    return F.addZoneDays(now, -numDays(days));
}

function numDays(days) {
    return typeof days === "number" && isFinite(days) ? days : 0;
}

function speedRoundsOf(state) {
    return state && state.speed && Array.isArray(state.speed.rounds) ? state.speed.rounds : [];
}

function sessionSpeedOf(state, sessionId) {
    return D.sessionSpeed(speedRoundsOf(state), sessionId);
}

/** Overall, per-model and per-day speed for the stats range of `stats`. */
function speedOverviewOf(state, stats, now) {
    const range = stats && stats.range ? stats.range : {};
    const from = typeof range.from === "number" && range.from >= 0 ? range.from : 0;
    const to = typeof range.to === "number" && range.to > 0 ? range.to : now;
    return D.speedOverview(speedRoundsOf(state), from, to);
}

function header(view, env, expanded) {
    const state = env.state;
    const online = state.online !== false;
    const palette = S.current();
    return ui.col({ w: "full", gap: 0 }, [
        ui.row({ w: "full", h: 46, px: 14, gap: 8, align: "center", fill: "bg-base" }, W.kids([
            ui.box({ w: 28, h: 28, radius: 8, fill: palette.accentSoft, center: true }, [
                ui.icon("window-analytics", { size: 16, color: palette.accent }),
            ]),
            ui.text("OpenCode Usage", { size: 13, weight: "semibold", color: "text-strong", noWrap: true }),
            ui.box({
                w: 6,
                h: 6,
                radius: 3,
                fill: online ? "status-success" : "status-danger",
                help: online ? I.t("header.online") : I.t("header.offline"),
            }),
            ui.spacer(),
            state.refreshing
                ? ui.text(I.t("header.refreshing"), { size: 10.5, color: "text-weaker", noWrap: true })
                : null,
            ui.iconButton({
                icon: "refresh",
                label: I.t("header.refresh"),
                variant: "ghost",
                size: "small",
                disabled: state.refreshing,
                onPress: handler(view, env.actions.refresh),
            }),
            ui.box({
                key: "hud-style",
                shrink: false,
                help: I.t("style.help", {
                    name: W.styleLabel(palette),
                    next: W.styleLabel(S.paletteFor(S.nextStyle(palette.id))),
                }),
                helpSide: "bottom",
            }, [
                ui.button({
                    key: "hud-style-cycle",
                    text: W.styleLabel(palette),
                    variant: "ghost",
                    size: "small",
                    onPress: handler(view, env.actions.nextStyle),
                }),
            ]),
            ui.button({
                text: expanded ? I.t("header.collapse") : I.t("header.expand"),
                icon: expanded ? "collapse" : "expand",
                variant: "ghost",
                size: "small",
                onPress: handler(view, env.actions.toggleExpanded),
            }),
        ])),
        ui.divider({ color: "border-weak" }),
    ]);
}

function monthStrip(view, env) {
    const state = env.state;
    const m = state.monthStats;
    const loading = state.aggLoading && !m;
    return ui.row(
        { w: "full", fill: "surface-1", border: "border-weak", radius: 9, px: 10, py: 7, gap: 7, align: "center", shrink: false },
        W.kids([
            ui.icon("window-analytics", { size: 12, color: "text-weaker" }),
            ui.text(I.t("monthStrip.label"), { size: 10.5, color: "text-weaker", noWrap: true }),
            m
                ? ui.text(F.fmtTokens(D.totalTokens(m.tokens)) + " tokens", {
                      size: 11.5,
                      weight: "semibold",
                      color: "text-strong",
                      tabular: true,
                      noWrap: true,
                      help: I.t("monthStrip.tokensHelp", { total: F.fmtInt(D.totalTokens(m.tokens)) }),
                  })
                : ui.text(loading ? I.t("monthStrip.loading") : I.t("monthStrip.empty"), {
                      size: 11,
                      color: "text-weaker",
                      noWrap: true,
                      grow: 1,
                      truncate: true,
                  }),
            m ? W.dot("border-strong", 3) : null,
            m
                ? ui.text(I.t("count.toolCalls", { count: D.num(m.tools.totals.calls) }), { size: 10.5, color: "text-weak", tabular: true, noWrap: true })
                : null,
            m ? ui.text("·", { size: 10.5, color: "text-weaker", noWrap: true }) : null,
            m ? ui.text(I.t("count.activeDays", { count: D.num(m.activeDays) }), { size: 10.5, color: "text-weak", tabular: true, noWrap: true }) : null,
            m ? ui.spacer() : null,
            m ? ui.text(I.t("monthStrip.open"), { size: 10, color: "text-weaker", noWrap: true }) : null,
        ])
    );
}

function emptyCard(view, env, opts) {
    const o = opts || {};
    return ui.col(
        Object.assign(
            { w: "full", fill: "surface-1", border: "border-weak", radius: 12, pad: 18, gap: 8, align: "center", justify: "center" },
            o.card || {}
        ),
        W.kids([
            o.error
                ? ui.icon("circle-exclamation", { size: 22, color: "status-danger" })
                : o.icon
                  ? ui.icon(o.icon, { size: 22, color: "text-weaker" })
                  : null,
            ui.text(o.title || "", {
                size: o.large ? 15 : 13,
                weight: "semibold",
                color: o.error ? "status-danger" : "text-strong",
                textAlign: "center",
                wrap: true,
            }),
            o.sub ? ui.text(o.sub, { size: 11.5, color: "text-weak", textAlign: "center", wrap: true, maxLines: 3 }) : null,
            o.detail ? ui.text(o.detail, { size: 10.5, color: "text-weaker", textAlign: "center", wrap: true, maxLines: 2 }) : null,
            o.retry
                ? ui.button({
                      text: I.t("button.retry"),
                      icon: "refresh",
                      variant: "outline",
                      size: "small",
                      disabled: env.state.refreshing,
                      onPress: handler(view, env.actions.refresh),
                  })
                : null,
        ])
    );
}

function sessionEmpty(view, env, opts) {
    const o = opts || {};
    const state = env.state;
    if (state.sessionError) {
        return emptyCard(view, env, {
            large: o.large,
            card: o.card,
            error: true,
            title: I.t("session.error.title"),
            detail: state.sessionError,
            sub: I.t("session.error.sub"),
            retry: true,
        });
    }
    if (state.sessionLoading || (state.routedId && !state.session)) {
        return emptyCard(view, env, {
            large: o.large,
            card: o.card,
            icon: "clock",
            title: I.t("session.loading.title"),
            sub: o.large ? I.t("session.loading.sub") : null,
        });
    }
    if (state.routedId) {
        return emptyCard(view, env, {
            large: o.large,
            card: o.card,
            icon: "bubble-5",
            title: I.t("session.empty.title"),
            sub: I.t("session.empty.sub"),
        });
    }
    return emptyCard(view, env, {
        large: o.large,
        card: o.card,
        icon: "bubble-5",
        title: I.t("session.none.title"),
        sub: I.t("session.none.sub"),
    });
}

// ---- Compact mode ------------------------------------------------------------------------

function buildCompact(view, env, props) {
    const state = env.state;
    S.use(state.style);
    const bodyChildren = [];
    let bodyStyle = { w: "full", grow: 1, px: 16, pt: 12, pb: 12, gap: 10, align: "stretch" };

    if (!state.session) {
        bodyChildren.push(sessionEmpty(view, env, { card: { grow: 1, pad: 14, gap: 6 } }));
        if (state.monthStats) bodyChildren.push(monthStrip(view, env));
        bodyChildren.push(
            W.limitStrip(view, { episodes: state.freeLimit.episodes, limits: state.limits, loading: state.freeLimit.loading })
        );
        return ui.col({ w: "full", h: "full", fill: "bg-base" }, [header(view, env, false), ui.col(bodyStyle, bodyChildren)]);
    }

    const s = state.session;
    const t = D.normalizeTokens(s.tokens);
    const total = D.totalTokens(t);
    const hit = D.cacheHitRate(t);
    const tools = state.sessionTools;
    const speed = sessionSpeedOf(state, s.id || state.sessionId);
    const title = s.title || I.t("data.untitledSession");

    bodyChildren.push(
        ui.row({ w: "full", gap: 6, align: "center", shrink: false }, [
            ui.text(I.t("compact.currentSession"), { size: 11, color: "text-weaker", noWrap: true }),
            ui.box({ w: 3, h: 3, radius: 1.5, fill: "border-strong" }),
            ui.text(title, {
                size: 12,
                color: "text-weak",
                grow: 1,
                shrink: true,
                minW: 0,
                truncate: true,
                noWrap: true,
                help: title,
            }),
        ]),
        ui.row({ w: "full", gap: 8, align: "center", justify: "between", shrink: false }, [
            ui.col({ gap: 1, grow: 1, shrink: true, minW: 0 }, [
                ui.row({ gap: 6, align: "end" }, [
                    ui.text(F.fmtTokens(total), {
                        size: 30,
                        weight: "semibold",
                        color: "text-strong",
                        lineHeight: 34,
                        tabular: true,
                        noWrap: true,
                        help: I.t("compact.totalHelp", { total: F.fmtInt(total) }),
                    }),
                    ui.text("tokens", { size: 11, color: "text-weaker", lineHeight: 16, noWrap: true }),
                ]),
                ui.text(I.t("compact.exact", { total: F.fmtInt(total), model: F.modelLabel(s.model) }), {
                    size: 10.5,
                    color: "text-weaker",
                    tabular: true,
                    noWrap: true,
                    truncate: true,
                }),
            ]),
            W.cachePill(view, hit, { key: "compact-cache-pill" }),
        ]),
        ui.col({ w: "full", gap: 0, shrink: false }, [W.compositionBar(view, t, 6)]),
        ui.col({ w: "full", gap: 0, shrink: false }, [W.compactMetrics(view, t)]),
        ui.row({ w: "full", gap: 8, align: "center", justify: "between", shrink: false }, [
            ui.row({ gap: 8, align: "center", grow: 1, shrink: true, minW: 0 }, W.kids([
                tools
                    ? ui.text(tools.calls > 0 ? I.t("compact.tools", { count: D.num(tools.calls) }) : I.t("compact.noTools"), {
                          size: 11,
                          color: tools.calls > 0 ? "text-weak" : "text-weaker",
                          tabular: true,
                          noWrap: true,
                      })
                    : ui.text(I.t("compact.toolsUnavailable"), { size: 11, color: "text-weaker", noWrap: true, truncate: true }),
                tools && tools.calls > 0
                    ? ui.text(I.t("speed.value", { speed: F.fmtSpeed(speed) }), {
                          size: 11,
                          color: speed.n > 0 ? "text-weak" : "text-weaker",
                          tabular: true,
                          noWrap: true,
                          help: I.t("speed.help"),
                      })
                    : null,
                tools && tools.failed > 0 ? ui.text(I.t("compact.failed", { n: F.fmtInt(tools.failed) }), { size: 11, color: "status-danger", tabular: true, noWrap: true }) : null,
                tools && tools.unfinished > 0
                    ? ui.text(I.t("compact.running", { n: F.fmtInt(tools.unfinished) }), { size: 11, color: "status-warning", tabular: true, noWrap: true })
                    : null,
            ])),
            ui.text(I.t("compact.cost", { cost: F.fmtCost(s.cost) }), { size: 11.5, weight: "medium", color: "text-weak", tabular: true, noWrap: true }),
        ]),
        monthStrip(view, env),
        W.limitStrip(view, { episodes: state.freeLimit.episodes, limits: state.limits, loading: state.freeLimit.loading })
    );

    return ui.col({ w: "full", h: "full", fill: "bg-base" }, [header(view, env, false), ui.col(bodyStyle, bodyChildren)]);
}

// ---- Expanded dashboard ------------------------------------------------------------------

function tabButton(view, env, id, label) {
    const active = env.state.tab === id;
    return ui.box(
        {
            key: "tab-" + id,
            px: 12,
            py: 7,
            radius: 8,
            fill: active ? "surface-selected" : "surface-1",
            border: active ? "border-strong" : "border-weak",
            hover: active ? undefined : "surface-hover",
            press: "surface-press",
            cursor: "pointer",
            label: label,
            help: I.t("tab.switchHelp", { label: label }),
            onPress: handler(view, () => env.actions.setTab(id)),
        },
        [ui.text(label, { size: 12, weight: active ? "semibold" : "medium", color: active ? "text-strong" : "text-weak", noWrap: true })]
    );
}

function sessionTab(view, env) {
    const state = env.state;
    if (!state.session) return [sessionEmpty(view, env, { large: true })];
    const s = state.session;
    const t = D.normalizeTokens(s.tokens);
    const total = D.totalTokens(t);
    const hit = D.cacheHitRate(t);
    const tools = state.sessionTools;
    const speed = sessionSpeedOf(state, s.id || state.sessionId);
    const title = s.title || I.t("data.untitledSession");

    const metaParts = [F.modelLabel(s.model)];
    if (s.agent) metaParts.push("Agent " + s.agent);
    if (s.time && s.time.created) metaParts.push(I.t("session.meta.created", { time: F.fmtDateTime(s.time.created) }));
    if (tools) metaParts.push(I.t("count.prompts", { count: D.num(tools.prompts) }) + " · " + I.t("speed.value", { speed: F.fmtSpeed(speed) }));

    const hero = W.sectionCard({ pad: 16, gap: 12 }, [
        ui.row({ w: "full", gap: 10, align: "start" }, [
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 5 }, [
                ui.text(title, { size: 18, weight: "semibold", color: "text-strong", truncate: true, noWrap: true, help: title }),
                ui.text(metaParts.join("  ·  "), { size: 11, color: "text-weak", tabular: true, noWrap: true, truncate: true }),
            ]),
            W.cachePill(view, hit, { key: "session-cache-pill" }),
        ]),
        ui.divider({ color: "border-weak" }),
        ui.row({ w: "full", gap: 12, align: "end" }, [
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                ui.row({ gap: 6, align: "end" }, [
                    ui.text(F.fmtTokens(total), {
                        size: 34,
                        weight: "semibold",
                        color: "text-strong",
                        lineHeight: 38,
                        tabular: true,
                        noWrap: true,
                        help: I.t("total.exactHelp", { total: F.fmtInt(total) }),
                    }),
                    ui.text("tokens", { size: 12, color: "text-weaker", lineHeight: 18, noWrap: true }),
                ]),
                ui.text(I.t("total.exactComposition", { total: F.fmtInt(total) }), {
                    size: 10.5,
                    color: "text-weaker",
                    tabular: true,
                    noWrap: true,
                    truncate: true,
                }),
            ]),
            ui.col({ align: "end", gap: 2, shrink: false }, [
                ui.text(I.t("session.cost"), { size: 10.5, color: "text-weaker", noWrap: true }),
                ui.text(F.fmtCost(s.cost), {
                    size: 20,
                    weight: "semibold",
                    color: s.cost > 0 ? "text-strong" : "text-weak",
                    tabular: true,
                    noWrap: true,
                }),
            ]),
        ]),
        W.compositionBar(view, t, 10),
        W.compositionLegend(view, t),
    ]);

    const toolData = tools
        ? { stats: D.toolsFromSummary(tools), entries: D.topToolEntries(tools.byName, 12) }
        : null;

    return [
        hero,
        W.tokenCards(view, t),
        W.toolUsageCard(view, toolData, {
            title: I.t("session.tools.title"),
            limit: 12,
            emptyText: I.t("session.tools.empty"),
        }),
    ];
}

function rangeTab(view, env, kind) {
    const state = env.state;
    const stats = kind === "month" ? state.monthStats : state.allStats;
    const err = state.aggErrors ? state.aggErrors[kind] : null;
    if (!stats) {
        const loading = state.aggLoading || !state.aggFetchedAt;
        const card = err
            ? emptyCard(view, env, {
                  large: true,
                  card: { minH: 240 },
                  error: true,
                  title: I.t(kind === "month" ? "range.error.month.title" : "range.error.all.title"),
                  detail: err,
                  sub: I.t("range.error.sub"),
                  retry: true,
              })
            : loading
              ? emptyCard(view, env, { large: true, card: { minH: 240 }, icon: "clock", title: I.t("range.loading.title"), sub: I.t("range.loading.sub") })
              : emptyCard(view, env, { large: true, card: { minH: 240 }, icon: "window-analytics", title: I.t("range.empty.title"), sub: I.t("range.empty.sub") });
        return [card];
    }

    const now = Date.now();
    const monthStart = state.monthStart || D.startOfMonth(now);
    const from = kind === "month" ? monthStart : daysAgo(now, 29);
    const overview = speedOverviewOf(state, stats, now);
    const series = D.buildDaySeries(stats.activity, from, now, overview.byDay);
    const speedOpts = { speed: overview.summary, speedError: state.speed ? state.speed.error : null };
    const labelMode = kind === "month" ? "day" : "date";

    const toolData = stats.tools && stats.tools.totals ? { stats: stats.tools.totals, entries: stats.tools.usage } : null;
    const sessionRows = D.rankSessions(state.recentSessions, kind === "month" ? monthStart : 0, 8);
    const sessionNote = state.recentSessions ? I.t("sessions.recentNote") : null;

    const out = [];
    if (kind === "month") {
        out.push(metricToggle(view, env));
        if (state.metric === "quota") {
            out.push(W.quotaCard(view, state.limits, stats, { error: state.aggErrors ? state.aggErrors.limits : null, now }));
            out.push(
                W.freeLimitCard(view, {
                    episodes: state.freeLimit.episodes,
                    loading: state.freeLimit.loading,
                    error: state.freeLimit.error || state.freeLimit.usageError,
                    limit: 6,
                    now,
                })
            );
        } else {
            out.push(W.rangeHeroCard(view, stats, kind, { now }));
            out.push(W.rangeStatCards(view, stats, speedOpts));
        }
        out.push(heatBlock(view, env, stats));
    } else {
        out.push(W.rangeHeroCard(view, stats, kind, { now }));
        out.push(W.rangeStatCards(view, stats, speedOpts));
    }

    out.push(
        W.activityCard(view, {
            series,
            title: I.t(kind === "month" ? "activity.month.title" : "activity.all.title"),
            subtitle: I.t(kind === "month" ? "activity.month.subtitle" : "activity.all.subtitle"),
            height: 84,
            labelMode,
        }),
        W.toolUsageCard(view, toolData, {
            title: I.t(kind === "month" ? "tools.month.title" : "tools.all.title"),
            limit: 10,
            emptyText: I.t("tools.period.empty"),
        }),
        W.modelsCard(view, stats.models, {
            title: I.t(kind === "month" ? "models.month.title" : "models.all.title"),
            limit: 8,
            speeds: overview.byModel,
        }),
        W.sessionsCard(view, sessionRows, {
            title: I.t(kind === "month" ? "sessions.month.title" : "sessions.title"),
            note: sessionNote,
            now,
            limit: 8,
            emptyText: state.recentSessions ? undefined : I.t("sessions.unavailable"),
        })
    );
    return out;
}

function metricOptions() {
    return [
        { id: "tokens", label: I.t("metric.tokens"), help: I.t("metric.tokens.help") },
        { id: "quota", label: I.t("metric.quota"), help: I.t("metric.quota.help") },
    ];
}

function metricToggle(view, env) {
    const active = env.state.metric === "quota" ? "quota" : "tokens";
    const pills = metricOptions().map((opt) => {
        const on = active === opt.id;
        return ui.box(
            {
                key: "metric-" + opt.id,
                px: 10,
                py: 5,
                radius: 7,
                fill: on ? "surface-selected" : undefined,
                border: on ? "border-strong" : undefined,
                hover: on ? undefined : "surface-hover",
                press: "surface-press",
                cursor: "pointer",
                selected: on,
                label: opt.label,
                help: opt.help,
                onPress: handler(view, () => env.actions.setMetric(opt.id)),
            },
            [ui.text(opt.label, { size: 11.5, weight: on ? "semibold" : "medium", color: on ? "text-strong" : "text-weak", noWrap: true })]
        );
    });
    return ui.row({ w: "full", gap: 8, align: "center", shrink: false }, [
        ui.row({ gap: 2, fill: "surface-2", border: "border-weak", radius: 9, pad: 3, align: "center", shrink: false }, pills),
        ui.spacer(),
        ui.text(
            active === "quota" ? I.t("metric.source.quota") : I.t("metric.source.tokens"),
            { size: 10.5, color: "text-weaker", noWrap: true, truncate: true, shrink: true }
        ),
    ]);
}

/** GitHub-style daily usage board for the month tab. */
function heatBlock(view, env, monthStats) {
    const state = env.state;
    const now = Date.now();
    const heat = state.heat || {};
    const go = state.limits && state.limits.go ? state.limits.go : null;
    return W.heatmapCard(view, {
        heat,
        weeks: typeof heat.weeks === "number" && heat.weeks > 0 ? heat.weeks : 16,
        todayKey: F.zoneDateKey(now),
        todayTotal: state.todayStats ? D.totalTokens(state.todayStats.tokens) : undefined,
        monthTotal: monthStats ? D.totalTokens(monthStats.tokens) : 0,
        quotaPercent: go && go.monthly ? go.monthly.percent : null,
        metric: state.metric,
        onSelect: env.actions.openDay,
        title: I.t("heat.title"),
    });
}

// ---- Today tab ---------------------------------------------------------------------------

function todayTab(view, env) {
    const state = env.state;
    const stats = state.todayStats;
    const err = state.aggErrors ? state.aggErrors.today : null;
    if (!stats) {
        const loading = state.aggLoading || !state.aggFetchedAt;
        if (err) {
            return [
                emptyCard(view, env, {
                    large: true,
                    card: { minH: 240 },
                    error: true,
                    title: I.t("today.error.title"),
                    detail: err,
                    sub: I.t("range.error.sub"),
                    retry: true,
                }),
            ];
        }
        return [
            loading
                ? emptyCard(view, env, { large: true, card: { minH: 240 }, icon: "clock", title: I.t("today.loading.title"), sub: I.t("today.loading.sub") })
                : emptyCard(view, env, { large: true, card: { minH: 240 }, icon: "window-analytics", title: I.t("today.empty.title"), sub: I.t("today.empty.sub") }),
        ];
    }
    const now = Date.now();
    const from = D.startOfDay(now);
    const overview = speedOverviewOf(state, stats, now);
    const toolData = stats.tools && stats.tools.totals ? { stats: stats.tools.totals, entries: stats.tools.usage } : null;
    const sessionRows = D.rankSessions(state.recentSessions, from, 8);
    return [
        W.rangeHeroCard(view, stats, "day", { now, today: true, from: from }),
        W.rangeStatCards(view, stats, { speed: overview.summary, speedError: state.speed ? state.speed.error : null }),
        W.toolUsageCard(view, toolData, {
            title: I.t("tools.today.title"),
            limit: 10,
            emptyText: I.t("tools.today.empty"),
        }),
        W.modelsCard(view, stats.models, { title: I.t("models.today.title"), limit: 8, speeds: overview.byModel }),
        W.sessionsCard(view, sessionRows, {
            title: I.t("sessions.today.title"),
            note: state.recentSessions ? I.t("sessions.recentNote") : null,
            now,
            limit: 8,
            emptyText: state.recentSessions ? undefined : I.t("sessions.unavailable"),
        }),
    ];
}

// ---- Day detail (opened from the monthly heatmap) ---------------------------------------

function dayTab(view, env, key) {
    const state = env.state;
    const bounds = F.zoneDayBounds(key);
    const now = Date.now();
    const todayKey = F.zoneDateKey(now);
    const isToday = key === todayKey;
    const parts = bounds || F.zoneParts(now);
    const title = I.t("day.title", F.dayTitleArgs(bounds ? bounds.from : now));
    const detail = state.dayDetail && state.dayDetail.key === key ? state.dayDetail : null;

    const back = ui.row({ w: "full", gap: 8, align: "center", shrink: false }, W.kids([
        ui.button({
            text: I.t("day.back"),
            icon: "arrow-left",
            variant: "outline",
            size: "small",
            onPress: handler(view, env.actions.closeDay),
        }),
        ui.text(title, { size: 13, weight: "semibold", color: "text-strong", noWrap: true }),
        isToday ? ui.badge({ text: I.t("day.today") }) : null,
        ui.spacer(),
        ui.text(I.t("day.hint"), { size: 10.5, color: "text-weaker", noWrap: true, truncate: true }),
    ]));

    const out = [back];
    if (detail && detail.stats) {
        const stats = detail.stats;
        const overview = speedOverviewOf(state, stats, now);
        const toolData = stats.tools && stats.tools.totals ? { stats: stats.tools.totals, entries: stats.tools.usage } : null;
        out.push(W.rangeHeroCard(view, stats, "day", { now, today: isToday, from: bounds ? bounds.from : now, dense: true }));
        out.push(W.rangeStatCards(view, stats, { speed: overview.summary, speedError: state.speed ? state.speed.error : null }));
        out.push(W.tokenCards(view, stats.tokens));
        out.push(
            W.toolUsageCard(view, toolData, {
                title: I.t("tools.day.title"),
                limit: 10,
                emptyText: I.t("tools.day.empty"),
            })
        );
        out.push(W.modelsCard(view, stats.models, { title: I.t("models.day.title"), limit: 8, speeds: overview.byModel }));
        if (detail.loading) out.push(ui.text(I.t("day.refreshing"), { size: 10.5, color: "text-weaker" }));
    } else if (detail && detail.error) {
        out.push(
            emptyCard(view, env, {
                large: true,
                card: { minH: 200 },
                error: true,
                title: I.t("day.error.title"),
                detail: detail.error,
                sub: I.t("day.error.sub"),
                retry: true,
            })
        );
    } else {
        out.push(emptyCard(view, env, { large: true, card: { minH: 200 }, icon: "clock", title: I.t("day.loading"), sub: title }));
    }
    return out;
}

function buildExpanded(view, env, props) {
    const state = env.state;
    S.use(state.style);
    const tab = state.tab || "session";
    const dayKey = tab === "month" ? state.dayKey : null;
    const nodes =
        tab === "month"
            ? dayKey
                ? dayTab(view, env, dayKey)
                : rangeTab(view, env, "month")
            : tab === "today"
              ? todayTab(view, env)
              : tab === "all"
                ? rangeTab(view, env, "all")
                : sessionTab(view, env);
    const updated = state.refreshing
        ? I.t("updated.refreshing")
        : state.lastUpdated
          ? I.t("updated.at", { time: F.fmtClock(state.lastUpdated) })
          : "";

    return ui.col({ w: "full", h: "full", fill: "bg-base" }, [
        header(view, env, true),
        ui.row({ w: "full", px: 16, pt: 10, pb: 10, gap: 6, align: "center" }, W.kids([
            tabButton(view, env, "session", I.t("tab.session")),
            tabButton(view, env, "today", I.t("tab.today")),
            tabButton(view, env, "month", I.t("tab.month")),
            tabButton(view, env, "all", I.t("tab.all")),
            ui.spacer(),
            updated ? ui.text(updated, { size: 10.5, color: "text-weaker", tabular: true, noWrap: true }) : null,
        ])),
        ui.divider({ color: "border-weak" }),
        ui.col(
            { w: "full", grow: 1, shrink: true, minH: 0, scrollY: true, px: 16, py: 14, align: "stretch" },
            [ui.col({ key: "tab-content-" + tab + (dayKey ? "-" + dayKey : ""), w: "full", gap: 12 }, nodes)]
        ),
    ]);
}

function buildHud(view, env, props) {
    S.use(env.state && env.state.style);
    if (env.state.expanded) return buildExpanded(view, env, props);
    return buildCompact(view, env, props);
}

module.exports = { buildHud, buildCompact, buildExpanded };
