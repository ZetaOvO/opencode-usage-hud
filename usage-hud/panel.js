// Session side panel: a full-height view of the same usage data shown by the floating HUD.
// The panel renders into the main window's session side region and follows its session id.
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

function speedRoundsOf(state) {
    return state && state.speed && Array.isArray(state.speed.rounds) ? state.speed.rounds : [];
}

function sessionSpeedOf(state, sessionId) {
    return D.sessionSpeed(speedRoundsOf(state), sessionId);
}

function statsSpeed(state, stats, now) {
    const range = stats && stats.range ? stats.range : {};
    const from = typeof range.from === "number" && range.from >= 0 ? range.from : 0;
    const to = typeof range.to === "number" && range.to > 0 ? range.to : now;
    return D.speedStats(speedRoundsOf(state), from, to);
}

function stateCard(view, env, opts) {
    const o = opts || {};
    return ui.col(
        { w: "full", fill: "surface-1", border: "border-weak", radius: 12, pad: 20, gap: 8, align: "center", justify: "center", minH: o.minH || 200 },
        W.kids([
            o.error
                ? ui.icon("circle-exclamation", { size: 22, color: "status-danger" })
                : ui.icon(o.icon || "window-analytics", { size: 22, color: "text-weaker" }),
            ui.text(o.title || "", {
                size: 13,
                weight: "semibold",
                color: o.error ? "status-danger" : "text-strong",
                textAlign: "center",
                wrap: true,
            }),
            o.sub ? ui.text(o.sub, { size: 11.5, color: "text-weak", textAlign: "center", wrap: true, maxLines: 4 }) : null,
            o.detail ? ui.text(o.detail, { size: 10.5, color: "text-weaker", textAlign: "center", wrap: true, maxLines: 3 }) : null,
            o.action
                ? ui.button({
                      text: o.action.text,
                      icon: o.action.icon || "refresh",
                      variant: "outline",
                      size: "small",
                      disabled: !!o.action.disabled,
                      onPress: handler(view, o.action.run),
                  })
                : null,
        ])
    );
}

