// Date e orari sempre nel fuso di Roma, uguali su telefono, Mac e server.
export const TZ = 'Europe/Rome';
export const RESET_TIME = '15:00'; // domenica: si tolgono le spunte

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
});

// day: 0 = lunedì … 6 = domenica
export function romeParts(date = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour}:${p.minute}`, day };
}

export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dayIndex(iso) {
  return (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7;
}

export function mondayOf(iso) {
  return addDays(iso, -dayIndex(iso));
}

// La domenica (YYYY-MM-DD) dell'ultimo azzeramento delle spunte.
export function periodStart(date = new Date()) {
  const r = romeParts(date);
  if (r.day === 6 && r.hhmm >= RESET_TIME) return r.date;
  return addDays(r.date, -(r.day + 1));
}
