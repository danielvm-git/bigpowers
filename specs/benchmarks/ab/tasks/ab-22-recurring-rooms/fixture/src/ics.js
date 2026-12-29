const stamp = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const escape = (text) => String(text).replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');

/** Entries returned by `list`, as an iCalendar file. */
export function toIcs(entries) {
  const events = entries.flatMap((e) => [
    'BEGIN:VEVENT',
    `UID:${e.id}-${stamp(e.start)}@rooms`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(e.end)}`,
    `SUMMARY:${escape(e.title)}`,
    'END:VEVENT',
  ]);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR', ''].join('\r\n');
}
