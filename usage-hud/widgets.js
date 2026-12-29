// Reusable OpenCode-style widgets shared by the floating HUD and the side panel.
// Only long-lived (contract <= 1.20) primitives are used so the plugin works on older hosts:
// ui.row / ui.col / ui.box / ui.frame, ui.text, ui.icon, ui.iconButton, ui.button, ui.badge,
// ui.divider and ui.spacer. Charts and progress bars are drawn from plain boxes.
"use strict";

const ui = require("@opencode/ui");
const F = require("./format.js");
const D = require("./data.js");
const I = require("./i18n.js");
const S = require("./styles.js");

// Colour tokens of the five Token-composition segments, taken from the active style palette.
function tokenSegments() {
    const series = S.current().series;
    return [
        { key: "input", color: series.input },
        { key: "cacheRead", color: series.cacheRead },
        { key: "output", color: series.output },
        { key: "reasoning", color: series.reasoning },
        { key: "cacheWrite", color: series.cacheWrite },
    ];
}

/** Localized name of the active style (or of the given palette object). */
function styleLabel(palette) {
    const p = palette || S.current();
    return I.t("style." + p.id);
}

function kids(list) {
    return list.filter((item) => item !== null && item !== undefined && item !== false);
}

function handler(view, fn) {
    return view.Handler(fn);
}

function dot(color, size) {
    const s = size || 6;
    return ui.box({ w: s, h: s, radius: s / 2, fill: color });
}

function sectionCard(props, children) {
    return ui.col(
        Object.assign({ w: "full", fill: "surface-1", border: "border-weak", radius: 12, pad: 14, gap: 10 }, props || {}),
        children
    );
}

function cardHeader(view, icon, title, right, opts) {
    const o = opts || {};
    return ui.row({ w: "full", gap: 8, align: "center" }, kids([
        icon ? ui.icon(icon, { size: 14, color: "text-weaker" }) : null,
        ui.text(title, { size: 12.5, weight: "semibold", color: "text-strong", noWrap: true }),
        ui.spacer(),
        right ? ui.text(right, { size: 10.5, color: "text-weaker", tabular: true, noWrap: true, truncate: true, shrink: true }) : null,
        o.badge ? ui.badge({ text: o.badge }) : null,
    ]));
}

// ---- Token composition -------------------------------------------------------------------

function compositionBar(view, tokens, height) {
    const h = height || 8;
    const radius = Math.min(5, Math.round(h / 2));
    const t = D.normalizeTokens(tokens);
    const total = D.totalTokens(t);
    if (total <= 0) {
        return ui.row({ key: "composition-bar", w: "full", h: h, radius: radius, fill: "surface-3" });
    }
    const segments = tokenSegments().filter((seg) => t[seg.key] > 0).map((seg) =>
        ui.box({
            key: "seg-" + seg.key,
            w: ((t[seg.key] / total) * 100).toFixed(3) + "%",
            h: "full",
            fill: seg.color,
            help: I.t("composition.segmentHelp", {
                label: I.t("token." + seg.key),
                total: F.fmtInt(t[seg.key]),
                share: F.fmtShare(t[seg.key], total),
            }),
        })
    );
    return ui.row({ key: "composition-bar", w: "full", h: h, radius: radius, clip: radius, fill: "surface-3", gap: 0 }, segments);
}

function compositionLegend(view, tokens, opts) {
    const o = opts || {};
    const t = D.normalizeTokens(tokens);
    const total = D.totalTokens(t);
    if (total <= 0) return ui.text(I.t("composition.empty"), { size: 10.5, color: "text-weaker" });
    const items = tokenSegments().filter((seg) => t[seg.key] > 0).map((seg) =>
        ui.row({ key: "legend-" + seg.key, gap: 5, align: "center", shrink: true }, [
            dot(seg.color, 6),
            ui.text(I.t("token." + seg.key), { size: 10.5, color: "text-weak", noWrap: true }),
            ui.text(F.fmtShare(t[seg.key], total), { size: 10.5, color: "text-weaker", tabular: true, noWrap: true }),
        ])
    );
    return ui.row({ w: "full", gap: o.gap || 12, align: "center", wrap: true }, items);
}

function cachePill(view, rate, opts) {
    const o = opts || {};
    const tone = F.cacheTone(rate);
    const color = tone === "success" ? "status-success" : tone === "warning" ? "status-warning" : tone === "danger" ? "status-danger" : "text-weaker";
    const bg = tone === "weak" ? "surface-2" : "status-" + tone + "-bg";
    const icon = tone === "success" ? "circle-check" : tone === "weak" ? "info" : "circle-exclamation";
    const none = rate === null || rate === undefined;
    const label = none ? I.t("cache.none") : I.t("cache.label", { rate: F.fmtPercent(rate) });
    return ui.row(
        {
            key: o.key || "cache-pill",
            fill: bg,
            radius: 999,
            px: 9,
            py: 4,
            gap: 5,
            align: "center",
            shrink: false,
            help: none ? I.t("cache.noneHelp") : I.t("cache.help"),
        },
        [
            ui.icon(icon, { size: 12, color: color }),
            ui.text(label, { size: 11, weight: "medium", color: color, tabular: true, noWrap: true }),
        ]
    );
}

// ---- Metric cards ------------------------------------------------------------------------

function miniMetric(key, label, value, color, help) {
    return ui.col(
        { key: "mini-" + key, gap: 3, px: 9, py: 7, fill: "surface-1", border: "border-weak", radius: 9, minW: 0, shrink: true },
        [
            ui.row({ gap: 5, align: "center" }, [
                dot(color, 6),
                ui.text(label, { size: 10, color: "text-weak", noWrap: true, truncate: true }),
            ]),
            ui.text(F.fmtTokens(value), { size: 15, weight: "semibold", color: "text-strong", tabular: true, noWrap: true, help: help }),
        ]
    );
}

function metricCard(key, label, value, opts) {
    const o = opts || {};
    return ui.col(
        { key: "metric-" + key, fill: "surface-1", border: "border-weak", radius: 10, pad: 11, gap: 3, minW: 0, shrink: true },
        kids([
            ui.row({ gap: 5, align: "center" }, kids([
                o.color ? dot(o.color, 6) : null,
                ui.text(label, { size: 10.5, color: "text-weak", noWrap: true, truncate: true }),
            ])),
            ui.text(value, {
                size: o.size || 18,
                weight: "semibold",
                color: o.valueColor || "text-strong",
                tabular: true,
                noWrap: true,
                truncate: true,
                help: o.help || undefined,
            }),
            o.sub
                ? ui.text(o.sub, { size: 10, color: o.subColor || "text-weaker", tabular: o.tabularSub !== false, noWrap: true, truncate: true })
                : null,
        ])
    );
}

/** Four compact cards used inside the small HUD window. */
function compactMetrics(view, tokens) {
    const t = D.normalizeTokens(tokens);
    const p = S.current();
    const help = (key, value) => I.t("tokenCard." + key + ".help", { total: F.fmtInt(value) });
    return ui.row({ w: "full", cols: 4, gap: 8, align: "stretch" }, [
        miniMetric("in", I.t("tokenCard.input"), t.input, p.series.input, help("input", t.input)),
        miniMetric("out", I.t("tokenCard.output"), t.output, p.series.output, help("output", t.output)),
        miniMetric("reason", I.t("tokenCard.reasoning"), t.reasoning, p.series.reasoning, help("reasoning", t.reasoning)),
        miniMetric("cache", I.t("tokenCard.cacheRead"), t.cacheRead, p.series.cacheRead, help("cacheRead", t.cacheRead)),
    ]);
}

