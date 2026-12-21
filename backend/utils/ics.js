/** Writes calendar files (iCalendar) that Google Calendar, Outlook and Apple Calendar can read. */

/** Lines hold at most 75 bytes, so longer ones continue on the next line after a space. */
function fold(line) {
  const parts = [];
  let part = '';
  for (const c of line) {
    if (Buffer.byteLength(part + c) > (parts.length ? 74 : 75)) { parts.push(part); part = ''; }
    part += c;
  }
  return [...parts, part].join('\r\n ');
}
const text = (v) => String(v).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
const event = (id, lines) => ['BEGIN:VEVENT', `UID:${id}@ipm`, `DTSTAMP:${stamp(new Date())}`, ...lines, 'END:VEVENT'];
const meetingEvent = (m) => event(`meeting-${m.meeting_id}`, [`DTSTART:${stamp(m.start_time)}`, `DTEND:${stamp(m.end_time)}`, `SUMMARY:${text(m.title)}`,
  `DESCRIPTION:${text([m.project_name, m.agenda].filter(Boolean).join('\n\n'))}`, ...(m.location ? [`LOCATION:${text(m.location)}`] : [])]);
const calendar = (lines) => `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IPM Platform//EN', 'X-WR-CALNAME:IPM Platform', ...lines, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;

module.exports = { text, event, meetingEvent, calendar };
