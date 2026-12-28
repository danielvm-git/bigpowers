const formatters = new Map();

function formatter(zone) {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    }));
  }
  return formatters.get(zone);
}

/** The wall-clock time in `zone` at a UTC instant, as `YYYY-MM-DDTHH:MM`. */
export function toLocal(instantMs, zone) {
  const p = Object.fromEntries(
    formatter(zone).formatToParts(instantMs).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