/** Token cards: five across in the expanded HUD, three across in the narrower side panel. */
function tokenCards(view, tokens, cols) {
    const t = D.normalizeTokens(tokens);
    const total = D.totalTokens(t);
    const hit = D.cacheHitRate(t);
    const p = S.current();
    const help = (key, value) => I.t("tokenCard." + key + ".help", { total: F.fmtInt(value) });
    return ui.row({ w: "full", cols: cols || 5, gap: 10, align: "stretch" }, [
        metricCard("in", I.t("tokenCard.input"), F.fmtTokens(t.input), {
            color: p.series.input,
            sub: F.fmtShare(t.input, total),
            help: help("input", t.input),
        }),
        metricCard("cacheRead", I.t("tokenCard.cacheRead"), F.fmtTokens(t.cacheRead), {
            color: p.series.cacheRead,
            sub: I.t("tokenCards.hit", { rate: F.fmtPercent(hit) }),
            subColor: F.cacheTone(hit) === "success" ? "status-success" : F.cacheTone(hit) === "danger" ? "status-danger" : "text-weaker",
            help: help("cacheRead", t.cacheRead),
        }),
        metricCard("out", I.t("tokenCard.output"), F.fmtTokens(t.output), {
            color: p.series.output,
            sub: F.fmtShare(t.output, total),
            help: help("output", t.output),
        }),
        metricCard("reason", I.t("tokenCard.reasoning"), F.fmtTokens(t.reasoning), {
            color: p.series.reasoning,
            sub: F.fmtShare(t.reasoning, total),
            help: help("reasoning", t.reasoning),
        }),
        metricCard("cacheWrite", I.t("tokenCard.cacheWrite"), F.fmtTokens(t.cacheWrite), {
            color: p.series.cacheWrite,
            sub: F.fmtShare(t.cacheWrite, total),
            help: help("cacheWrite", t.cacheWrite),
        }),
    ]);
}

// ---- Tool usage --------------------------------------------------------------------------

function toolUsageCard(view, data, opts) {
    const o = opts || {};
    const title = o.title || I.t("tools.title");
    const dense = !!o.dense;
    if (!data || !data.stats) {
        return sectionCard({}, [
            cardHeader(view, "console", title, null),
            ui.text(I.t("tools.unavailable"), { size: 11.5, color: "text-weaker" }),
        ]);
    }
    const stats = data.stats;
    const entries = (Array.isArray(data.entries) ? data.entries : []).slice(0, o.limit || 10);
    const calls = D.num(stats.calls);
    const succeeded = D.num(stats.succeeded);
    const failed = D.num(stats.failed);
    const unfinished = D.num(stats.unfinished);
    const totalsText =
        I.t("count.succeeded", { n: F.fmtInt(succeeded) }) +
        " · " +
        I.t("count.failed", { n: F.fmtInt(failed) }) +
        (unfinished > 0 ? " · " + I.t("count.unfinished", { n: F.fmtInt(unfinished) }) : "");
    const maxCalls = entries.reduce((m, e) => Math.max(m, D.num(e.calls)), 1);
    const nameW = dense ? 88 : 132;
    const rateW = dense ? 50 : 66;
    const p = S.current();
    const barColor = (i) => (i === 0 ? p.accent : p.bars[(i + 1) % p.bars.length]);

    const rows = entries.map((entry, i) => {
        const pct = Math.max(2, Math.round((D.num(entry.calls) / maxCalls) * 100));
        const fail = D.num(entry.failed);
        const open = D.num(entry.unfinished);
        const rateText = fail > 0
            ? I.t("count.failed", { n: F.fmtInt(fail) })
            : open > 0
              ? I.t("count.unfinished", { n: F.fmtInt(open) })
              : entry.rate !== null && entry.rate !== undefined
                ? F.fmtPercent(entry.rate, 0)
                : "—";
        const rateColor = fail > 0 ? "status-danger" : open > 0 ? "status-warning" : "text-weaker";
        return ui.row({ key: "tool-" + entry.name, w: "full", gap: 10, align: "center" }, [
            ui.row({ w: nameW, gap: 6, align: "center", shrink: true }, [
                dot(barColor(i), 6),
                ui.text(entry.name, { size: 11.5, mono: true, color: "text-base", grow: 1, shrink: true, truncate: true, noWrap: true, help: entry.name }),
            ]),
            ui.row({ grow: 1, h: 6, radius: 3, clip: 3, fill: "surface-3", gap: 0 }, [
                ui.box({ w: pct + "%", h: "full", fill: barColor(i), radius: 3 }),
            ]),
            ui.text(F.fmtInt(entry.calls), {
                size: 11.5,
                weight: "medium",
                color: "text-base",
                tabular: true,
                textAlign: "end",
                w: 48,
                noWrap: true,
                help: entry.failed
                    ? I.t("count.succeeded", { n: F.fmtInt(entry.succeeded) }) + " · " + I.t("count.failed", { n: F.fmtInt(entry.failed) })
                    : undefined,
            }),
            ui.text(rateText, { size: 10.5, color: rateColor, tabular: true, textAlign: "end", w: rateW, noWrap: true }),
        ]);
    });

    return sectionCard({}, kids([
        cardHeader(view, "console", title, I.t("tools.count", { count: calls })),
        dense
            ? ui.text(totalsText, { size: 10.5, color: "text-weaker", tabular: true, noWrap: true, truncate: true })
            : ui.text(totalsText + (o.note ? "  ·  " + o.note : ""), { size: 10.5, color: "text-weaker", tabular: true, noWrap: true, truncate: true }),
        rows.length > 0
            ? ui.col({ w: "full", gap: 7 }, rows)
            : ui.text(o.emptyText || I.t("tools.empty"), { size: 11.5, color: "text-weaker" }),
    ]));
}

// ---- Activity bar chart ------------------------------------------------------------------

function activityCard(view, opts) {
    const o = opts || {};
    const p = S.current();
    const series = Array.isArray(o.series) ? o.series : [];
    const chartH = o.height || 84;
    const n = series.length;
    if (n === 0) {
        return sectionCard({}, [cardHeader(view, "clock", o.title || I.t("activity.title"), null), ui.text(I.t("activity.empty"), { size: 11.5, color: "text-weaker" })]);
    }
    const maxSpeed = series.reduce((m, d) => Math.max(m, D.num(d.speed)), 0);
    const labelStep = Math.max(1, Math.ceil((n - 1) / 4));
    const labelIndexes = new Set();
    for (let i = 0; i < n; i += labelStep) labelIndexes.add(i);
    labelIndexes.add(n - 1);

    const columns = series.map((d, i) => {
        const val = D.num(d.speed);
        const barH = val > 0 ? Math.max(5, Math.round((val / (maxSpeed || 1)) * chartH)) : 3;
        const label = labelIndexes.has(i) ? F.fmtActivityDay(d, o.labelMode) : "";
        return ui.col({ key: "act-" + d.key, w: "full", h: "full", justify: "end", align: "stretch", gap: 4 }, kids([
            ui.box({
                w: "full",
                h: barH,
                radius: 3,
                fill: val > 0 ? p.accent : "surface-3",
                help: I.t("activity.tip", {
                    date: d.key,
                    speed: F.fmtSpeed(val),
                    tokens: F.fmtTokens(D.num(d.out)),
                }),
            }),
            label
                ? ui.text(label, { size: 9.5, lineHeight: 12, color: "text-weaker", textAlign: "center", noWrap: true })
                : ui.box({ h: 12 }),
        ]));
    });

    const peak = series.reduce((best, d) => (D.num(d.speed) > D.num(best.speed) ? d : best), series[0]);
    const peakSpeed = D.num(peak.speed);
    const note = o.note || (peakSpeed > 0 ? I.t("activity.peak", { speed: F.fmtSpeed(peakSpeed) }) : I.t("activity.peakNone"));

    return sectionCard({}, [
        cardHeader(view, "clock", o.title || I.t("activity.title"), note),
        o.subtitle ? ui.text(o.subtitle, { size: 10.5, color: "text-weaker", noWrap: true, truncate: true }) : null,
        ui.row({ w: "full", h: chartH + 16, cols: n, gap: n > 20 ? 3 : 4, align: "stretch" }, columns),
    ].filter(Boolean));
}