function heroCard(view, s, tools, speed) {
    const t = D.normalizeTokens(s.tokens);
    const total = D.totalTokens(t);
    const hit = D.cacheHitRate(t);
    const title = s.title || I.t("data.untitledSession");
    const meta = [F.modelLabel(s.model)];
    if (s.agent) meta.push("Agent " + s.agent);
    if (s.time && s.time.created) meta.push(I.t("session.meta.created", { time: F.fmtDateTime(s.time.created) }));
    if (tools) meta.push(I.t("count.prompts", { count: D.num(tools.prompts) }) + " · " + I.t("speed.value", { speed: F.fmtSpeed(speed) }));
    return W.sectionCard({ pad: 14, gap: 10 }, [
        ui.row({ w: "full", gap: 10, align: "start" }, [
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 4 }, [
                ui.text(title, { size: 15, weight: "semibold", color: "text-strong", truncate: true, noWrap: true, help: title }),
                ui.text(meta.join("  ·  "), { size: 10.5, color: "text-weak", tabular: true, noWrap: true, truncate: true }),
            ]),
            W.cachePill(view, hit, { key: "panel-cache-pill" }),
        ]),
        ui.divider({ color: "border-weak" }),
        ui.row({ w: "full", gap: 12, align: "end" }, [
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                ui.row({ gap: 6, align: "end" }, [
                    ui.text(F.fmtTokens(total), {
                        size: 30,
                        weight: "semibold",
                        color: "text-strong",
                        lineHeight: 34,
                        tabular: true,
                        noWrap: true,
                        help: I.t("total.exactHelp", { total: F.fmtInt(total) }),
                    }),
                    ui.text("tokens", { size: 11.5, color: "text-weaker", lineHeight: 17, noWrap: true }),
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
                    size: 18,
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
}

function monthCard(view, stats, speed) {
    const t = stats.tokens;
    const total = D.totalTokens(t);
    const hit = D.cacheHitRate(t);
    const calls = stats.tools ? stats.tools.totals.calls : 0;
    return W.sectionCard({ pad: 14, gap: 9 }, [
        W.cardHeader(view, "window-analytics", I.t("hero.month"), F.monthTitle(stats.range.from || stats.range.to)),
        ui.row({ w: "full", gap: 12, align: "end" }, [
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                ui.row({ gap: 6, align: "end" }, [
                    ui.text(F.fmtTokens(total), {
                        size: 22,
                        weight: "semibold",
                        color: "text-strong",
                        lineHeight: 26,
                        tabular: true,
                        noWrap: true,
                        help: I.t("monthStrip.tokensHelp", { total: F.fmtInt(total) }),
                    }),
                    ui.text("tokens", { size: 11, color: "text-weaker", lineHeight: 16, noWrap: true }),
                ]),
                ui.text(I.t("panel.month.cost", { cost: F.fmtCost(stats.cost) }), { size: 10.5, color: "text-weaker", tabular: true, noWrap: true }),
            ]),
            W.cachePill(view, hit, { key: "panel-month-cache-pill" }),
        ]),
        W.compositionBar(view, t, 7),
        ui.text(
            [
                I.t("count.sessions", { count: D.num(stats.sessions) }),
                I.t("count.prompts", { count: D.num(stats.prompts) }),
                I.t("speed.value", { speed: F.fmtSpeed(speed) }),
                I.t("count.toolCalls", { count: D.num(calls) }),
                I.t("count.activeDays", { count: D.num(stats.activeDays) }),
                I.t("summary.streak", { n: F.fmtInt(stats.streak) }),
            ].join(" · "),
            { size: 10.5, color: "text-weak", tabular: true, wrap: true }
        ),
    ]);
}

/**
 * Draws the side panel for `props.sessionId`. Reading the session cache may start a
 * background load; the host redraws when `changed` fires from the loading task.
 */
function renderPanel(view, env, props) {
    const state = env.state;
    S.use(state.style);
    const palette = S.current();
    const sid = props && props.sessionId ? props.sessionId : null;
    const entry = sid && env.getSessionEntry ? env.getSessionEntry(sid) : null;
    const online = state.online !== false;
    const header = ui.row({ w: "full", gap: 8, align: "center", shrink: false }, W.kids([
        ui.box({ w: 28, h: 28, radius: 8, fill: palette.accentSoft, center: true }, [
            ui.icon("window-analytics", { size: 16, color: palette.accent }),
        ]),
        ui.col({ grow: 1, shrink: true, minW: 0, gap: 1 }, [
            ui.text(I.t("panel.title"), { size: 13, weight: "semibold", color: "text-strong", noWrap: true }),
            ui.text(
                state.lastUpdated
                    ? I.t("updated.at", { time: F.fmtClock(state.lastUpdated) }) + (online ? "" : I.t("panel.offlineSuffix"))
                    : online
                      ? I.t("panel.waiting")
                      : I.t("panel.offline"),
                { size: 10.5, color: online ? "text-weaker" : "status-danger", tabular: true, noWrap: true, truncate: true }
            ),
        ]),
        ui.box({
            key: "panel-style",
            shrink: false,
            help: I.t("style.help", {
                name: W.styleLabel(palette),
                next: W.styleLabel(S.paletteFor(S.nextStyle(palette.id))),
            }),
        }, [
            ui.button({
                key: "panel-style-cycle",
                text: W.styleLabel(palette),
                variant: "ghost",
                size: "small",
                onPress: handler(view, env.actions.nextStyle),
            }),
        ]),
        ui.iconButton({
            icon: "refresh",
            label: I.t("header.refresh"),
            variant: "ghost",
            size: "small",
            disabled: !!state.refreshing,
            onPress: handler(view, env.actions.refresh),
        }),
        ui.button({
            text: I.t("panel.openHud"),
            icon: "window-analytics",
            variant: "outline",
            size: "small",
            onPress: handler(view, env.actions.openHud),
        }),
    ]));

    const sections = [];
    if (!sid) {
        sections.push(
            stateCard(view, env, {
                icon: "bubble-5",
                title: I.t("panel.none.title"),
                sub: I.t("panel.none.sub"),
            })
        );
    } else if (!entry || (!entry.session && (entry.loading || (!entry.error && !entry.fetchedAt)))) {
        sections.push(
            stateCard(view, env, {
                icon: "clock",
                title: I.t("panel.loading.title"),
                sub: I.t("panel.loading.sub"),
            })
        );
    } else if (!entry.session) {
        const notFound = !!entry.notFound;
        sections.push(
            stateCard(view, env, {
                error: true,
                icon: notFound ? "bubble-5" : "circle-exclamation",
                title: notFound ? I.t("panel.notFound.title") : I.t("panel.error.title"),
                detail: entry.error || undefined,
                sub: notFound ? I.t("panel.notFound.sub") : I.t("session.error.sub"),
                action: {
                    text: I.t("button.retry"),
                    disabled: !!entry.loading || !!state.refreshing,
                    run: () => env.actions.refreshSession(sid),
                },
            })
        );
    } else {
        const s = entry.session;
        const tools = entry.tools;
        sections.push(heroCard(view, s, tools, sessionSpeedOf(state, sid)));
        sections.push(W.tokenCards(view, s.tokens, 3));
        sections.push(
            W.toolUsageCard(
                view,
                tools ? { stats: D.toolsFromSummary(tools), entries: D.topToolEntries(tools.byName, 10) } : null,
                { title: I.t("session.tools.title"), limit: 10, emptyText: I.t("session.tools.empty") }
            )
        );
    }

    if (state.monthStats) sections.push(monthCard(view, state.monthStats, statsSpeed(state, state.monthStats, Date.now())));
    else if (state.aggErrors && state.aggErrors.month)
        sections.push(
            W.sectionCard({ pad: 14, gap: 6 }, [
                W.cardHeader(view, "window-analytics", I.t("hero.month"), null),
                ui.text(I.t("panel.monthError", { error: state.aggErrors.month }), { size: 11, color: "text-weaker", wrap: true, maxLines: 2 }),
            ])
        );

    sections.push(
        W.resetCard(view, {
            episodes: state.freeLimit.episodes,
            limits: state.limits,
            loading: state.freeLimit.loading,
            now: Date.now(),
        })
    );

    sections.push(
        ui.text(I.t("panel.hint"), {
            size: 10.5,
            color: "text-weaker",
            textAlign: "center",
            wrap: true,
        })
    );

    return ui.col({ w: "full", h: "full", fill: "bg-base" }, [
        ui.col({ w: "full", px: 14, pt: 12, pb: 10, gap: 0, shrink: false }, [header]),
        ui.divider({ color: "border-weak" }),
        ui.col(
            { w: "full", grow: 1, shrink: true, minH: 0, scrollY: true, px: 14, py: 12, gap: 12, align: "stretch" },
            sections
        ),
    ]);
}

module.exports = { renderPanel };
