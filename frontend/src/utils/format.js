const locale = 'en-IN';
const asDate = (value) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);

export const formatDate = (value) => (value ? asDate(value).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set');
export const formatDay = (value) => (value ? asDate(value).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : 'No date');
export const formatTime = (value) => new Date(value).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
export const formatDateTime = (value) => `${formatDay(value)}, ${formatTime(value)}`;
export const formatMoney = (value) => Number(value || 0).toLocaleString(locale, { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
export const formatHours = (value) => `${Number(Number(value || 0).toFixed(2))} h`;
export const formatSize = (bytes) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
export const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

export const localDay = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const daysFromToday = (day) => Math.round((asDate(day) - asDate(localDay())) / 86400000);
export function dueLabel(day) {
  if (!day) return 'No due date';
  const days = daysFromToday(day);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return days < 0 ? `${plural(-days, 'day')} overdue` : `Due ${formatDay(day)}`;
}
export function timeAgo(value) {
  const minutes = Math.round((Date.now() - new Date(value)) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return minutes < 10080 ? `${plural(Math.round(minutes / 1440), 'day')} ago` : formatDate(value);
}
/** Value for a datetime-local field, in the browser's time zone. */
export const toLocalInput = (value) => { const d = new Date(value); return `${localDay(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