// ---- Models ------------------------------------------------------------------------------

function modelsCard(view, models, opts) {
    const o = opts || {};
    const p = S.current();
    const list = (Array.isArray(models) ? models : []).slice(0, o.limit || 6);
    const dense = !!o.dense;
    const maxTotal = list.reduce((m, x) => Math.max(m, x.total), 1);
    const barW = dense ? 72 : 120;
    const rows = list.map((entry, i) => {
        const m = entry.model;
        const share = Math.max(2, Math.round((entry.total / maxTotal) * 100));
        const hit = D.cacheHitRate(entry.tokens);
        const speedText = F.fmtSpeed(o.speeds ? D.speedForModel(o.speeds, m) : null);
        return ui.row({ key: "model-" + (m.id || "m") + "-" + (m.variant || "") + "-" + i, w: "full", gap: dense ? 8 : 12, align: "center" }, [
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                ui.row({ gap: 6, align: "center" }, kids([
                    ui.icon("models", { size: 13, color: "text-weaker" }),
                    ui.text(m.id || I.t("format.modelUnknown"), { size: 11.5, mono: true, color: "text-strong", grow: 1, shrink: true, truncate: true, noWrap: true, help: (m.providerID ? m.providerID + " / " : "") + (m.id || "") }),
                    m.variant ? ui.badge({ text: m.variant }) : null,
                ])),
                ui.text(
                    (m.providerID || "unknown") +
                        " · " +
                        I.t("speed.value", { speed: speedText }) +
                        " · " +
                        I.t("models.hit", { rate: F.fmtPercent(hit) }),
                    { size: 10.5, color: "text-weaker", tabular: true, noWrap: true, truncate: true }
                ),
            ]),
            ui.row({ w: barW, h: 6, radius: 3, clip: 3, fill: "surface-3", gap: 0, shrink: false }, [
                ui.box({ w: share + "%", h: "full", fill: i === 0 ? p.accent : p.bars[1], radius: 3 }),
            ]),
            ui.col({ w: dense ? 78 : 96, align: "end", gap: 2, shrink: false }, [
                ui.text(F.fmtTokens(entry.total), { size: 12, weight: "semibold", color: "text-strong", tabular: true, noWrap: true, help: F.fmtInt(entry.total) + " tokens" }),
                ui.text(F.fmtCost(entry.cost), { size: 10.5, color: "text-weaker", tabular: true, noWrap: true }),
            ]),
        ]);
    });

    return sectionCard({}, [
        cardHeader(view, "models", o.title || I.t("models.title"), list.length ? (o.note || I.t("models.note")) : null),
        rows.length > 0 ? ui.col({ w: "full", gap: 9 }, rows) : ui.text(I.t("models.empty"), { size: 11.5, color: "text-weaker" }),
    ]);
}

// ---- Conversation ranking ----------------------------------------------------------------

function sessionsCard(view, rows, opts) {
    const o = opts || {};
    const list = (Array.isArray(rows) ? rows : []).slice(0, o.limit || 8);
    const dense = !!o.dense;
    const now = o.now || Date.now();
    const items = list.map((s, i) =>
        ui.row({ key: "sess-" + s.id, w: "full", gap: 10, align: "center" }, kids([
            ui.text(String(i + 1), { size: 10.5, color: "text-weaker", tabular: true, textAlign: "end", w: 16, noWrap: true }),
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                ui.text(s.title, { size: 12, color: "text-strong", weight: "medium", truncate: true, noWrap: true, help: s.title }),
                ui.text(
                    F.modelLabel(s.model) + " · " + F.fmtWhen(s.updated || s.created, now),
                    { size: 10, color: "text-weaker", noWrap: true, truncate: true }
                ),
            ]),
            ui.col({ w: dense ? 78 : 86, align: "end", gap: 2, shrink: false }, [
                ui.text(F.fmtTokens(s.total), { size: 12, weight: "semibold", color: "text-strong", tabular: true, noWrap: true, help: F.fmtInt(s.total) + " tokens" }),
                ui.text(I.t("sessions.hit", { rate: F.fmtPercent(s.hit) }), { size: 10, color: "text-weaker", tabular: true, noWrap: true }),
            ]),
            dense
                ? null
                : ui.text(F.fmtCost(s.cost), { size: 11, color: s.cost > 0 ? "text-weak" : "text-weaker", tabular: true, textAlign: "end", w: 56, noWrap: true }),
        ]))
    );

    return sectionCard({}, [
        cardHeader(view, "bubble-5", o.title || I.t("sessions.title"), o.note !== undefined ? o.note : list.length ? I.t("sessions.rankNote") : null),
        items.length > 0 ? ui.col({ w: "full", gap: 9 }, items) : ui.text(o.emptyText || I.t("sessions.empty"), { size: 11.5, color: "text-weaker" }),
    ]);
}

// ---- Range summary (month / all time) ----------------------------------------------------

