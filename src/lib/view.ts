// Everything a page needs to know about the league "right now" (Canary time), computed once per request.
import type { Field, Group, League, Match, Round } from "./data";

export const TZ = "Atlantic/Canary";
export const OFFICIAL_URL = "https://tusligascanarias.mygol.es/tournaments/97?tab=calendar&stage=0";
export const TEAM_COOKIE = "liga97_team";
export const GROUP_COOKIE = "liga97_group";

/* ---------------- time (always Canary local) ---------------- */

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function localParts(at: Date): { date: string; time: string } {
  const p = Object.fromEntries(partsFmt.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
function utcDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function daysBetween(a: string, b: string): number {
  return Math.round((utcDate(b).getTime() - utcDate(a).getTime()) / 86400000);
}
const fmtWeekday = new Intl.DateTimeFormat("es-ES", { weekday: "long", timeZone: "UTC" });
const fmtWeekdayShort = new Intl.DateTimeFormat("es-ES", { weekday: "short", timeZone: "UTC" });
const fmtDayMonth = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtDayMonthLong = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const shortMonth = (iso: string) => fmtDayMonth.format(utcDate(iso)).replace(".", "");
const weekday = (iso: string) => fmtWeekday.format(utcDate(iso));
const weekdayShort = (iso: string) => fmtWeekdayShort.format(utcDate(iso)).replace(".", "");
// Non-breaking space: the number never ends a line apart from its noun.
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// "Sábado 19 dic" · long: "Sábado 19 de diciembre" · short: "Sáb 19 dic"
export function dayLabel(iso: string, { long = false, short = false } = {}): string {
  if (short) return `${cap(weekdayShort(iso))} ${shortMonth(iso)}`;
  return `${cap(weekday(iso))} ${long ? fmtDayMonthLong.format(utcDate(iso)) : shortMonth(iso)}`;
}
export function rangeLabel(dates: string[]): string {
  if (!dates.length) return "Fechas por confirmar";
  const a = dates[0];
  const b = dates[dates.length - 1];
  if (a === b) return dayLabel(a);
  const da = utcDate(a);
  const db = utcDate(b);
  if (da.getUTCMonth() === db.getUTCMonth()) return `${da.getUTCDate()}–${db.getUTCDate()} ${shortMonth(b).split(" ")[1]}`;
  return `${shortMonth(a)} – ${shortMonth(b)}`;
}
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const byKickoff = (a: Match, b: Match) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`);

// "El Batán 1" and "El Batán 2" are two pitches of one venue.
export function venueName(field: Field): string {
  return field.name.replace(/\s+(F7|F11|\d+)$/i, "").replace(/\s+\d+$/, "");
}
export function mapsUrl(field: Field): string {
  const q = `Campo de fútbol ${venueName(field)}, ${field.area || "Las Palmas de Gran Canaria"}, Gran Canaria`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export type RoundState = "done" | "dated" | "tbd";

export interface View {
  league: League;
  stale: boolean;
  mine: number | null;
  now: { date: string; time: string };
  relDay(iso: string): "Hoy" | "Mañana" | "Ayer" | null;
  countdown(iso: string): string | null;
  isPast(m: Match): boolean;
  isLive(m: Match): boolean;
  allMatches(): Match[];
  match(id: number): Match | undefined;
  roundDates(round: Round, group?: number): string[];
  currentRound(): number;
  roundState(r: Round): RoundState;
  teamMatches(id: number): Match[];
  nextMatchFor(id: number): Match | undefined;
  restRounds(id: number): number[];
  restInCurrent(id: number, next: Match | undefined): { n: number; text: string } | null;
  group(id: number): Group | undefined;
  venueFields(field: Field): Field[];
  field(id: number | null): Field | null;
  teamName(id: number): string;
  teamShort(id: number): string;
  dataAge(): string;
  // Today's kickoff/end minutes ("HH:MM"), so an open tab knows when "Ahora"/"Jugado" change.
  boundaries(): string[];
}

export function makeView(league: League, stale: boolean, mine: number | null, at = new Date()): View {
  const now = localParts(at);
  const matches = league.rounds.flatMap((r) => r.matches);
  const byId = new Map(matches.map((m) => [m.id, m]));
  if (mine != null && !league.teams[mine]) mine = null;

  const isPast = (m: Match) => {
    if (m.played) return true;
    if (!m.date) return false;
    if (m.date < now.date) return true;
    if (m.date > now.date) return false;
    if (!m.time) return false;
    return minutes(now.time) >= minutes(m.time) + (m.duration || 60);
  };
  const isLive = (m: Match) => {
    if (!m.date || !m.time || m.played || m.date !== now.date) return false;
    const t = minutes(now.time);
    return t >= minutes(m.time) && t < minutes(m.time) + (m.duration || 60);
  };
  const relDay = (iso: string) => {
    const diff = daysBetween(now.date, iso);
    if (diff === 0) return "Hoy" as const;
    if (diff === 1) return "Mañana" as const;
    if (diff === -1) return "Ayer" as const;
    return null;
  };
  const roundDates = (round: Round, group = 0) => {
    const set = new Set<string>();
    for (const m of round.matches) if (m.date && (!group || m.group === group)) set.add(m.date);
    return [...set].sort();
  };
  let cur: number | null = null;
  const currentRound = () => {
    if (cur != null) return cur;
    // The round with the earliest upcoming dated match…
    let best: { key: string; n: number } | null = null;
    for (const r of league.rounds)
      for (const m of r.matches)
        if (m.date && !isPast(m)) {
          const key = `${m.date}T${m.time ?? "00:00"}`;
          if (!best || key < best.key) best = { key, n: r.n };
        }
    // …else the first round still to be played (times not published yet), else the last one.
    cur =
      best?.n ??
      league.rounds.find((r) => r.matches.some((m) => !isPast(m)))?.n ??
      league.rounds[league.rounds.length - 1]?.n ??
      1;
    return cur;
  };
  const teamMatches = (id: number) => matches.filter((m) => m.home === id || m.away === id);
  const nextMatchFor = (id: number) =>
    teamMatches(id)
      .filter((m) => m.date && !isPast(m))
      .sort(byKickoff)[0];

  const view: View = {
    league,
    stale,
    mine,
    now,
    relDay,
    countdown(iso) {
      const diff = daysBetween(now.date, iso);
      if (diff === 0) return "Hoy";
      if (diff === 1) return "Mañana";
      if (diff > 1 && diff < 14) return `En ${diff} días`;
      if (diff >= 14) return `En ${Math.round(diff / 7)} semanas`;
      return null;
    },
    isPast,
    isLive,
    allMatches: () => matches,
    match: (id) => byId.get(id),
    roundDates,
    currentRound,
    roundState(r) {
      if (r.matches.length && r.matches.every(isPast)) return "done";
      if (r.matches.some((m) => m.date)) return "dated";
      return "tbd";
    },
    teamMatches,
    nextMatchFor,
    restRounds: (id) => league.rounds.filter((r) => r.rests.some((x) => x.team === id)).map((r) => r.n),
    // Resting in the current round (one group-B team every week): say so instead of "no match".
    restInCurrent(id, next) {
      if (!league.rounds.length) return null;
      const c = league.rounds.find((r) => r.n === currentRound());
      if (!c?.rests.some((x) => x.team === id) || (next && next.round === c.n)) return null;
      const d = roundDates(c);
      return { n: c.n, text: `Descansa en la Jornada ${c.n}${d.length ? ` (${rangeLabel(d)})` : ""}` };
    },
    group: (id) => league.groups.find((g) => g.id === id),
    venueFields(field) {
      const name = venueName(field);
      return Object.values(league.fields)
        .filter((f) => venueName(f) === name)
        .sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
    },
    field: (id) => (id ? (league.fields[id] ?? null) : null),
    teamName: (id) => league.teams[id]?.name ?? "Por definir",
    teamShort: (id) => league.teams[id]?.short ?? "Por definir",
    // The backup copy can be up to 30 days old, so past a day give the date.
    dataAge() {
      const fetched = new Date(league.fetchedAt);
      const mins = Math.max(0, Math.round((at.getTime() - fetched.getTime()) / 60000));
      if (mins < 1) return "hace un momento";
      if (mins < 60) return mins === 1 ? "hace 1 minuto" : `hace ${mins} minutos`;
      const h = Math.round(mins / 60);
      if (h < 24) return h === 1 ? "hace 1 hora" : `hace ${h} horas`;
      const loc = localParts(fetched);
      return `el ${dayLabel(loc.date, { short: true }).toLowerCase()} a las ${loc.time}`;
    },
    boundaries() {
      const out = new Set<string>();
      for (const m of matches) {
        if (m.date !== now.date || !m.time || m.played) continue;
        const start = minutes(m.time);
        const end = start + (m.duration || 60);
        for (const t of [start, end]) {
          if (t > minutes(now.time) && t < 24 * 60) out.add(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
        }
      }
      return [...out].sort();
    },
  };
  return view;
}
