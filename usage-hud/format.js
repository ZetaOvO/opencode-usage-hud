// Pure formatting helpers used by the HUD, the side panel, and the titlebar item.
// Numbers, units and dates follow the interface language from ./i18n.js.
"use strict";

const I = require("./i18n.js");

function num(value) {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
}

function fmtInt(value) {
    return Math.round(num(value)).toLocaleString("en-US");
}

function trimZeros(text) {
    return text.indexOf(".") >= 0 ? text.replace(/\.?0+$/, "") : text;
}

/**
 * Compact token count: 9,999 -> "9,999"; then 2 decimals with the language's units:
 * Chinese 203188 -> "20.32万", 208867702 -> "2.09亿"; English 203188 -> "203.19K",
 * 208867702 -> "208.87M". Exact values stay available through tooltips.
 */
function fmtTokens(value) {
    const n = num(value);
    const abs = Math.abs(n);
    if (I.lang() === "zh") {
        if (abs >= 1e8) return trimZeros((n / 1e8).toFixed(2)) + "亿";
        if (abs >= 1e4) return trimZeros((n / 1e4).toFixed(2)) + "万";
        return fmtInt(n);
    }
    if (abs >= 1e9) return trimZeros((n / 1e9).toFixed(2)) + "B";
    if (abs >= 1e6) return trimZeros((n / 1e6).toFixed(2)) + "M";
    if (abs >= 1e4) return trimZeros((n / 1e3).toFixed(2)) + "K";
    return fmtInt(n);
}

function fmtPercent(rate, digits) {
    if (rate === null || rate === undefined || !Number.isFinite(rate)) return "—";
    const d = digits === undefined ? 1 : digits;
    return (rate * 100).toFixed(d) + "%";
}

/** Output speed value without unit: one decimal, or "—" when no qualifying rounds exist. */
function fmtSpeed(value) {
    const raw = value && typeof value === "object" ? value.tokPerSec : value;
    if (raw === null || raw === undefined) return "—";
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return "—";
    return n.toFixed(1);
}

function fmtShare(part, total) {
    if (!total) return "0%";
    const pct = (num(part) / num(total)) * 100;
    if (pct > 0 && pct < 0.1) return "<0.1%";
    return pct.toFixed(1) + "%";
}

function fmtCost(value) {
    const n = num(value);
    if (n === 0) return "$0.00";
    if (Math.abs(n) >= 0.01) return "$" + n.toFixed(2);
    if (Math.abs(n) >= 0.0001) return "$" + trimZeros(n.toFixed(4));
    return (n > 0 ? "<" : ">") + "$0.0001";
}

function pad2(n) {
    return n < 10 ? "0" + n : String(n);
}

// The desktop plugin VM runs its clock in UTC (Date#getHours() is not local time), and the
// stats API is asked for Asia/Shanghai days. All wall-clock formatting and calendar math in
// this plugin therefore uses an explicit UTC+08:00 offset, which is also right in Node tests.
const ZONE_OFFSET_MINUTES = 8 * 60;
const ZONE_OFFSET_MS = ZONE_OFFSET_MINUTES * 60000;
const DAY_MS = 86400000;

const WEEKDAYS = {
    zh: { short: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"], long: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"] },
    en: { short: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], long: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] },
};
const MONTHS_EN = {
    short: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    long: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** Wall-clock fields of `ts` in the display zone (UTC+08:00, no DST). */
function zoneParts(ts) {
    const n = num(ts);
    const d = new Date(n + ZONE_OFFSET_MS);
    return {
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        hours: d.getUTCHours(),
        minutes: d.getUTCMinutes(),
        seconds: d.getUTCSeconds(),
        weekday: d.getUTCDay(),
    };
}

/** Epoch ms of 00:00 on the display-zone calendar day containing `ts`. */
function startOfZoneDay(ts) {
    const p = zoneParts(ts);
    return Date.UTC(p.year, p.month - 1, p.day) - ZONE_OFFSET_MS;
}

/** Epoch ms of 00:00 on the first day of the display-zone month containing `ts`. */
function startOfZoneMonth(ts) {
    const p = zoneParts(ts);
    return Date.UTC(p.year, p.month - 1, 1) - ZONE_OFFSET_MS;
}

/** `YYYY-MM-DD` of the display-zone calendar day containing `ts`. */
function zoneDateKey(ts) {
    const p = zoneParts(ts);
    return p.year + "-" + pad2(p.month) + "-" + pad2(p.day);
}

/** Epoch ms `days` display-zone days away from the start of the day containing `ts`. */
function addZoneDays(ts, days) {
    return startOfZoneDay(ts) + num(days) * DAY_MS;
}

/** Parses `YYYY-MM-DD` into display-zone calendar bounds: [from, to] inclusive epoch ms. */
function zoneDayBounds(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof key === "string" ? key : "");
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const from = Date.UTC(year, month - 1, day) - ZONE_OFFSET_MS;
    const check = zoneParts(from);
    if (check.year !== year || check.month !== month || check.day !== day) return null;
    return { year, month, day, from, to: from + DAY_MS - 1 };
}

/** Short weekday, e.g. "周五" / "Fri". */
function weekdayLabel(ts) {
    return WEEKDAYS[I.lang()].short[zoneParts(ts).weekday];
}

/** Full weekday, e.g. "星期五" / "Friday". */
function weekdayName(ts) {
    return WEEKDAYS[I.lang()].long[zoneParts(ts).weekday];
}