function rangeHeroCard(view, stats, kind, opts) {
    const o = opts || {};
    const t = stats.tokens;
    const total = D.totalTokens(t);
    const hit = D.cacheHitRate(t);
    const now = o.now || Date.now();
    const label = kind === "day" ? (o.today ? I.t("hero.today") : I.t("hero.day")) : kind === "month" ? I.t("hero.month") : I.t("hero.all");
    let rangeText;
    if (kind === "day") {
        const fromTs = typeof o.from === "number" && o.from > 0 ? o.from : stats.range.from > 0 ? stats.range.from : now;
        rangeText = I.t("day.title", F.dayTitleArgs(fromTs)) + (o.today ? I.t("hero.range.asOf", { time: F.fmtClock(now) }) : "");
    } else if (kind === "month") {
        rangeText = I.t("hero.range.month", {
            month: F.monthTitle(stats.range.from || stats.range.to),
            from: F.fmtDay(stats.range.from),
            to: F.fmtDay(stats.range.to),
        });
    } else {
        rangeText = I.t("hero.range.all", { day: F.fmtDay(now) });
    }
    const bigSize = o.dense ? 28 : 34;
    return sectionCard({ pad: o.dense ? 14 : 16, gap: 12 }, [
        ui.row({ w: "full", gap: 8, align: "center" }, kids([
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                ui.text(label, { size: 11, color: "text-weaker", noWrap: true }),
                ui.text(rangeText, { size: 11, color: "text-weak", noWrap: true, truncate: true }),
            ]),
            cachePill(view, hit),
        ])),
        ui.divider({ color: "border-weak" }),
        ui.row({ w: "full", gap: 12, align: "end" }, [
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                ui.row({ gap: 6, align: "end" }, [
                    ui.text(F.fmtTokens(total), {
                        size: bigSize,
                        weight: "semibold",
                        color: "text-strong",
                        lineHeight: bigSize + 4,
                        tabular: true,
                        noWrap: true,
                        help: I.t("range.totalHelp", { total: F.fmtInt(total) }),
                    }),
                    ui.text("tokens", { size: 12, color: "text-weaker", lineHeight: 18, noWrap: true }),
                ]),
                ui.text(I.t("range.exact", { total: F.fmtInt(total) }), { size: 10.5, color: "text-weaker", tabular: true, noWrap: true, truncate: true }),
            ]),
            ui.col({ align: "end", gap: 2, shrink: false }, [
                ui.text(I.t("range.cost"), { size: 10.5, color: "text-weaker", noWrap: true }),
                ui.text(F.fmtCost(stats.cost), {
                    size: 20,
                    weight: "semibold",
                    color: stats.cost > 0 ? "text-strong" : "text-weak",
                    tabular: true,
                    noWrap: true,
                }),
            ]),
        ]),
        compositionBar(view, t, 10),
        compositionLegend(view, t),
    ]);
}

function rangeStatCards(view, stats, opts) {
    const o = opts || {};
    const calls = D.num(stats.tools && stats.tools.totals.calls);
    const succeeded = D.num(stats.tools && stats.tools.totals.succeeded);
    const failed = D.num(stats.tools && stats.tools.totals.failed);
    const unfinished = D.num(stats.tools && stats.tools.totals.unfinished);
    const successRate = calls > 0 ? succeeded / calls : null;
    const speed = o.speed || null;
    const hasSpeed = !!(speed && speed.n > 0 && speed.tokPerSec !== null && speed.tokPerSec > 0);
    const speedHelp =
        (hasSpeed
            ? I.t("stat.speed.help", { out: F.fmtInt(speed.out), n: F.fmtInt(speed.n) })
            : I.t("stat.speed.helpNone")) +
        " " +
        I.t("speed.method") +
        (o.speedError ? " " + o.speedError : "");
    const p = S.current();
    return ui.row({ w: "full", cols: 4, gap: 10, align: "stretch" }, [
        metricCard("sessions", I.t("stat.sessions"), F.fmtInt(stats.sessions), {
            color: p.series.input,
            sub: stats.subagents > 0 ? I.t("stat.sessions.subAgents", { count: stats.subagents }) : I.t("stat.sessions.noSubAgents"),
            help: I.t("stat.sessions.help", { sessions: F.fmtInt(stats.sessions), subagents: F.fmtInt(stats.subagents) }),
        }),
        metricCard("prompts", I.t("stat.prompts"), F.fmtInt(stats.prompts), { color: p.series.output, sub: I.t("stat.prompts.sub") }),
        metricCard("speed", I.t("stat.speed"), hasSpeed ? F.fmtSpeed(speed) + " tok/s" : "—", {
            color: p.series.reasoning,
            sub: I.t("speed.sub"),
            help: speedHelp,
        }),
        metricCard("toolCalls", I.t("stat.toolCalls"), F.fmtInt(calls), {
            color: p.series.cacheRead,
            sub: I.t("stat.toolCalls.sub", { succeeded: F.fmtInt(succeeded), failed: F.fmtInt(failed) }),
            subColor: failed > 0 ? "status-danger" : "text-weaker",
            help: unfinished > 0 ? I.t("stat.toolCalls.help", { n: F.fmtInt(unfinished) }) : undefined,
        }),
        metricCard("toolRate", I.t("stat.toolRate"), successRate === null ? "—" : F.fmtPercent(successRate), {
            color: p.series.cacheRead,
            sub: failed > 0 ? I.t("stat.toolRate.sub", { n: F.fmtInt(failed) }) : I.t("stat.toolRate.ok"),
            subColor: failed > 0 ? "status-danger" : "status-success",
        }),
        metricCard("active", I.t("stat.active"), F.fmtInt(stats.activeDays), { color: p.series.cacheWrite, sub: I.t("stat.active.sub", { n: F.fmtInt(stats.streak) }) }),
        metricCard("cache", I.t("stat.cache"), F.fmtPercent(D.cacheHitRate(stats.tokens)), {
            color: p.series.output,
            sub: I.t("stat.cache.sub", { tokens: F.fmtTokens(stats.tokens.cacheRead) }),
            subColor: F.cacheTone(D.cacheHitRate(stats.tokens)) === "success" ? "status-success" : "text-weaker",
        }),
        metricCard("models", I.t("stat.models"), F.fmtInt(stats.models.length), {
            color: p.series.reasoning,
            sub: stats.models.length ? I.t("stat.models.top", { model: stats.models[0].model.id || I.t("format.modelUnknown") }) : I.t("stat.models.none"),
        }),
    ]);
}

// ---- Daily heatmap (calendar contribution grid) ------------------------------------------

const HEAT_EMPTY = "surface-3";
const HEAT_OPACITY = [0, 0.28, 0.5, 0.72, 1];

function heatLevel(value, max) {
    if (!(value > 0) || !(max > 0)) return 0;
    const r = value / max;
    if (r <= 0.25) return 1;
    if (r <= 0.5) return 2;
    if (r <= 0.75) return 3;
    return 4;
}

/**
 * GitHub-style daily usage board: `weeks` columns of 7 cells, ending today.
 * Each cell's tooltip shows that day's usage; pressing a cell calls `onSelect(dayKey)`.
 */
