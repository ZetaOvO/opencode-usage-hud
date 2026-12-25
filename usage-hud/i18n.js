// Interface language layer for the Usage HUD.
//
// When the host provides the `I18n` service, messages come from `I18n.T` and the plugin's
// `locales/<id>.json` catalogs (English is the host fallback for other languages). The same
// catalogs are embedded in `catalogs.js` so the plugin keeps working on hosts without the
// service and in plain Node tests, where it falls back to Chinese like earlier releases.
"use strict";

const CATALOGS = require("./catalogs.js");

/** Host `I18n` service, or null while running on a host without one. */
let service = null;
/** Interface locale id, e.g. "zh", "en". Decides date and number formatting. */
let localeId = "zh";

/**
 * Binds the layer to the host `I18n` service (pass null when unavailable). `hint` is an
 * optional locale id used when the service has no `Locale()` yet.
 */
function attach(i18n, hint) {
    service = i18n && typeof i18n.T === "function" ? i18n : null;
    let id = typeof hint === "string" && hint ? hint : null;
    if (!id && service) {
        try {
            const info = typeof service.Locale === "function" ? service.Locale() : null;
            if (info && typeof info.id === "string" && info.id) id = info.id;
        } catch (_) {}
    }
    if (id) localeId = id;
    else if (!service) localeId = "zh";
    else if (!localeId) localeId = "en";
}

/** Sets the interface locale id directly (host locale change events, tests). */
function setLocale(id) {
    if (typeof id === "string" && id) localeId = id;
}

/** "zh" when the interface reads Chinese, "en" for everything else. */
function lang() {
    return localeId === "zh" ? "zh" : "en";
}

function isZh() {
    return lang() === "zh";
}

function locale() {
    return localeId;
}

/** Replaces `{{name}}` placeholders; a missing argument reads empty, like the host does. */
function fill(template, args) {
    return String(template).replace(/\{\{(\w+)\}\}/g, (_, name) => {
        const value = args ? args[name] : undefined;
        return value === undefined || value === null ? "" : String(value);
    });
}

function pick(catalog, key, plural) {
    if (!catalog) return undefined;
    if (plural) {
        const category = plural === "one" ? "one" : "other";
        if (typeof catalog[key + "." + category] === "string") return catalog[key + "." + category];
        if (typeof catalog[key + ".other"] === "string") return catalog[key + ".other"];
    }
    return typeof catalog[key] === "string" ? catalog[key] : undefined;
}

/**
 * Message `key` in the interface language. With a numeric `args.count`, the plural forms
 * `key.one` / `key.other` are used when the catalogs have them.
 */
function t(key, args) {
    const plural = args && typeof args.count === "number" ? (args.count === 1 ? "one" : "other") : null;
    const probe = plural ? key + ".other" : key;
    if (service) {
        try {
            const has = typeof service.Has === "function" ? service.Has(probe) : true;
            if (has) {
                const text = service.T(key, args);
                if (typeof text === "string" && text && text !== key) return text;
            }
        } catch (_) {}
    }
    let template = pick(CATALOGS[lang()], key, plural);
    if (template === undefined) template = pick(CATALOGS.en, key, plural);
    if (template === undefined) template = pick(CATALOGS.zh, key, plural);
    return template === undefined ? key : fill(template, args);
}

module.exports = { attach, setLocale, t, lang, isZh, locale, fill, CATALOGS };