/** Full month name, e.g. "12月" / "December". */
function monthName(month) {
    return I.lang() === "zh" ? month + "月" : MONTHS_EN.long[month - 1];
}

/** "12月24日" / "Dec 24" from month and day numbers. */
function fmtMonthDayParts(month, day) {
    return I.lang() === "zh" ? month + "月" + day + "日" : MONTHS_EN.short[month - 1] + " " + day;
}

/** "12月24日" / "Dec 24". */
function fmtMonthDay(ts) {
    const p = zoneParts(ts);
    return fmtMonthDayParts(p.month, p.day);
}

/** Compact numeric month-day: "12/24" / "Dec 24". */
function fmtMonthNumDay(month, day) {
    return I.lang() === "zh" ? month + "/" + day : MONTHS_EN.short[month - 1] + " " + day;
}

function fmtClock(ts) {
    const p = zoneParts(ts);
    return pad2(p.hours) + ":" + pad2(p.minutes) + ":" + pad2(p.seconds);
}

/** Timestamp for metadata lines: "12-18 09:30" / "Dec 18, 09:30". */
function fmtDateTime(ts) {
    const p = zoneParts(ts);
    if (I.lang() === "zh") return pad2(p.month) + "-" + pad2(p.day) + " " + pad2(p.hours) + ":" + pad2(p.minutes);
    return MONTHS_EN.short[p.month - 1] + " " + p.day + ", " + pad2(p.hours) + ":" + pad2(p.minutes);
}

/** Short calendar date: "12-18" / "Dec 18". */
function fmtDay(ts) {
    const p = zoneParts(ts);
    if (I.lang() === "zh") return pad2(p.month) + "-" + pad2(p.day);
    return MONTHS_EN.short[p.month - 1] + " " + p.day;
}

/** Activity tooltip date: "2026-12-18" / "Dec 18". */
function fmtShortDate(year, month, day) {
    if (I.lang() === "zh") return year + "-" + pad2(month) + "-" + pad2(day);
    return MONTHS_EN.short[month - 1] + " " + day;
}

/** Bar label under the activity chart: "18日" / "12-18" in Chinese, "18" in English. */
function fmtActivityDay(parts, mode) {
    if (I.lang() === "zh") return mode === "day" ? parts.day + "日" : pad2(parts.month) + "-" + pad2(parts.day);
    return String(parts.day);
}

/** Relative timestamp for lists: "今天 14:05" / "Today 14:05", else a date and time. */
function fmtWhen(ts, now) {
    const d = zoneParts(ts);
    const ref = zoneParts(now === undefined ? Date.now() : now);
    const hm = pad2(d.hours) + ":" + pad2(d.minutes);
    const sameDay = d.year === ref.year && d.month === ref.month && d.day === ref.day;
    if (sameDay) return (I.lang() === "zh" ? "今天 " : "Today ") + hm;
    const sameYear = d.year === ref.year;
    if (I.lang() === "zh") return (sameYear ? "" : d.year + "-") + pad2(d.month) + "-" + pad2(d.day) + " " + hm;
    return MONTHS_EN.short[d.month - 1] + " " + d.day + (sameYear ? "" : ", " + d.year) + ", " + hm;
}

/** Month heading: "2026年12月" / "December 2026". */
function monthTitle(ts) {
    const p = zoneParts(ts);
    return I.lang() === "zh" ? p.year + "年" + p.month + "月" : MONTHS_EN.long[p.month - 1] + " " + p.year;
}

/** Arguments for the `day.title` message: full date with weekday in either language. */
function dayTitleArgs(ts) {
    const p = zoneParts(ts);
    return {
        year: p.year,
        month: p.month,
        day: p.day,
        weekday: WEEKDAYS[I.lang()].short[p.weekday],
        weekdayName: WEEKDAYS[I.lang()].long[p.weekday],
        monthName: MONTHS_EN.long[p.month - 1],
    };
}

function fmtDuration(ms) {
    const v = num(ms);
    if (v >= 60000) return trimZeros((v / 60000).toFixed(1)) + "m";
    if (v >= 1000) return trimZeros((v / 1000).toFixed(1)) + "s";
    return Math.max(0, Math.round(v)) + "ms";
}

function modelLabel(model) {
    if (!model) return I.t("format.modelNone");
    let text = model.id || I.t("format.modelUnknown");
    if (model.variant) text += " · " + model.variant;
    return text;
}

function cacheTone(rate) {
    if (rate === null || rate === undefined) return "weak";
    if (rate >= 0.6) return "success";
    if (rate >= 0.3) return "warning";
    return "danger";
}

module.exports = {
    num,
    fmtInt,
    fmtTokens,
    fmtPercent,
    fmtSpeed,
    fmtShare,
    fmtCost,
    fmtClock,
    fmtDateTime,
    fmtDay,
    fmtShortDate,
    fmtActivityDay,
    fmtWhen,
    monthTitle,
    monthName,
    weekdayName,
    dayTitleArgs,
    fmtDuration,
    modelLabel,
    cacheTone,
    ZONE_OFFSET_MINUTES,
    zoneParts,
    startOfZoneDay,
    startOfZoneMonth,
    zoneDateKey,
    addZoneDays,
    zoneDayBounds,
    weekdayLabel,
    fmtMonthDay,
    fmtMonthDayParts,
    fmtMonthNumDay,
};