function heatmapCard(view, opts) {
    const o = opts || {};
    const heatFill = S.current().heat;
    const heat = o.heat && typeof o.heat === "object" ? o.heat : {};
    const weeks = Math.max(1, Math.round(D.num(o.weeks || heat.weeks || 16)));
    const cell = Math.max(8, Math.round(D.num(o.cell) || 32));
    const gap = Math.max(1, Math.round(D.num(o.gap) || 5));
    const todayKey = o.todayKey || heat.todayKey || F.zoneDateKey(Date.now());
    const startTs =
        typeof heat.startTs === "number" && heat.startTs > 0 && heat.startTs <= Date.now()
            ? heat.startTs
            : F.addZoneDays(F.startOfZoneDay(Date.now()), -(weeks * 7 - 1));
    const byKey = heat.byKey && typeof heat.byKey === "object" ? heat.byKey : {};
    const quotaPct = typeof o.quotaPercent === "number" && isFinite(o.quotaPercent) ? o.quotaPercent : null;
    const monthTotal = D.num(o.monthTotal);
    const currentMonth = todayKey.slice(0, 7);

    const infos = [];
    let max = 0;
    let sum = 0;
    let peak = null;
    for (let i = 0; i < weeks * 7; i++) {
        const t = startTs + i * 86400000;
        const key = F.zoneDateKey(t);
        const parts = F.zoneParts(t);
        const future = key > todayKey;
        const entry = byKey[key];
        const value = key === todayKey && typeof o.todayTotal === "number" ? D.num(o.todayTotal) : D.num(entry && entry.total);
        const info = { key, day: parts.day, month: parts.month, future, value };
        infos.push(info);
        if (!future) {
            if (value > max) max = value;
            sum += value;
            if (value > 0 && (!peak || value > peak.value)) peak = info;
        }
    }

    function tipFor(info) {
        let tip = I.t("heat.tip", {
            date: F.fmtMonthDayParts(info.month, info.day),
            value: info.value > 0 ? I.t("heat.value", { tokens: F.fmtTokens(info.value) }) : I.t("heat.none"),
        });
        if (o.metric === "quota" && quotaPct !== null && monthTotal > 0 && info.value > 0 && info.key.slice(0, 7) === currentMonth) {
            const est = quotaPct * (info.value / monthTotal);
            tip += I.t("heat.tip.quota", { pct: F.fmtPercent(est / 100, 1) });
        }
        return tip;
    }

    const columns = [];
    for (let w = 0; w < weeks; w++) {
        const cells = [];
        for (let r = 0; r < 7; r++) {
            const info = infos[w * 7 + r];
            if (!info || info.future) {
                cells.push(ui.box({ key: "hmf-" + w + "-" + r, w: cell, h: cell }));
                continue;
            }
            const level = heatLevel(info.value, max);
            const style = {
                key: "hm-" + info.key,
                w: cell,
                h: cell,
                radius: Math.max(2, Math.round(cell / 5)),
                fill: level === 0 ? HEAT_EMPTY : heatFill,
                opacity: level === 0 ? 1 : HEAT_OPACITY[level],
                cursor: "pointer",
                label: tipFor(info),
                help: I.t("heat.help", { tip: tipFor(info) }),
                helpSide: "top",
                onPress: handler(view, () => {
                    if (typeof o.onSelect === "function") o.onSelect(info.key);
                }),
            };
            if (o.selectedKey === info.key) {
                style.outline = "accent";
                style.outlineWidth = 2;
            } else if (info.key === todayKey) {
                style.outline = "border-strong";
                style.outlineWidth = 1;
            }
            cells.push(ui.box(style));
        }
        columns.push(ui.col({ key: "hw-" + w, w: cell, shrink: false, gap: gap }, cells));
    }

    const labels = I.isZh() ? ["一", "", "三", "", "五", "", "日"] : ["M", "", "W", "", "F", "", "S"];
    const weekdayCol = ui.col(
        { key: "hw-days", w: 14, shrink: false, gap: gap, align: "center" },
        labels.map((label, r) =>
            ui.text(label, { key: "hwl-" + r, size: 8.5, color: "text-weaker", h: cell, lineHeight: cell, textAlign: "center", noWrap: true })
        )
    );

    const weeksText = I.t("heat.note.weeks", { count: weeks });
    const note = sum > 0
        ? weeksText +
          I.t("heat.note.total", { tokens: F.fmtTokens(sum) }) +
          (peak
              ? I.t("heat.note.peak", { tokens: F.fmtTokens(peak.value), date: F.fmtMonthNumDay(peak.month, peak.day) })
              : "")
        : weeksText;
    const headerRow = cardHeader(view, "dot-grid", o.title || I.t("heat.title"), note);
    if (heat.loading && !heat.fetchedAt) {
        return sectionCard({ gap: 9 }, [
            headerRow,
            ui.text(I.t("heat.loading", { weeks }), { size: 11.5, color: "text-weaker" }),
        ]);
    }
    const legendItems = [
        ui.text(I.t("heat.less"), { size: 10, color: "text-weaker", noWrap: true }),
        ui.box({ w: 10, h: 10, radius: 2, fill: HEAT_EMPTY }),
    ].concat(
        HEAT_OPACITY.slice(1).map((op, i) => ui.box({ key: "hl-" + i, w: 10, h: 10, radius: 2, fill: heatFill, opacity: op })),
        [
            ui.text(I.t("heat.more"), { size: 10, color: "text-weaker", noWrap: true }),
            ui.spacer(),
            o.metric === "quota" && quotaPct !== null && monthTotal > 0
                ? ui.text(I.t("heat.legend.quota"), { size: 10, color: "text-weaker", noWrap: true, truncate: true, shrink: true })
                : ui.text(I.t("heat.legend.tokens"), { size: 10, color: "text-weaker", noWrap: true, truncate: true, shrink: true }),
        ]
    );

    return sectionCard({ gap: 9 }, kids([
        headerRow,
        o.subtitle ? ui.text(o.subtitle, { size: 10.5, color: "text-weaker", noWrap: true, truncate: true }) : null,
        ui.row({ w: "full", gap: 6, align: "start", justify: "center", py: 2 }, [weekdayCol].concat(columns)),
        heat.error ? ui.text(I.t("heat.error.partial", { error: heat.error }), { size: 10, color: "status-danger", noWrap: true, truncate: true }) : null,
        ui.row({ w: "full", gap: 5, align: "center" }, legendItems),
    ]));
}

// ---- Subscription quota (OpenCode Go allowance / Console budgets) -----------------------

function meterRow(view, label, meter, color, now, key) {
    const percent = Math.max(0, Math.min(100, D.num(meter.percent)));
    const danger = meter.limited || percent >= 100;
    return ui.col({ key: "meter-" + key, w: "full", gap: 4 }, kids([
        ui.row({ w: "full", gap: 8, align: "center" }, kids([
            dot(danger ? "status-danger" : color || "accent", 6),
            ui.text(label, { size: 11.5, color: "text-weak", noWrap: true }),
            meter.limited ? ui.text(I.t("quota.limited"), { size: 10.5, color: "status-danger", weight: "semibold", noWrap: true }) : null,
            ui.spacer(),
            ui.text(F.fmtPercent(percent / 100, 1), {
                size: 13,
                weight: "semibold",
                color: danger ? "status-danger" : "text-strong",
                tabular: true,
                noWrap: true,
                help: I.t("quota.usageHelp", {
                    used: F.fmtPercent(percent / 100, 1),
                    left: F.fmtPercent(Math.max(0, 100 - percent) / 100, 1),
                }),
            }),
        ])),
        ui.row({ w: "full", h: 8, radius: 4, clip: 4, fill: "surface-3", gap: 0 }, kids([
            percent > 0 ? ui.box({ w: percent + "%", h: "full", fill: danger ? "status-danger" : color || "accent", radius: 4 }) : null,
        ])),
        meter.resetsAt ? ui.text(I.t("quota.resets", { time: F.fmtWhen(meter.resetsAt, now) }), { size: 10, color: "text-weaker", tabular: true, noWrap: true }) : null,
    ]));
}

