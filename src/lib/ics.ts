import type { League, Match } from "./data";

const TZ = "Atlantic/Canary";
// Stable UID domain: calendar apps de-duplicate events by UID, so it must not follow the request host.
const UID_DOMAIN = "liga-minis.jorgemastana.workers.dev";

/* ---------- iCalendar ---------- */

function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// RFC 5545 lines must be folded at 75 octets.
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curLen = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    if (curLen + len > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      curLen = 0;
    }
    cur += ch;
    curLen += len;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Atlantic/Canary",
  "BEGIN:STANDARD",
  "DTSTART:19701025T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0000",
  "TZNAME:WET",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:19700329T010000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "TZOFFSETFROM:+0000",
  "TZOFFSETTO:+0100",
  "TZNAME:WEST",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
];

function stamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// Local wall-clock arithmetic (no zone maths needed): a 23:30 kick-off ends 00:30 the next day.
function addMinutes(date: string, time: string, minutes: number): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, m] = time.split(":").map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, m + minutes));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}T${p(t.getUTCHours())}${p(t.getUTCMinutes())}00`;
}

export function matchEvent(league: League, m: Match, origin: string, now: Date): string[] {
  if (!m.date || !m.time) return [];
  const home = league.teams[m.home]?.name ?? "Local";
  const away = league.teams[m.away]?.name ?? "Visitante";
  const field = m.field ? league.fields[m.field] : null;
  const location = field ? [field.name, field.area, "Gran Canaria"].filter(Boolean).join(", ") : "";
  const desc = [`Jornada ${m.round} · ${league.category}`, `${origin}/partido/${m.id}`].join("\n");
  return [
    "BEGIN:VEVENT",
    `UID:partido-${m.id}@${UID_DOMAIN}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART;TZID=${TZ}:${addMinutes(m.date, m.time, 0)}`,
    `DTEND;TZID=${TZ}:${addMinutes(m.date, m.time, m.duration || 60)}`,
    `SUMMARY:${icsEscape(`⚽ ${home} – ${away}`)}`,
    ...(location ? [`LOCATION:${icsEscape(location)}`] : []),
    `DESCRIPTION:${icsEscape(desc)}`,
    `URL:${origin}/partido/${m.id}`,
    "END:VEVENT",
  ];
}

export function calendar(name: string, events: string[][]): Response {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//liga-minis//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(name)}`,
    `X-WR-TIMEZONE:${TZ}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
    ...VTIMEZONE,
    ...events.flat(),
    "END:VCALENDAR",
  ];
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "public, max-age=900",
    },
  });
}

