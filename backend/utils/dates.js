const { timezone } = require('../config/env');

const DAY_MS = 86400000;

/** Today's date as YYYY-MM-DD in the organization's time zone. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
const toDay = (value) => {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(value));
};
const addDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
/** Whole days from a to b. Positive when b is later. */
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** Adds one calendar month and keeps the last day valid (31 Jan becomes 28 or 29 Feb). */
const addMonth = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, lastDay))).toISOString().slice(0, 10);
};

module.exports = { today, toDay, addDays, daysBetween, addMonth };