/** Monthly subscription quota card: OpenCode Go windows (monthly / weekly / 5h) + Console budgets. */
function quotaCard(view, limits, monthStats, opts) {
    const o = opts || {};
    const p = S.current();
    const now = o.now || Date.now();
    const err = o.error;
    const total = monthStats ? D.totalTokens(monthStats.tokens) : 0;
    const workspaceName = limits && limits.workspace && limits.workspace.name ? limits.workspace.name : "OpenCode Go";
    const children = [];
    children.push(cardHeader(view, "window-analytics", I.t("quota.title"), workspaceName));
    if (monthStats) {
        children.push(
            ui.text(I.t("quota.monthUsage", { tokens: F.fmtTokens(total), exact: F.fmtInt(total), cost: F.fmtCost(monthStats.cost) }), {
                size: 10.5,
                color: "text-weaker",
                tabular: true,
                noWrap: true,
                truncate: true,
            })
        );
    }
    if (err && !limits) {
        children.push(ui.text(I.t("quota.error", { error: err }), { size: 11, color: "status-danger", wrap: true, maxLines: 2 }));
        children.push(ui.text(I.t("quota.error.hint"), { size: 10.5, color: "text-weaker", wrap: true }));
    } else if (!limits) {
        children.push(
            ui.text(I.t("quota.none"), {
                size: 11,
                color: "text-weak",
                wrap: true,
                maxLines: 3,
            })
        );
    } else {
        const go = limits.go;
        if (go) {
            const monthly = go.monthly;
            const pct = Math.max(0, Math.min(100, D.num(monthly.percent)));
            const danger = monthly.limited || pct >= 100;
            children.push(
                ui.col({ w: "full", gap: 5 }, kids([
                    ui.row({ w: "full", gap: 8, align: "center" }, kids([
                        ui.text(I.t("quota.monthly"), { size: 11, color: "text-weak", noWrap: true }),
                        monthly.limited ? ui.text(I.t("quota.limited"), { size: 10.5, weight: "semibold", color: "status-danger", noWrap: true }) : null,
                        ui.spacer(),
                        monthly.resetsAt
                            ? ui.text(I.t("quota.resets", { time: F.fmtWhen(monthly.resetsAt, now) }), { size: 10, color: "text-weaker", tabular: true, noWrap: true })
                            : null,
                    ])),
                    ui.row({ w: "full", gap: 8, align: "end" }, [
                        ui.text(F.fmtPercent(pct / 100, 1), {
                            size: 30,
                            weight: "semibold",
                            color: danger ? "status-danger" : "text-strong",
                            lineHeight: 34,
                            tabular: true,
                            noWrap: true,
                            help: I.t("quota.monthlyHelp", { pct: F.fmtPercent(pct / 100, 1) }),
                        }),
                        ui.text(I.t("quota.remaining", { pct: F.fmtPercent(Math.max(0, 100 - pct) / 100, 1) }), {
                            size: 11,
                            color: "text-weaker",
                            lineHeight: 22,
                            tabular: true,
                            noWrap: true,
                        }),
                    ]),
                    ui.row({ w: "full", h: 10, radius: 5, clip: 5, fill: "surface-3", gap: 0 }, kids([
                        pct > 0 ? ui.box({ w: pct + "%", h: "full", fill: danger ? "status-danger" : p.accent, radius: 5 }) : null,
                    ])),
                ]))
            );
            children.push(ui.divider({ color: "border-weak" }));
            children.push(meterRow(view, I.t("quota.weekly"), go.weekly, p.quota.weekly, now, "weekly"));
            children.push(meterRow(view, I.t("quota.rolling"), go.rolling, p.quota.rolling, now, "rolling"));
        }
        if (Array.isArray(limits.budgets) && limits.budgets.length > 0) {
            if (go) children.push(ui.divider({ color: "border-weak" }));
            for (const b of limits.budgets.slice(0, 4)) {
                const pct = b.limit > 0 ? Math.max(0, Math.min(100, (b.spent / b.limit) * 100)) : 0;
                const danger = pct >= 100;
                children.push(
                    ui.col({ key: "budget-" + b.id, w: "full", gap: 4 }, kids([
                        ui.row({ w: "full", gap: 8, align: "center" }, kids([
                            ui.text(b.shared ? I.t("quota.budget.shared") : I.t("quota.budget"), { size: 11.5, color: "text-weak", noWrap: true }),
                            ui.spacer(),
                            ui.text(F.fmtCost(b.spent) + " / " + F.fmtCost(b.limit), {
                                size: 11.5,
                                weight: "semibold",
                                color: danger ? "status-danger" : "text-strong",
                                tabular: true,
                                noWrap: true,
                            }),
                        ])),
                        ui.row({ w: "full", h: 8, radius: 4, clip: 4, fill: "surface-3", gap: 0 }, kids([
                            pct > 0 ? ui.box({ w: pct + "%", h: "full", fill: danger ? "status-danger" : p.accent, radius: 4 }) : null,
                        ])),
                        b.resetsAt ? ui.text(I.t("quota.resets", { time: F.fmtWhen(b.resetsAt, now) }), { size: 10, color: "text-weaker", tabular: true, noWrap: true }) : null,
                    ]))
                );
            }
        }
        if (!go && (!limits.budgets || limits.budgets.length === 0)) {
            children.push(
                ui.text(I.t("quota.noGo"), { size: 11, color: "text-weak", wrap: true, maxLines: 3 })
            );
        }
        if (limits.workspace && limits.workspace.name) {
            children.push(ui.text(I.t("quota.workspace", { name: limits.workspace.name }), { size: 10, color: "text-weaker", noWrap: true, truncate: true, help: limits.workspace.usageURL }));
        }
    }
    return sectionCard({ pad: 16, gap: 10 }, children);
}

// ---- Free tier limit hits and quota reset times ------------------------------------------
//
// Free-limit reset times are estimated from `retryAfterMs`; paid reset times come from
// `resetsAt` in the usage limits API. The compact strip and the panel card show the latest
// status of both; the expanded card lists each free-limit episode with the usage counted
// between the previous recovery point and the hit.

function freeResetText(info) {
    if (!info || info.state === "none") return { text: I.t("limit.free.none"), color: "text-weaker" };
    if (info.state === "upcoming") {
        return { text: I.t("limit.free.upcoming", { time: F.fmtWhen(info.resetAt, info.at) }), color: "status-warning" };
    }
    if (info.state === "passed") {
        return { text: I.t("limit.free.passed", { time: F.fmtWhen(info.resetAt, info.at) }), color: "status-success" };
    }
    return { text: I.t("limit.free.hit", { time: F.fmtWhen(info.episode.startAt, info.at) }), color: "text-weak" };
}

function paidResetText(info) {
    if (!info || !info.next || info.state === "none") return { text: I.t("limit.paid.none"), color: "text-weaker" };
    const time = F.fmtWhen(info.next.resetsAt, info.at);
    if (info.state === "passed") return { text: I.t("limit.paid.passed", { time }), color: "text-weak" };
    return {
        text: I.t("limit.paid.next", { time }),
        color: info.limited ? "status-danger" : "text-weak",
    };
}

function paidResetName(item) {
    if (item.kind === "monthly") return I.t("limit.paid.monthly");
    if (item.kind === "weekly") return I.t("limit.paid.weekly");
    if (item.kind === "rolling") return I.t("limit.paid.rolling");
    return I.t(item.shared ? "limit.paid.budgetShared" : "limit.paid.budget");
}

function paidResetSummary(info) {
    if (!info || !Array.isArray(info.list) || info.list.length === 0) return "";
    return info.list.map((item) => paidResetName(item) + " " + F.fmtWhen(item.resetsAt, info.at)).join(" · ");
}

function paidResetHelp(info) {
    const summary = paidResetSummary(info);
    return summary ? summary + " · " + I.t("limit.paid.help") : I.t("limit.paid.noneHelp");
}

