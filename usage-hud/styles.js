// Selectable colour styles for the Usage HUD.
//
// The plugin draws with @opencode/ui, which only accepts the host's semantic colour tokens:
// there is no CSS, font control or hex colour in a plugin view. A style is therefore a
// palette of host tokens: the logo accent, the five Token-composition series, the ranking
// and chart bars, the heatmap fill and the subscription-quota meters. Surfaces, text,
// borders, light/dark mode and status colours stay with the host, so every style follows
// the app theme and stays legible in both modes.
//
// "opencode" is the default and is the palette the HUD shipped with. "freecode" and
// "terminal" port the two alternate palettes of the FreeCode Usage HUD onto the closest
// host tokens: freecode uses violet input, cyan output, amber reasoning, green cache read
// and pink cache write; terminal uses blue input, cyan output, amber reasoning, green
// cache read and magenta cache write. Every name below is a colour token from the host's
// contract 1.20 token list.
"use strict";

const STYLES = [
    {
        id: "opencode",
        accent: "accent",
        accentSoft: "accent-subtle",
        series: {
            input: "avatar-blue",
            cacheRead: "avatar-cyan",
            output: "avatar-green",
            reasoning: "avatar-purple",
            cacheWrite: "avatar-orange",
        },
        bars: ["accent", "avatar-blue", "avatar-cyan", "avatar-purple", "avatar-green", "avatar-orange", "avatar-yellow", "avatar-red", "avatar-pink"],
        heat: "avatar-blue",
        quota: { weekly: "avatar-cyan", rolling: "avatar-purple" },
    },
    {
        id: "freecode",
        accent: "avatar-purple",
        accentSoft: "surface-3",
        series: {
            input: "avatar-purple",
            cacheRead: "avatar-green",
            output: "avatar-cyan",
            reasoning: "avatar-yellow",
            cacheWrite: "avatar-pink",
        },
        bars: ["avatar-purple", "avatar-pink", "avatar-yellow", "avatar-green", "avatar-cyan", "avatar-blue", "avatar-orange", "avatar-red", "avatar-orange"],
        heat: "avatar-purple",
        quota: { weekly: "avatar-cyan", rolling: "avatar-yellow" },
    },
    {
        id: "terminal",
        accent: "avatar-cyan",
        accentSoft: "status-info-bg",
        series: {
            input: "avatar-blue",
            cacheRead: "avatar-green",
            output: "avatar-cyan",
            reasoning: "avatar-yellow",
            cacheWrite: "avatar-purple",
        },
        bars: ["avatar-green", "avatar-cyan", "avatar-yellow", "avatar-green", "avatar-blue", "avatar-purple", "avatar-pink", "avatar-orange", "avatar-red"],
        heat: "avatar-green",
        quota: { weekly: "avatar-green", rolling: "avatar-yellow" },
    },
];

const IDS = STYLES.map((style) => style.id);
const DEFAULT_STYLE = "opencode";

// Palette selected by the last use() call. The widget helpers read it during a render pass;
// buildHud / renderPanel call use() at the start of every pass, so one style is active at a
// time and the views never mix palettes.
let active = STYLES[0];

/** Returns a valid style id; unknown or missing values fall back to the default style. */
function normalizeStyle(value) {
    return typeof value === "string" && IDS.indexOf(value) >= 0 ? value : DEFAULT_STYLE;
}

/** Palette object for style id, falling back to the default style. */
function paletteFor(id) {
    return STYLES[IDS.indexOf(normalizeStyle(id))];
}

/** Selects the palette used by the widget helpers for this render pass. */
function use(id) {
    active = paletteFor(id);
    return active;
}

/** Palette selected by the latest use() call (the default palette before any render). */
function current() {
    return active;
}

/** Style id that follows "id" in the header button cycle. */
function nextStyle(id) {
    const index = IDS.indexOf(normalizeStyle(id));
    return IDS[(index + 1) % IDS.length];
}

module.exports = { STYLES, IDS, DEFAULT_STYLE, normalizeStyle, paletteFor, nextStyle, use, current };