function episodeDetailText(usage, includeSessions) {
    const speed = F.fmtSpeed(usage && usage.speed);
    if (includeSessions) {
        return I.t("free.usageDetail", {
            speed,
            prompts: F.fmtInt(usage.prompts),
            sessions: F.fmtInt(usage.sessions),
            tools: F.fmtInt(usage.tools),
        });
    }
    return I.t("free.stats", {
        speed,
        prompts: F.fmtInt(usage.prompts),
        tools: F.fmtInt(usage.tools),
    });
}

function episodeModelsText(usage) {
    const models = Array.isArray(usage && usage.models) ? usage.models : [];
    if (!models.length) return "";
    return models.map((m) => F.modelLabel({ id: m.id, variant: m.v })).join(" / ");
}

function episodeHelp(episode, now) {
    const parts = [
        I.t("free.windowRange", { from: F.fmtDateTime(episode.from), to: F.fmtDateTime(episode.to) }),
        I.t("free.history.count", { count: episode.eventCount }),
    ];
    if (episode.resetAt > 0) parts.push(I.t("free.history.resetEst", { time: F.fmtWhen(episode.resetAt, now) }));
    if (episode.usage) {
        const total = D.totalTokens(episode.usage.tokens);
        parts.push(I.t("free.exactTokens", { total: F.fmtInt(total) }));
        parts.push(episodeDetailText(episode.usage, true));
        const models = episodeModelsText(episode.usage);
        if (models) parts.push(I.t("free.models", { models }));
        const hit = D.cacheHitRate(episode.usage.tokens);
        if (hit !== null) parts.push(I.t("free.cacheHit", { rate: F.fmtPercent(hit) }));
    }
    parts.push(I.t("free.windowHelp"));
    return parts.join(" · ");
}

/** Slim strip under the compact HUD's month summary: free-tier and paid quota reset status. */
function limitStrip(view, opts) {
    const o = opts || {};
    const now = typeof o.now === "number" ? o.now : Date.now();
    const freeInfo = D.freeResetInfo(o.episodes, now);
    const paidInfo = D.paidResetInfo(o.limits, now);
    const free =
        freeInfo.state === "none" && o.loading
            ? { text: I.t("limit.free.loading"), color: "text-weaker" }
            : freeResetText(freeInfo);
    const paid = paidResetText(paidInfo);
    return ui.row(
        {
            key: "limit-strip",
            w: "full",
            fill: "surface-1",
            border: "border-weak",
            radius: 9,
            px: 10,
            py: 6,
            gap: 7,
            align: "center",
            shrink: false,
        },
        kids([
            ui.icon("clock", { size: 12, color: "text-weaker" }),
            ui.text(I.t("limit.free.label"), { size: 10.5, color: "text-weaker", noWrap: true, shrink: false }),
            ui.text(free.text, {
                key: "limit-free-value",
                size: 10.5,
                weight: "medium",
                color: free.color,
                tabular: true,
                noWrap: true,
                truncate: true,
                shrink: true,
                grow: 1,
                minW: 0,
                help: I.t("limit.free.help"),
            }),
            ui.box({ w: 1, h: 12, fill: "border-weak", shrink: false }),
            ui.text(I.t("limit.paid.label"), { size: 10.5, color: "text-weaker", noWrap: true, shrink: false }),
            ui.text(paid.text, {
                key: "limit-paid-value",
                size: 10.5,
                weight: "medium",
                color: paid.color,
                tabular: true,
                noWrap: true,
                truncate: true,
                shrink: true,
                maxW: 196,
                help: paidResetHelp(paidInfo),
            }),
        ])
    );
}

function freeEpisodeRow(view, episode, opts) {
    const o = opts || {};
    const now = typeof o.now === "number" ? o.now : Date.now();
    const usage = episode.usage;
    const hasUsage = !!usage;
    const retryOnly = hasUsage && episode.retryOnly;
    const when = F.fmtWhen(episode.startAt, now);
    const resetText = episode.resetAt > 0
        ? I.t("free.history.resetEst", { time: F.fmtWhen(episode.resetAt, now) })
        : I.t("free.history.noReset");
    const rightTop = !hasUsage
        ? I.t("free.history.pending")
        : retryOnly
          ? I.t("free.history.retryRow")
          : F.fmtTokens(episode.total) + " tokens";
    const rightSub = hasUsage && !retryOnly ? episodeDetailText(usage, false) : retryOnly ? I.t("free.retryOnly.row") : "";
    const tone = retryOnly ? "text-weaker" : episode.resetAt > now ? "status-warning" : "text-weaker";
    return ui.row(
        { key: "free-ep-" + episode.id, w: "full", gap: 10, align: "center", help: episodeHelp(episode, now) },
        kids([
            ui.icon(retryOnly ? "refresh" : "circle-exclamation", { size: 13, color: tone }),
            ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, kids([
                ui.row({ gap: 6, align: "center" }, kids([
                    ui.text(when, { size: 11.5, weight: "medium", color: "text-strong", tabular: true, noWrap: true }),
                    episode.eventCount > 1 ? ui.badge({ text: I.t("free.history.count", { count: episode.eventCount }) }) : null,
                    o.latest ? ui.badge({ text: I.t("free.history.latest") }) : null,
                ])),
                ui.text(resetText, { size: 10, color: "text-weaker", tabular: true, noWrap: true, truncate: true }),
            ])),
            ui.col({ align: "end", shrink: false, gap: 2 }, kids([
                ui.text(rightTop, {
                    size: 12,
                    weight: "semibold",
                    color: hasUsage && !retryOnly ? "text-strong" : "text-weaker",
                    tabular: true,
                    noWrap: true,
                }),
                rightSub ? ui.text(rightSub, { size: 10, color: "text-weaker", tabular: true, noWrap: true }) : null,
            ])),
        ])
    );
}

/** Expanded quota view: latest free-limit hit with its usage, plus recent episodes. */
function freeLimitCard(view, opts) {
    const o = opts || {};
    const now = typeof o.now === "number" ? o.now : Date.now();
    const episodes = Array.isArray(o.episodes) ? o.episodes : [];
    const info = D.freeResetInfo(episodes, now);
    const free = freeResetText(info);
    const latest = episodes.length ? episodes[episodes.length - 1] : null;
    const children = [];

    children.push(cardHeader(view, "clock", I.t("free.title"), episodes.length ? I.t("free.count", { count: episodes.length }) : null));
    children.push(
        ui.row({ key: "free-status", w: "full", gap: 8, align: "center" }, kids([
            dot(info.state === "upcoming" ? "status-warning" : info.state === "passed" ? "status-success" : "text-weaker", 6),
            ui.text(free.text, {
                size: 12.5,
                weight: "semibold",
                color: free.color,
                tabular: true,
                noWrap: true,
                truncate: true,
                shrink: true,
                help: I.t("free.estimateHelp"),
            }),
        ]))
    );

    if (latest) {
        children.push(ui.divider({ color: "border-weak" }));
        children.push(
            ui.row({ key: "free-latest-head", w: "full", gap: 8, align: "center" }, kids([
                ui.text(I.t("free.latest"), { size: 11, weight: "medium", color: "text-weak", noWrap: true }),
                ui.spacer(),
                ui.text(I.t("free.hitAt", { time: F.fmtWhen(latest.startAt, now) }), {
                    size: 10.5,
                    color: "text-weaker",
                    tabular: true,
                    noWrap: true,
                }),
            ]))
        );
        if (!latest.usage) {
            children.push(ui.text(I.t("free.usageLoading"), { size: 11.5, color: "text-weaker" }));
        } else if (latest.retryOnly) {
            children.push(
                ui.col({ key: "free-latest-usage", w: "full", gap: 3 }, [
                    ui.text(I.t("free.retryOnly.title"), { size: 13, weight: "semibold", color: "status-warning", noWrap: true }),
                    ui.text(I.t("free.retryOnly.sub"), { size: 10.5, color: "text-weaker", wrap: true, maxLines: 2 }),
                ])
            );
        } else {
            const u = latest.usage;
            const tokens = D.normalizeTokens(u.tokens);
            const total = D.totalTokens(tokens);
            const hit = D.cacheHitRate(tokens);
            const models = episodeModelsText(u);
            const metaLine =
                I.t("free.windowRange", { from: F.fmtDateTime(latest.from), to: F.fmtDateTime(latest.to) }) +
                (latest.eventCount > 1 ? " · " + I.t("free.history.count", { count: latest.eventCount }) : "") +
                (models ? " · " + I.t("free.models", { models }) : "");
            children.push(
                ui.col({ key: "free-latest-usage", w: "full", gap: 5 }, [
                    ui.row({ w: "full", gap: 10, align: "end" }, [
                        ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, kids([
                            ui.row({ gap: 6, align: "end" }, kids([
                                ui.text(F.fmtTokens(total), {
                                    size: 24,
                                    weight: "semibold",
                                    color: "text-strong",
                                    lineHeight: 28,
                                    tabular: true,
                                    noWrap: true,
                                    help: I.t("range.totalHelp", { total: F.fmtInt(total) }),
                                }),
                                ui.text("tokens", { size: 11, color: "text-weaker", lineHeight: 16, noWrap: true }),
                                hit !== null
                                    ? ui.text(I.t("free.cacheHit", { rate: F.fmtPercent(hit) }), {
                                          size: 10.5,
                                          color: "text-weaker",
                                          tabular: true,
                                          noWrap: true,
                                      })
                                    : null,
                            ])),
                            ui.text(episodeDetailText(u, true), { size: 10.5, color: "text-weak", tabular: true, noWrap: true, truncate: true }),
                        ])),
                        ui.col({ align: "end", gap: 2, shrink: false }, [
                            ui.text(I.t("free.cost"), { size: 10.5, color: "text-weaker", noWrap: true }),
                            ui.text(F.fmtCost(u.cost), {
                                size: 18,
                                weight: "semibold",
                                color: u.cost > 0 ? "text-strong" : "text-weak",
                                tabular: true,
                                noWrap: true,
                            }),
                        ]),
                    ]),
                    ui.text(metaLine, {
                        size: 10,
                        color: "text-weaker",
                        tabular: true,
                        noWrap: true,
                        truncate: true,
                        help: I.t("free.windowHelp"),
                    }),
                ])
            );
        }
    }

    children.push(ui.divider({ color: "border-weak" }));
    children.push(
        ui.row({ key: "free-history-head", w: "full", gap: 8, align: "center" }, kids([
            ui.text(I.t("free.history.title"), { size: 11, weight: "medium", color: "text-weak", noWrap: true }),
            ui.spacer(),
            ui.text(I.t("free.history.note"), { size: 10, color: "text-weaker", noWrap: true, truncate: true, shrink: true }),
        ]))
    );
    if (episodes.length === 0) {
        children.push(ui.text(o.loading ? I.t("free.loading") : I.t("free.empty"), { size: 11.5, color: "text-weaker" }));
    } else {
        const limit = Math.max(1, Math.round(D.num(o.limit) || 6));
        const rows = episodes
            .slice(-limit)
            .reverse()
            .map((ep, i) => freeEpisodeRow(view, ep, { now, latest: i === 0 }));
        children.push(ui.col({ w: "full", gap: 8 }, rows));
    }
    if (o.error) {
        children.push(ui.text(I.t("free.partialError", { error: o.error }), { size: 10, color: "text-weaker", noWrap: true, truncate: true }));
    }
    return sectionCard({ pad: 16, gap: 10 }, children);
}

/** Side panel card: free and paid quota reset times with the latest free-limit hit. */
function resetCard(view, opts) {
    const o = opts || {};
    const now = typeof o.now === "number" ? o.now : Date.now();
    const episodes = Array.isArray(o.episodes) ? o.episodes : [];
    const freeInfo = D.freeResetInfo(episodes, now);
    const paidInfo = D.paidResetInfo(o.limits, now);
    const free = freeResetText(freeInfo);
    const paid = paidResetText(paidInfo);
    const latest = episodes.length ? episodes[episodes.length - 1] : null;
    let latestText = o.loading ? I.t("limit.free.loading") : I.t("resets.latestNone");
    let latestHelp = I.t("free.estimateHelp");
    if (latest) {
        const when = F.fmtWhen(latest.startAt, now);
        if (!latest.usage) latestText = I.t("resets.latestPending", { time: when });
        else if (latest.retryOnly) latestText = I.t("resets.latestRetry", { time: when });
        else latestText = I.t("resets.latest", { time: when, tokens: F.fmtTokens(latest.total) });
        latestHelp = episodeHelp(latest, now);
    }
    const freeTone = freeInfo.state === "upcoming" ? "status-warning" : freeInfo.state === "passed" ? "status-success" : "text-weaker";
    const paidTone = paidInfo.limited ? "status-danger" : paidInfo.next ? "text-weak" : "text-weaker";
    const paidSummary = paidResetSummary(paidInfo);

    function row(key, tone, label, value, color, sub, subHelp, valueHelp) {
        return ui.col({ key: key, w: "full", gap: 3 }, kids([
            ui.row({ w: "full", gap: 8, align: "center" }, kids([
                dot(tone, 6),
                ui.text(label, { size: 11.5, color: "text-weak", noWrap: true }),
                ui.spacer(),
                ui.text(value, { size: 11.5, weight: "semibold", color: color, tabular: true, noWrap: true, help: valueHelp }),
            ])),
            sub ? ui.text(sub, { size: 10, color: "text-weaker", tabular: true, noWrap: true, truncate: true, help: subHelp }) : null,
        ]));
    }

    return sectionCard({ pad: 14, gap: 9 }, [
        cardHeader(view, "clock", I.t("resets.title"), null),
        row("resets-free-row", freeTone, I.t("resets.free"), free.text, free.color, latestText, latestHelp, I.t("limit.free.help")),
        ui.divider({ color: "border-weak" }),
        row("resets-paid-row", paidTone, I.t("resets.paid"), paid.text, paid.color, paidSummary, paidResetHelp(paidInfo), paidResetHelp(paidInfo)),
    ]);
}

module.exports = {
    tokenSegments,
    styleLabel,
    kids,
    dot,
    sectionCard,
    cardHeader,
    compositionBar,
    compositionLegend,
    cachePill,
    miniMetric,
    metricCard,
    compactMetrics,
    tokenCards,
    toolUsageCard,
    activityCard,
    modelsCard,
    sessionsCard,
    rangeHeroCard,
    rangeStatCards,
    heatmapCard,
    quotaCard,
    freeResetText,
    paidResetText,
    paidResetSummary,
    paidResetHelp,
    limitStrip,
    freeLimitCard,
    resetCard,
};
