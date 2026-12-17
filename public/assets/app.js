// Liga Miniprebenjamín Escuela — client. No framework: routes render HTML strings into <main>.

const TZ = "Atlantic/Canary";
const OFFICIAL_URL = "https://tusligascanarias.mygol.es/tournaments/97?tab=calendar&stage=0";
const STORE_TEAM = "liga97:team";
const STORE_GROUP = "liga97:group";
const REFRESH_MS = 5 * 60 * 1000;

/* ---------------- state ---------------- */

let league = null;
let stale = false;
let loadedAt = Date.now();
const byId = { matches: new Map() };

function hydrate(payload) {
  league = payload.league;
  stale = !!payload.stale;
  loadedAt = Date.now();
  byId.matches.clear();
  for (const r of league.rounds) for (const m of r.matches) byId.matches.set(m.id, m);
}

const store = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* private mode: preference just won't persist */
    }
  },
};

function myTeam() {
  const id = Number(store.get(STORE_TEAM));
  return league && league.teams[id] ? id : null;
}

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
function nowLocal(at = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
function utcDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function daysBetween(a, b) {
  return Math.round((utcDate(b) - utcDate(a)) / 86400000);
}
const fmtWeekday = new Intl.DateTimeFormat("es-ES", { weekday: "long", timeZone: "UTC" });
const fmtWeekdayShort = new Intl.DateTimeFormat("es-ES", { weekday: "short", timeZone: "UTC" });
const fmtDayMonth = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtDayMonthLong = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const shortMonth = (iso) => fmtDayMonth.format(utcDate(iso)).replace(".", "");
const weekday = (iso) => fmtWeekday.format(utcDate(iso));
const weekdayShort = (iso) => fmtWeekdayShort.format(utcDate(iso)).replace(".", "");
// Non-breaking space: the number never ends a line apart from its noun.
const plural = (n, one, many) => `${n}\u00a0${n === 1 ? one : many}`;

function relDay(iso) {
  const diff = daysBetween(nowLocal().date, iso);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Mañana";
  if (diff === -1) return "Ayer";
  return null;
}
// "Sábado 19 dic" · long: "Sábado 19 de diciembre" · short: "Sáb 19 dic"
function dayLabel(iso, { long = false, short = false } = {}) {
  if (short) return `${cap(weekdayShort(iso))} ${shortMonth(iso)}`;
  return `${cap(weekday(iso))} ${long ? fmtDayMonthLong.format(utcDate(iso)) : shortMonth(iso)}`;
}
function countdown(iso) {
  const diff = daysBetween(nowLocal().date, iso);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Mañana";
  if (diff > 1 && diff < 14) return `En ${diff} días`;
  if (diff >= 14) return `En ${Math.round(diff / 7)} semanas`;
  return null;
}
function rangeLabel(dates) {
  if (!dates.length) return "Fechas por confirmar";
  const a = dates[0];
  const b = dates[dates.length - 1];
  if (a === b) return dayLabel(a);
  const da = utcDate(a);
  const db = utcDate(b);
  if (da.getUTCMonth() === db.getUTCMonth()) return `${da.getUTCDate()}–${db.getUTCDate()} ${shortMonth(b).split(" ")[1]}`;
  return `${shortMonth(a)} – ${shortMonth(b)}`;
}

/* ---------------- derived data ---------------- */

const minutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
// Past = closed by the league, or its slot is over. Escuela matches have no score, so a past
// match the league never closed still counts as played.
function isPast(m) {
  if (m.played) return true;
  if (!m.date) return false;
  const now = nowLocal();
  if (m.date < now.date) return true;
  if (m.date > now.date) return false;
  if (!m.time) return false;
  return minutes(now.time) >= minutes(m.time) + (m.duration || 60);
}
function isLive(m) {
  if (!m.date || !m.time || m.played) return false;
  const now = nowLocal();
  if (m.date !== now.date) return false;
  const t = minutes(now.time);
  return t >= minutes(m.time) && t < minutes(m.time) + (m.duration || 60);
}
const byKickoff = (a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`);
function allMatches() {
  return league.rounds.flatMap((r) => r.matches);
}
function roundDates(round, group) {
  const set = new Set();
  for (const m of round.matches) if (m.date && (!group || m.group === group)) set.add(m.date);
  return [...set].sort();
}
function currentRound() {
  // The round with the earliest upcoming dated match…
  let best = null;
  for (const r of league.rounds) {
    for (const m of r.matches) {
      if (m.date && !isPast(m)) {
        const key = `${m.date}T${m.time ?? "00:00"}`;
        if (!best || key < best.key) best = { key, n: r.n };
      }
    }
  }
  if (best) return best.n;
  // …else the first round still to be played (its times are not published yet)…
  const next = league.rounds.find((r) => r.matches.some((m) => !isPast(m)));
  if (next) return next.n;
  // …else the season is over.
  return league.rounds[league.rounds.length - 1].n;
}
function roundState(r) {
  const ms = r.matches;
  if (ms.length && ms.every(isPast)) return "done";
  if (ms.some((m) => m.date)) return "dated";
  return "tbd";
}
function teamMatches(id) {
  return allMatches().filter((m) => m.home === id || m.away === id);
}
function nextMatchFor(id) {
  return teamMatches(id)
    .filter((m) => m.date && !isPast(m))
    .sort(byKickoff)[0];
}
function restRound(id) {
  return league.rounds.filter((r) => r.rests.some((x) => x.team === id)).map((r) => r.n);
}
function groupOf(id) {
  return league.groups.find((g) => g.id === id);
}
// "El Batán 1" and "El Batán 2" are two pitches of one venue.
function venueName(field) {
  return field.name.replace(/\s+(F7|F11|\d+)$/i, "").replace(/\s+\d+$/, "");
}
function venueFields(field) {
  const name = venueName(field);
  return Object.values(league.fields)
    .filter((f) => venueName(f) === name)
    .sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
}
function mapsUrl(field) {
  const q = `Campo de fútbol ${venueName(field)}, ${field.area || "Las Palmas de Gran Canaria"}, Gran Canaria`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
const teamName = (id) => league.teams[id]?.name ?? "Por definir";
const teamShort = (id) => league.teams[id]?.short ?? "Por definir";

/* ---------------- html helpers ---------------- */

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const ICONS = {
  home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  shield: '<path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>',
  apple:
    '<path d="M15.5 4.5c-.9.1-2 .7-2.6 1.4-.6.7-1 1.6-.9 2.5 1 .1 2-.5 2.6-1.2.6-.8 1-1.7.9-2.7zM18.6 15.6c-.5 1.1-.7 1.6-1.3 2.6-.9 1.3-2.1 3-3.6 3-1.3 0-1.7-.9-3.5-.9s-2.2.9-3.5.9c-1.5 0-2.6-1.5-3.5-2.8-2.4-3.7-2.7-8-1.2-10.3 1.1-1.6 2.7-2.6 4.3-2.6s2.6.9 3.9.9 2.1-.9 3.9-.9c1.4 0 2.9.8 3.9 2.1-3.4 1.9-2.9 6.8.6 8z"/>',
  google: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8 9.5h8M8 13h5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  share: '<path d="M12 15V4m0 0L8 8m4-4 4 4M6 12v6.5A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5V12"/>',
  swap: '<path d="M7 7h11m0 0-3.5-3.5M18 7l-3.5 3.5M17 17H6m0 0 3.5 3.5M6 17l3.5-3.5"/>',
  route: '<path d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/><path d="M8 17h7.5a3 3 0 0 0 0-6h-7a3 3 0 0 1 0-6H16"/>',
};
function icon(name, extra = "") {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICONS[name]}</svg>`;
}

// The initials sit under the logo, so a crest still loading (or broken) reads as the team, not a blank tile.
function crest(id, size = "", { eager = false } = {}) {
  const t = league.teams[id];
  if (!t) return `<span class="crest ${size}" aria-hidden="true">?</span>`;
  const px = { sm: 22, "": 28, lg: 56, xl: 72 }[size] ?? 28;
  const img = t.logo
    ? `<img src="/logo/${t.id}" alt="" width="${px}" height="${px}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" />`
    : "";
  return `<span class="crest ${size}" aria-hidden="true">${esc(t.initials)}${img}</span>`;
}

document.addEventListener(
  "load",
  (e) => {
    if (e.target instanceof HTMLImageElement) e.target.closest(".crest")?.setAttribute("data-loaded", "");
  },
  true,
);
// Broken logo → initials (crest) or the shield (brand), without inline handlers.
function brokenImage(img) {
  if (img.closest(".brand-logo")) img.closest(".brand-logo").innerHTML = icon("shield");
  else if (img.closest(".crest")) img.remove();
}
document.addEventListener("error", (e) => e.target instanceof HTMLImageElement && brokenImage(e.target), true);

/* ---------------- components ---------------- */

function timeCell(m, { showRound = false } = {}) {
  if (isPast(m)) {
    return `<div class="match-time"><strong>${esc(m.time ?? "—")}</strong><span class="played">${icon("check")}Jugado</span></div>`;
  }
  if (!m.date) return `<div class="match-time"><span class="tbd">${showRound ? `J${m.round}` : "Sin<br />fecha"}</span></div>`;
  if (!m.time) return `<div class="match-time"><span class="tbd">Sin<br />hora</span></div>`;
  if (isLive(m)) return `<div class="match-time"><strong>${esc(m.time)}</strong><span class="chip accent">Ahora</span></div>`;
  return `<div class="match-time"><strong>${esc(m.time)}</strong></div>`;
}

function teamLine(id, mine) {
  return `<span class="team-line${id === mine ? " mine" : ""}">${crest(id, "sm")}<span class="name">${esc(teamName(id))}</span></span>`;
}

// Screen readers get the whole row as one sentence: teams, when, where, status.
function matchLabel(m, { showDate }) {
  const field = m.field ? league.fields[m.field] : null;
  return [
    `${teamName(m.home)} contra ${teamName(m.away)}`,
    showDate ? (m.date ? dayLabel(m.date, { long: true }) : `jornada ${m.round}, fecha por confirmar`) : "",
    m.time ? `a las ${m.time}` : m.date ? "hora por confirmar" : "",
    field ? `en ${field.name}` : "campo por confirmar",
    isPast(m) ? "jugado" : isLive(m) ? "jugándose ahora" : "",
  ]
    .filter(Boolean)
    .join(", ");
}

function matchRow(m, { showGroup = false, showDate = false } = {}) {
  const mine = myTeam();
  const isMine = mine && (m.home === mine || m.away === mine);
  const field = m.field ? league.fields[m.field] : null;
  const g = groupOf(m.group);
  const meta = [];
  if (showDate) meta.push(`<span>${m.date ? esc(dayLabel(m.date)) : "Fecha por confirmar"}</span>`);
  else meta.push(`${icon("pin")}<span class="field-name">${field ? esc(field.name) : "Campo por confirmar"}</span>`);
  if (showDate && field) meta.push(`<span class="field-name">· ${esc(field.name)}</span>`);
  const classes = ["match", isMine ? "is-mine" : "", isPast(m) ? "is-past" : ""].filter(Boolean).join(" ");
  return `<a class="${classes}" href="/partido/${m.id}" aria-label="${esc(matchLabel(m, { showDate }))}">
    ${timeCell(m, { showRound: showDate })}
    <div class="match-teams">
      ${teamLine(m.home, mine)}
      ${teamLine(m.away, mine)}
      <div class="match-meta">${meta.join("")}</div>
    </div>
    <div class="match-side">
      ${showGroup && g ? `<span class="chip">${esc(g.letter)}</span>` : ""}
      ${icon("chev", 'class="chev"')}
    </div>
  </a>`;
}

// desc: newest day first and, inside each day, latest kickoff first ("Ya jugados").
function matchesByDay(matches, { level = 3, desc = false, ...opts } = {}) {
  const dated = new Map();
  const undated = [];
  for (const m of matches) {
    if (m.date) {
      if (!dated.has(m.date)) dated.set(m.date, []);
      dated.get(m.date).push(m);
    } else undated.push(m);
  }
  const h = `h${level}`;
  const blocks = [];
  const dir = desc ? -1 : 1;
  for (const [date, ms] of [...dated.entries()].sort((a, b) => dir * a[0].localeCompare(b[0]))) {
    ms.sort((a, b) => dir * byKickoff(a, b));
    const rel = relDay(date);
    blocks.push(`<section class="day">
      <${h} class="day-head">${esc(dayLabel(date, { long: true }))}${rel ? ` <span class="chip ${rel === "Hoy" ? "accent" : ""}">${rel}</span>` : ""}</${h}>
      <div class="list">${ms.map((m) => matchRow(m, opts)).join("")}</div>
    </section>`);
  }
  if (undated.length) {
    blocks.push(`<section class="day">
      <${h} class="day-head">Fecha por confirmar</${h}>
      <div class="list">${undated.map((m) => matchRow(m, opts)).join("")}</div>
    </section>`);
  }
  return blocks.join("");
}

// How old the data is. The worker may serve a backup up to 30 days old, so past a day give the date.
function dataAge() {
  const at = new Date(league.fetchedAt);
  const mins = Math.max(0, Math.round((Date.now() - at.getTime()) / 60000));
  if (mins < 1) return "hace un momento";
  if (mins < 60) return mins === 1 ? "hace 1 minuto" : `hace ${mins} minutos`;
  const h = Math.round(mins / 60);
  if (h < 24) return h === 1 ? "hace 1 hora" : `hace ${h} horas`;
  const loc = nowLocal(at);
  return `el ${dayLabel(loc.date, { short: true }).toLowerCase()} a las ${loc.time}`;
}

function footer() {
  const ago = dataAge();
  return `<footer class="foot">
    <p>Datos de la <a href="${OFFICIAL_URL}" target="_blank" rel="noopener">web oficial de la liga</a>, actualizados ${ago}.</p>
    <p>Web no oficial, hecha por familias para consultar el calendario más fácil.</p>
  </footer>`;
}

function staleBanner() {
  if (!stale) return "";
  return `<div class="banner" role="status">${icon("bell")}<span>La web oficial no responde. Datos guardados ${esc(dataAge())}; puede faltar algún cambio reciente.</span></div>`;
}

const noRounds = () =>
  `<div class="card empty"><strong>Calendario aún no publicado</strong><span>La liga todavía no ha publicado las jornadas.</span></div>`;

/* ---------------- views ---------------- */

function viewHome() {
  const mine = myTeam();
  const parts = [staleBanner(), `<h1 class="sr-only" tabindex="-1">Liga Miniprebenjamín Escuela</h1>`];

  if (!mine || state.picking) {
    parts.push(`<section class="card picker" aria-labelledby="pick-title">${pickerHtml(mine)}</section>`);
  } else {
    parts.push(myTeamBlock(mine));
  }

  if (!league.rounds.length) {
    parts.push(`<div class="section">${noRounds()}</div>`, footer());
    return { title: null, html: parts.join("") };
  }

  const n = currentRound();
  const round = league.rounds.find((r) => r.n === n);
  // With a team chosen, the rest of the round is only its group, minus the match already in the hero.
  const myGroup = mine && !state.picking ? league.teams[mine].group : 0;
  const hero = mine ? nextMatchFor(mine) : null;
  const pool = round.matches.filter((m) => (!myGroup || m.group === myGroup) && m !== hero);
  const dated = pool.filter((m) => m.date);
  const undated = pool.length - dated.length;
  const g = groupOf(myGroup);

  if (pool.length) {
    parts.push(`<section class="section" aria-labelledby="round-title">
      <div class="section-head">
        <h2 id="round-title">${myGroup ? `Resto del ${esc(g?.name ?? "grupo")}` : `Jornada ${n}`}</h2>
        <a class="link" href="/calendario/${n}">Ver jornada</a>
      </div>
      <p class="section-note">${myGroup ? `Jornada ${n} · ` : ""}${esc(rangeLabel(roundDates(round, myGroup)))}${myGroup ? "" : " · los dos grupos"}</p>
      ${matchesByDay(dated, { showGroup: !myGroup, level: 3 })}
      ${
        undated
          ? `<p class="section-note"${dated.length ? ' style="margin-top:12px"' : ""}>${plural(undated, "partido", "partidos")} de esta jornada aún sin fecha. <a class="link" href="/calendario/${n}">Ver todos</a></p>`
          : ""
      }
    </section>`);
  }
  parts.push(footer());
  return { title: null, html: parts.join("") };
}

function pickerHtml(mine) {
  const groups = league.groups
    .map(
      (g) => `<div class="picker-group">
      <h3>${esc(g.name)}</h3>
      <div class="picker-grid">
        ${g.teams
          .map(
            (id) =>
              `<button class="pick" type="button" data-pick="${id}" aria-pressed="${id === mine}">${crest(id)}<span class="name">${esc(league.teams[id].name)}</span></button>`,
          )
          .join("")}
      </div>
    </div>`,
    )
    .join("");
  return `<div class="picker-intro">
      <h2 id="pick-title" tabindex="-1">¿Cuál es tu equipo?</h2>
      <p>Te enseñamos primero sus partidos. Se guarda solo en este dispositivo.</p>
    </div>
    ${groups}
    ${mine ? `<div class="btn-row" style="margin-top:14px"><button class="btn ghost" type="button" data-cancel-pick>Cancelar</button></div>` : ""}`;
}

// Resting in the current round (one group-B team every week): say so instead of "no match".
// Returns { n, text: "Descansa en la Jornada 7 (19–20 dic)" } or null.
function restInCurrent(id, next) {
  if (!league.rounds.length) return null;
  const cur = league.rounds.find((r) => r.n === currentRound());
  if (!cur?.rests.some((x) => x.team === id) || (next && next.round === cur.n)) return null;
  const d = roundDates(cur);
  return { n: cur.n, text: `Descansa en la Jornada ${cur.n}${d.length ? ` (${rangeLabel(d)})` : ""}` };
}

function myTeamBlock(id) {
  const t = league.teams[id];
  const next = nextMatchFor(id);
  const all = teamMatches(id);
  const upcoming = all
    .filter((m) => m.date && !isPast(m) && m !== next)
    .sort(byKickoff)
    .slice(0, 3);
  const pending = all.filter((m) => !m.date).length;

  const rest = restInCurrent(id, next);
  const restNote = rest ? `<p class="rest-note">${icon("calendar")}<span>${esc(rest.text)}.</span></p>` : "";

  let body;
  if (next) body = heroBody(next, id, { linkMatch: true, subscribe: id, eyebrow: "Próximo" });
  else if (all.length && all.every(isPast))
    body = `<div class="hero-empty"><strong>Temporada terminada</strong><span>Ya se jugaron todos sus partidos.</span></div>`;
  else
    body = `<div class="hero-empty"><strong>Próximo partido sin fecha</strong><span>La liga todavía no ha publicado el horario.</span></div>`;

  return `<section aria-labelledby="mine-title">
    <article class="card hero">
      <div class="mine-row">
        ${crest(id, "", { eager: true })}
        <a class="who" id="mine-title" href="/equipo/${id}">${esc(t.name)}</a>
        <button class="btn sm ghost change" type="button" data-change-team aria-label="Cambiar de equipo">${icon("swap")}<span>Cambiar</span></button>
      </div>
      ${restNote}
      ${body}
    </article>
    ${
      upcoming.length
        ? `<div class="section">
        <div class="section-head"><h2>Después</h2><a class="link" href="/equipo/${id}">Calendario completo</a></div>
        <div class="list">${upcoming.map((m) => fixtureRow(m, id)).join("")}</div>
      </div>`
        : ""
    }
    ${
      pending
        ? `<p class="section-note pending">${upcoming.length ? "Y " : ""}${plural(pending, "partido", "partidos")} ${upcoming.length ? "más " : ""}aún sin fecha. <a class="link" href="/equipo/${id}">Ver su calendario</a></p>`
        : ""
    }
  </section>`;
}

// When / who / where / actions for one match. Used by home (my team), team page and match page.
// linkMatch: the teams open the match page (home, team page) instead of each team (match page).
// subscribe: team id for the "Añadir al calendario" sheet (home only; the team page has it in its header).
function heroBody(m, mine, { heading = "h2", linkMatch = false, subscribe = null, eyebrow = null } = {}) {
  const field = m.field ? league.fields[m.field] : null;
  const g = groupOf(m.group);
  const live = isLive(m);
  const past = isPast(m);
  const rel = m.date ? relDay(m.date) : null;
  const cd = m.date && !past && !live ? countdown(m.date) : null;

  let chip = "";
  if (live) chip = `<span class="chip accent">Jugándose ahora</span>`;
  else if (past) chip = `<span class="chip accent">${icon("check", 'style="width:12px;height:12px"')}Jugado</span>`;
  else if (cd && cd !== rel) chip = `<span class="chip sun">${esc(cd)}</span>`;

  const day = !m.date
    ? "Fecha por confirmar"
    : rel && !past
      ? `${rel} · ${dayLabel(m.date, { short: true }).toLowerCase()}`
      : dayLabel(m.date, { long: true });
  const srTeams = `<span class="sr-only">${esc(teamName(m.home))} contra ${esc(teamName(m.away))}, </span>`;
  const when = `<${heading} class="hero-when" ${heading === "h1" ? 'tabindex="-1"' : ""}>${heading === "h1" ? srTeams : ""}<span class="hero-day">${esc(day)}</span>${
    m.date ? `<span class="hero-time num${m.time ? "" : " tbd"}">${m.time ? esc(m.time) : "Hora por confirmar"}</span>` : ""
  }</${heading}>`;

  const side = (id, role) => {
    const inner = `${crest(id, "xl", { eager: true })}<span class="name">${esc(teamName(id))}</span><span class="role">${role}</span>`;
    return linkMatch
      ? `<div class="versus-team${id === mine ? " mine" : ""}">${inner}</div>`
      : `<a class="versus-team${id === mine ? " mine" : ""}" href="/equipo/${id}">${inner}</a>`;
  };
  const versusInner = `${side(m.home, "Local")}<span class="versus-vs">VS</span>${side(m.away, "Visitante")}`;
  const versus = linkMatch
    ? `<a class="versus" href="/partido/${m.id}" aria-label="Ver el partido ${esc(teamName(m.home))} contra ${esc(teamName(m.away))}">${versusInner}</a>`
    : `<div class="versus">${versusInner}</div>`;

  const place = field
    ? `<a class="place" href="/campo/${field.id}">${icon("pin")}<div><strong>${esc(field.name)}</strong>${
        field.area ? `<span>${esc(field.area)}</span>` : ""
      }</div>${icon("chev", 'class="chev"')}</a>`
    : `<div class="place">${icon("pin")}<div><strong>Campo por confirmar</strong><span>Se publica junto con el horario.</span></div></div>`;

  const actions = [];
  if (field && !past) actions.push(`<a class="btn primary" href="${mapsUrl(field)}" target="_blank" rel="noopener">${icon("route")}Cómo llegar</a>`);
  if (subscribe) actions.push(`<button class="btn" type="button" data-subscribe="${subscribe}">${icon("calendar")}Añadir al calendario</button>`);
  else if (!linkMatch && m.date && m.time && !past) actions.push(`<a class="btn" href="/cal/partido/${m.id}.ics">${icon("calendar")}Guardar este partido</a>`);

  // Live: the chip says "Jugándose ahora", so the eyebrow shrinks to the round.
  return `<div class="hero-top">
      <span class="eyebrow">${live ? "" : `${esc(eyebrow ?? g?.name ?? "")} · `}J${m.round}</span>
      <div class="hero-tools">
        ${chip}
        <button class="icon-btn sm" type="button" data-share="${m.id}" aria-label="Compartir partido">${icon("share")}</button>
      </div>
    </div>
    ${when}
    ${versus}
    ${place}
    ${actions.length ? `<div class="btn-row">${actions.join("")}</div>` : ""}`;
}

function fixtureRow(m, teamId, { tbd = false } = {}) {
  const home = m.home === teamId;
  const opp = home ? m.away : m.home;
  const field = m.field ? league.fields[m.field] : null;
  const past = isPast(m);
  const when = m.date ? `${dayLabel(m.date)}${m.time ? ` · ${m.time}` : ""}` : tbd ? "Fecha por confirmar" : "";
  return `<a class="fixture${past ? " is-past" : ""}" href="/partido/${m.id}">
    <span class="j">J${m.round}</span>
    <div class="fx-main">
      <div class="opp">${crest(opp, "sm")}<span class="name">${esc(teamName(opp))}</span></div>
      ${when ? `<div class="when num">${esc(when)}</div>` : ""}
      ${field && !past ? `<div class="where">${icon("pin")}<span>${esc(field.name)}</span></div>` : ""}
    </div>
    <div class="side">
      <span class="chip ${home ? "accent" : ""}">${home ? "Casa" : "Fuera"}</span>
      ${past ? `<span class="played">${icon("check")}Jugado</span>` : ""}
    </div>
  </a>`;
}

const restRow = (n) => `<div class="fixture rest"><span class="j">J${n}</span><span>Descansa esta jornada</span><span></span></div>`;

function viewCalendar(n) {
  if (!league.rounds.length) return { title: "Calendario", html: `${staleBanner()}<h1 class="page-title" tabindex="-1">Calendario</h1>${noRounds()}${footer()}` };
  const cur = currentRound();
  if (n != null && !league.rounds.some((r) => r.n === n)) {
    // Out-of-range jornada in the URL: show the current one and fix the address.
    history.replaceState(history.state, "", `/calendario/${cur}`);
  }
  if (!n || !league.rounds.some((r) => r.n === n)) n = cur;
  const round = league.rounds.find((r) => r.n === n);
  const group = selectedGroup();
  const first = league.rounds[0].n;
  const last = league.rounds[league.rounds.length - 1].n;

  const strip = league.rounds
    .map((r) => {
      const d = roundDates(r);
      const st = roundState(r);
      const cls = [st === "done" ? "done" : "", r.n === cur ? "now" : ""].filter(Boolean).join(" ");
      return `<a href="/calendario/${r.n}" class="${cls}" ${r.n === n ? 'aria-current="page"' : ""} aria-label="Jornada ${r.n}${d.length ? `, ${rangeLabel(d)}` : ", sin fecha"}"><strong>${r.n}</strong><span>${d.length ? esc(shortMonth(d[0])) : "—"}</span></a>`;
    })
    .join("");

  const seg = [{ id: 0, label: "Todos" }, ...league.groups.map((g) => ({ id: g.id, label: g.name }))];
  const idx = Math.max(0, seg.findIndex((s) => s.id === group));

  const html = `${staleBanner()}
  <div class="round-bar">
    <div class="round-nav">
      <a class="icon-btn" href="/calendario/${n - 1}" aria-label="Jornada anterior" ${n <= first ? 'aria-disabled="true" tabindex="-1"' : ""}>${icon("back")}</a>
      <div class="round-title">
        <h1 tabindex="-1">Jornada ${n}</h1>
        <span>${roundSubtitle(round, group, cur)}</span>
      </div>
      <a class="icon-btn" href="/calendario/${n + 1}" aria-label="Jornada siguiente" ${n >= last ? 'aria-disabled="true" tabindex="-1"' : ""}>${icon("chev")}</a>
    </div>
    <nav class="strip" aria-label="Jornadas">${strip}</nav>
    <div class="filters">
      <div class="segmented" role="group" aria-label="Grupo" style="--n:${seg.length};--i:${idx}">
        <span class="thumb" aria-hidden="true"></span>
        ${seg.map((s) => `<button type="button" data-group="${s.id}" aria-pressed="${s.id === group}">${esc(s.label)}</button>`).join("")}
      </div>
    </div>
  </div>
  <div id="round-matches" data-round="${n}" style="margin-top:14px">${roundMatches(round, group)}</div>
  ${footer()}`;
  return { title: `Jornada ${n}`, html, after: afterCalendar };
}

function selectedGroup() {
  const pref = store.get(STORE_GROUP);
  return league.groups.some((g) => String(g.id) === pref) ? Number(pref) : 0;
}
function roundSubtitle(round, group, cur) {
  const next = round.n === cur && roundState(round) !== "done" ? " · próxima" : "";
  return `${esc(rangeLabel(roundDates(round, group)))}${next}`;
}
function roundMatches(round, group) {
  const matches = round.matches.filter((m) => !group || m.group === group);
  const rests = round.rests.filter((x) => !group || x.group === group);
  const restHtml = rests.length
    ? `<section class="day"><h2 class="day-head">Descansan</h2><div class="list">${rests
        .map((x) => `<a class="rest-line" href="/equipo/${x.team}">${crest(x.team, "sm")}<strong>${esc(teamName(x.team))}</strong></a>`)
        .join("")}</div></section>`
    : "";
  return `${matches.length ? matchesByDay(matches, { showGroup: !group, level: 2 }) : `<div class="card empty"><strong>Sin partidos</strong></div>`}${restHtml}`;
}

function afterCalendar(root, { initial }) {
  // Mouse wheel scrolls the round strip sideways (no horizontal wheel on most mice).
  const s = root.querySelector(".strip");
  s?.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || s.scrollWidth <= s.clientWidth) return;
      s.scrollLeft += e.deltaY;
      e.preventDefault();
    },
    { passive: false },
  );
  const active = root.querySelector('.strip a[aria-current="page"]');
  if (active) {
    const strip = active.parentElement;
    const target = active.offsetLeft - strip.clientWidth / 2 + active.clientWidth / 2;
    strip.scrollTo({ left: target, behavior: initial ? "instant" : "smooth" });
  }
}

// Group filter: only the list and subtitle change, so the segmented thumb slides and focus stays put.
function selectGroup(btn) {
  const seg = btn.closest(".segmented");
  const buttons = [...seg.querySelectorAll("button")];
  buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
  seg.style.setProperty("--i", String(buttons.indexOf(btn)));
  store.set(STORE_GROUP, btn.dataset.group === "0" ? null : btn.dataset.group);
  const box = main.querySelector("#round-matches");
  const round = league.rounds.find((r) => r.n === Number(box?.dataset.round));
  if (!round) return render({ keepScroll: true });
  const group = selectedGroup();
  box.innerHTML = roundMatches(round, group);
  main.querySelector(".round-title span").innerHTML = roundSubtitle(round, group, currentRound());
}

function viewTeams() {
  const mine = myTeam();
  const curN = league.rounds.length ? currentRound() : null;
  const curRests = new Set(league.rounds.find((r) => r.n === curN)?.rests.map((x) => x.team) ?? []);
  const html = `${staleBanner()}
  <header class="page-head">
    <h1 tabindex="-1">Equipos</h1>
    <p>${plural(Object.keys(league.teams).length, "equipo", "equipos")} en ${plural(league.groups.length, "grupo", "grupos")}. Toca uno para ver todo su calendario.</p>
  </header>
  ${league.groups
    .map(
      (g) => `<section class="section" aria-labelledby="g-${g.id}">
      <div class="section-head"><h2 id="g-${g.id}">${esc(g.name)}</h2><span class="chip">${plural(g.teams.length, "equipo", "equipos")}</span></div>
      <div class="list">
        ${g.teams
          .map((id) => {
            const t = league.teams[id];
            const next = nextMatchFor(id);
            let sub = `<span>${curRests.has(id) ? `Descansa en la Jornada ${curN}` : "Sin próximo partido con fecha"}</span>`;
            if (next) {
              const opp = next.home === id ? next.away : next.home;
              sub = `<span class="num">${esc(dayLabel(next.date, { short: true }))}${next.time ? ` · ${esc(next.time)}` : ""}</span><span>${next.home === id ? "vs" : "en casa de"} ${esc(teamShort(opp))}</span>`;
            }
            return `<a class="team-row${id === mine ? " is-mine" : ""}" href="/equipo/${id}">
              ${crest(id, "lg")}
              <div class="info"><strong>${esc(t.name)}${id === mine ? '<span class="sr-only"> (mi equipo)</span>' : ""}</strong>${sub}</div>
              ${icon("chev", 'class="chev"')}
            </a>`;
          })
          .join("")}
      </div>
    </section>`,
    )
    .join("")}
  ${footer()}`;
  return { title: "Equipos", html };
}

function viewTeam(id) {
  const t = league.teams[id];
  if (!t) return viewNotFound("Ese equipo no está en esta liga.");
  const mine = myTeam();
  const g = groupOf(t.group);
  const next = nextMatchFor(id);
  const rest = restInCurrent(id, next);
  // The current-round rest is said at the top, so it does not repeat under "Después".
  const rests = new Set(restRound(id).filter((n) => n !== rest?.n));

  // Rounds sorted into: dated & upcoming, not dated yet, already played.
  const soon = [];
  const undated = [];
  const played = [];
  for (const r of league.rounds) {
    const m = r.matches.find((x) => x.home === id || x.away === id);
    if (m) {
      if (m === next) continue;
      if (isPast(m)) played.push(fixtureRow(m, id));
      else if (m.date) soon.push(fixtureRow(m, id));
      else undated.push(soon.length || undated.length ? fixtureRow(m, id) : fixtureRow(m, id, { tbd: true }));
    } else if (rests.has(r.n)) {
      const st = roundState(r);
      (st === "done" ? played : st === "dated" ? soon : undated).push(restRow(r.n));
    }
  }
  // The first undated round is still "what comes next": keep it visible, fold the rest.
  if (undated.length && !soon.length) soon.push(undated.shift());
  // The fold counts matches only, like "N partidos aún sin fecha" on Inicio; rest rows ride along.
  const undatedMatches = undated.filter((row) => !row.startsWith('<div class="fixture rest"')).length;
  const fold = (title, rows, open = false) =>
    rows.length
      ? `<details class="fold section"${open ? " open" : ""}><summary><h2>${title}</h2>${icon("chev", 'class="chev"')}</summary><div class="list">${rows.join("")}</div></details>`
      : "";

  const html = `${staleBanner()}
  ${backLink("/equipos", "Equipos")}
  <header class="detail-head">
    <div class="title">
      ${crest(id, "xl", { eager: true })}
      <div style="min-width:0">
        <h1 tabindex="-1">${esc(t.name)}</h1>
        <div class="sub"><span class="chip">${esc(g?.name ?? "")}</span>${id === mine ? '<span class="chip sun">Mi equipo</span>' : ""}</div>
      </div>
    </div>
    <div class="btn-row">
      <button class="btn primary" type="button" data-subscribe="${id}">${icon("calendar")}Añadir al calendario</button>
      ${id === mine ? "" : `<button class="btn ghost" type="button" data-pick="${id}">${icon("star")}Es mi equipo</button>`}
    </div>
  </header>
  ${
    next
      ? `<article class="card hero section">${rest ? `<p class="rest-note">${icon("calendar")}<span>${esc(rest.text)}.</span></p>` : ""}${heroBody(next, mine, { linkMatch: true, eyebrow: "Próximo" })}</article>`
      : teamEmptyCard(id, rest)
  }
  ${soon.length ? `<section class="section"><div class="section-head"><h2>Después</h2></div><div class="list">${soon.join("")}</div></section>` : ""}
  ${fold(`Sin fecha todavía <span class="chip" aria-label="${plural(undatedMatches, "partido", "partidos")}">${undatedMatches}</span>`, undated)}
  ${fold(`Jugados <span class="chip">${played.length}</span>`, played)}
  ${footer()}`;
  return { title: t.name, html };
}

function teamEmptyCard(id, rest) {
  const all = teamMatches(id);
  if (all.every(isPast)) return `<div class="card empty section"><strong>Temporada terminada</strong><span>Ya se jugaron todos sus partidos.</span></div>`;
  if (rest) {
    const after = all.filter((m) => !isPast(m) && m.round > rest.n).sort((a, b) => a.round - b.round)[0];
    const then = after ? `Su siguiente partido, J${after.round}, aún no tiene fecha.` : "No le quedan más partidos esta temporada.";
    return `<div class="card empty section"><strong>${esc(rest.text)}</strong><span>${then}</span></div>`;
  }
  return `<div class="card empty section"><strong>Próximo partido sin fecha</strong><span>La liga todavía no ha publicado el horario.</span></div>`;
}

function viewMatch(id) {
  const m = byId.matches.get(id);
  if (!m) return viewNotFound("No encontramos ese partido.");
  const mine = myTeam();
  const round = league.rounds.find((r) => r.n === m.round);
  const meetings = allMatches()
    .filter((x) => x.id !== m.id && ((x.home === m.home && x.away === m.away) || (x.home === m.away && x.away === m.home)))
    .sort((a, b) => a.round - b.round);
  const others = round.matches.filter((x) => x.id !== m.id && x.group === m.group);

  const html = `${staleBanner()}
  ${backLink(`/calendario/${m.round}`, `Jornada ${m.round}`)}
  <article class="card hero">${heroBody(m, mine, { heading: "h1" })}</article>
  ${
    meetings.length
      ? `<section class="section"><div class="section-head"><h2>Otros cruces entre ellos</h2></div><div class="list">${meetings
          .map((x) => matchRow(x, { showDate: true }))
          .join("")}</div></section>`
      : ""
  }
  ${
    others.length
      ? `<section class="section"><div class="section-head"><h2>Resto de la jornada</h2><a class="link" href="/calendario/${m.round}">Ver jornada</a></div>${matchesByDay(others)}</section>`
      : ""
  }
  ${footer()}`;
  const title = `${teamShort(m.home)} – ${teamShort(m.away)}`;
  return { title, html };
}

function nextAt(fields) {
  const ids = new Set(fields.map((f) => f.id));
  return allMatches()
    .filter((m) => ids.has(m.field) && m.date && !isPast(m))
    .sort(byKickoff)[0];
}
const kickoff = (m) => `${dayLabel(m.date, { short: true })}${m.time ? ` · ${m.time}` : ""}`;

function viewFields() {
  const counts = new Map();
  for (const m of allMatches()) if (m.field) counts.set(m.field, (counts.get(m.field) || 0) + 1);
  // One row per venue: "El Batán 1" and "El Batán 2" share an address and a route.
  const venues = new Map();
  for (const f of Object.values(league.fields)) {
    const key = venueName(f);
    if (!venues.has(key)) venues.set(key, []);
    venues.get(key).push(f);
  }
  const list = [...venues.entries()]
    .map(([name, fs]) => ({ name, fields: fs.sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true })) }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  const mine = myTeam();
  const myNext = mine ? nextMatchFor(mine) : null;
  const myField = myNext?.field ? league.fields[myNext.field] : null;

  const html = `${staleBanner()}
  <header class="page-head">
    <h1 tabindex="-1">Campos</h1>
    <p>Dónde se juega. Los campos se asignan a medida que la liga publica los horarios.</p>
  </header>
  ${
    myField
      ? `<a class="card my-field" href="/campo/${myField.id}">${icon("pin")}<div><span>Próximo campo de ${esc(teamShort(mine))}</span><strong>${esc(myField.name)}</strong><span class="num">${esc(kickoff(myNext))}</span></div>${icon("chev", 'class="chev"')}</a>`
      : ""
  }
  <div class="list">
    ${list
      .map((v) => {
        const n = v.fields.reduce((s, f) => s + (counts.get(f.id) || 0), 0);
        const next = nextAt(v.fields);
        const area = v.fields.find((f) => f.area)?.area;
        const line1 = [v.fields.length > 1 ? `${v.fields.length} campos` : null, area, plural(n, "partido", "partidos")].filter(Boolean).join(" · ");
        const line2 = next ? `Próximo: ${kickoff(next)}` : "";
        return `<a class="team-row venue" href="/campo/${v.fields[0].id}">
          ${icon("pin", 'class="venue-pin"')}
          <div class="info"><strong>${esc(v.name)}</strong><span>${esc(line1)}</span>${line2 ? `<span class="num">${esc(line2)}</span>` : ""}</div>
          ${icon("chev", 'class="chev"')}
        </a>`;
      })
      .join("")}
  </div>
  ${footer()}`;
  return { title: "Campos", html };
}

function viewField(id) {
  const f = league.fields[id];
  if (!f) return viewNotFound("No encontramos ese campo.");
  const fields = venueFields(f);
  const ids = new Set(fields.map((x) => x.id));
  const ms = allMatches().filter((m) => ids.has(m.field));
  const upcoming = ms.filter((m) => !isPast(m));
  const past = ms.filter(isPast);
  const area = fields.find((x) => x.area)?.area;
  const html = `${staleBanner()}
  ${backLink("/campos", "Campos")}
  <header class="detail-head">
    <div class="title">
      <span class="crest xl venue-tile" aria-hidden="true">${icon("pin")}</span>
      <div style="min-width:0"><h1 tabindex="-1">${esc(venueName(f))}</h1><div class="sub">${area ? `<span class="chip">${esc(area)}</span>` : ""}${
        fields.length > 1 ? fields.map((x) => `<span class="chip">${esc(x.name)}</span>`).join("") : ""
      }</div></div>
    </div>
    <div class="btn-row"><a class="btn primary" href="${mapsUrl(f)}" target="_blank" rel="noopener">${icon("route")}Cómo llegar</a></div>
  </header>
  <section class="section">
    <div class="section-head"><h2>Próximos partidos aquí</h2></div>
    ${upcoming.length ? matchesByDay(upcoming, { showGroup: true }) : `<div class="card empty"><span>No hay partidos programados en este campo.</span></div>`}
  </section>
  ${past.length ? `<section class="section"><div class="section-head"><h2>Ya jugados</h2></div>${matchesByDay(past, { showGroup: true, desc: true })}</section>` : ""}
  ${footer()}`;
  return { title: venueName(f), html };
}

function viewNotFound(msg = "Esta página no existe.") {
  return {
    title: "No encontrado",
    html: `<div class="card empty" style="margin-top:24px"><h1 tabindex="-1">Vaya</h1><span>${esc(msg)}</span><a class="btn" href="/">Volver al inicio</a></div>`,
  };
}

function backLink(href, label) {
  return `<a class="back" href="${href}" data-back>${icon("back")}${esc(label)}</a>`;
}

/* ---------------- router ---------------- */

const state = { picking: false };
const NAV = [
  { href: "/", match: (p) => p === "/" },
  { href: "/calendario", match: (p) => p.startsWith("/calendario") || p.startsWith("/partido") },
  { href: "/equipos", match: (p) => p.startsWith("/equipo") },
  { href: "/campos", match: (p) => p.startsWith("/campo") },
];

// The nav links are static HTML (no pop-in on load); only the current item changes.
function renderNav(path) {
  for (const a of document.querySelectorAll(".nav-top a, .nav-bottom a")) {
    const item = NAV.find((n) => n.href === a.getAttribute("href"));
    if (item?.match(path)) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

function route(path) {
  let m;
  if (path === "/" || path === "") return viewHome();
  if (path === "/calendario") return viewCalendar(null);
  if ((m = /^\/calendario\/(\d+)$/.exec(path))) return viewCalendar(Number(m[1]));
  if (path === "/equipos") return viewTeams();
  if ((m = /^\/equipo\/(\d+)$/.exec(path))) return viewTeam(Number(m[1]));
  if (path === "/campos") return viewFields();
  if ((m = /^\/campo\/(\d+)$/.exec(path))) return viewField(Number(m[1]));
  if ((m = /^\/partido\/(\d+)$/.exec(path))) return viewMatch(Number(m[1]));
  return viewNotFound();
}

const main = document.getElementById("main");
const currentPath = () => location.pathname.replace(/\/+$/, "") || "/";

function render({ initial = false, keepScroll = false } = {}) {
  const view = route(currentPath());
  renderNav(currentPath());
  main.innerHTML = view.html;
  document.title = view.title ? `${view.title} · Liga Minipre Escuela` : "Liga Miniprebenjamín Escuela";
  view.after?.(main, { initial });
  if (!keepScroll && !initial) {
    const y = history.state?.scrollY;
    window.scrollTo(0, typeof y === "number" ? y : 0);
  }
}

function focusPage() {
  (main.querySelector("h1") ?? main).focus({ preventScroll: true });
}

function navigate(href) {
  const from = currentPath();
  history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, "");
  history.pushState({ scrollY: 0, from }, "", href);
  state.picking = false;
  render();
  focusPage();
}

// Re-render in place, keeping scroll, then put focus back on something equivalent.
function rerender(focusSelector) {
  const y = window.scrollY;
  render({ keepScroll: true });
  window.scrollTo(0, y);
  if (focusSelector) main.querySelector(focusSelector)?.focus({ preventScroll: true });
}

function setTeam(id, { announce = false } = {}) {
  const prev = store.get(STORE_TEAM);
  store.set(STORE_TEAM, String(id));
  state.picking = false;
  if (!announce) return;
  toast(`${teamShort(id)} es ahora tu equipo`, {
    label: "Deshacer",
    run: () => {
      store.set(STORE_TEAM, prev);
      rerender();
    },
  });
}

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;

  const pick = target.closest("[data-pick]");
  if (pick) {
    const id = Number(pick.dataset.pick);
    const onHome = currentPath() === "/";
    setTeam(id, { announce: !onHome });
    if (onHome) {
      render({ keepScroll: true });
      window.scrollTo({ top: 0 });
      main.querySelector("[data-change-team]")?.focus({ preventScroll: true });
    } else {
      rerender("[data-subscribe]");
    }
    return;
  }
  if (target.closest("[data-change-team]")) {
    state.picking = true;
    rerender("#pick-title");
    return;
  }
  if (target.closest("[data-cancel-pick]")) {
    state.picking = false;
    rerender("[data-change-team]");
    return;
  }
  const grp = target.closest("[data-group]");
  if (grp) {
    selectGroup(grp);
    return;
  }
  const sub = target.closest("[data-subscribe]");
  if (sub) {
    openSubscribe(Number(sub.dataset.subscribe));
    return;
  }
  const shareBtn = target.closest("[data-share]");
  if (shareBtn) {
    share(Number(shareBtn.dataset.share) || null);
    return;
  }
  const copy = target.closest("[data-copy]");
  if (copy) {
    e.preventDefault();
    navigator.clipboard?.writeText(copy.dataset.copy).then(
      () => toast("Enlace copiado"),
      () => toast("No se pudo copiar"),
    );
    return;
  }
  if (target.closest("[data-close-sheet]")) {
    closeSheet();
    return;
  }
  if (target.closest("[data-toast-action]")) {
    toastAction?.();
    dismissToast();
    return;
  }

  const a = target.closest("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith("/cal/") || url.pathname.startsWith("/logo/")) return;
  e.preventDefault();
  if (a.getAttribute("aria-disabled") === "true") return;
  // Back only goes back when the previous page really is the one the link names.
  if (a.hasAttribute("data-back") && history.state?.from === url.pathname) {
    history.back();
    return;
  }
  if (url.pathname === location.pathname) {
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  navigate(url.pathname + url.search);
});

window.addEventListener("popstate", () => {
  closeSheet(true);
  state.picking = false;
  render();
  focusPage();
});

/* ---------------- sheet ---------------- */

const sheet = document.getElementById("sheet");

function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-body">${html}</div>`;
  if (!sheet.open) sheet.showModal();
}
function closeSheet(instant = false) {
  if (!sheet.open) return;
  if (instant) sheet.style.transition = "none";
  sheet.close();
  if (instant) requestAnimationFrame(() => (sheet.style.transition = ""));
}
sheet.addEventListener("click", (e) => {
  if (e.target === sheet) closeSheet(); // backdrop
});
sheet.addEventListener("close", () => {
  if (pendingRender) {
    pendingRender = false;
    rerender();
  }
});

function openSubscribe(id) {
  const t = league.teams[id];
  const path = `/cal/equipo/${id}.ics`;
  const webcal = `webcal://${location.host}${path}`;
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
  // Focus the title, not the first option: one stray tap must not launch a calendar app.
  openSheet(`
    <h2 id="sheet-title" tabindex="-1" autofocus>Partidos de ${esc(t.name)} en tu calendario</h2>
    <p>Se añaden todos y se actualizan solos cuando la liga publica o cambia un horario.</p>
    <a class="opt" href="${webcal}">${icon("apple")}<span>iPhone, iPad o Mac<small>Calendario de Apple</small></span></a>
    <a class="opt" href="${google}" target="_blank" rel="noopener">${icon("google")}<span>Google Calendar<small>Desde el ordenador; el móvil Android se sincroniza solo</small></span></a>
    <a class="opt" href="${path}" data-copy="${esc(`${location.origin}${path}`)}">${icon("link")}<span>Copiar enlace<small>Para pegarlo en Google Calendar → Otros calendarios → Desde URL</small></span></a>
    <a class="opt" href="${path}" download="${esc(t.short)}.ics">${icon("download")}<span>Descargar archivo .ics<small>Outlook u otras apps (no se actualiza solo)</small></span></a>
    <button class="btn ghost" type="button" data-close-sheet>Cerrar</button>
  `);
}

async function share(matchId) {
  const m = matchId ? byId.matches.get(matchId) : null;
  const url = m ? `${location.origin}/partido/${m.id}` : location.href;
  const data = { title: document.title, url };
  if (m) {
    const field = m.field ? league.fields[m.field] : null;
    data.title = `${teamShort(m.home)} – ${teamShort(m.away)}`;
    data.text = [
      `J${m.round} · ${teamName(m.home)} – ${teamName(m.away)}`,
      m.date ? `${dayLabel(m.date, { long: true })}${m.time ? ` · ${m.time} (hora canaria)` : ""}` : "Fecha por confirmar",
      field ? `Campo: ${field.name}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }
  try {
    if (navigator.share) {
      await navigator.share(data);
      return;
    }
    await navigator.clipboard.writeText(data.text ? `${data.text}\n${url}` : url);
    toast("Copiado para compartir");
  } catch {
    /* user cancelled */
  }
}

/* ---------------- toast ---------------- */

let toastTimer;
let toastDeadline = 0;
let toastPaused = 0; // ms left while the tab is hidden
let toastAction = null;
function dismissToast() {
  clearTimeout(toastTimer);
  toastAction = null;
  const el = document.querySelector(".toast:not([data-leaving])");
  if (!el) return;
  el.setAttribute("data-leaving", "");
  setTimeout(() => el.remove(), 220);
}
function armToast(ms) {
  clearTimeout(toastTimer);
  toastDeadline = Date.now() + ms;
  toastTimer = setTimeout(dismissToast, ms);
}
function toast(text, action = null) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button" data-toast-action>${esc(action.label)}</button>` : ""}`;
  document.body.append(el);
  toastAction = action?.run ?? null;
  armToast(action ? 5000 : 2600);
}
// The undo window must not run out while the tab is in the background.
document.addEventListener("visibilitychange", () => {
  if (!document.querySelector(".toast:not([data-leaving])")) return;
  if (document.visibilityState === "hidden") {
    clearTimeout(toastTimer);
    toastPaused = Math.max(1500, toastDeadline - Date.now());
  } else if (toastPaused) {
    armToast(toastPaused);
    toastPaused = 0;
  }
});

/* ---------------- chrome ---------------- */

const top = document.querySelector(".top");
let ticking = false;
let scrollSave;
window.addEventListener(
  "scroll",
  () => {
    // Remember the position for Back *and* Forward.
    clearTimeout(scrollSave);
    scrollSave = setTimeout(() => history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, ""), 150);
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      top.dataset.scrolled = String(window.scrollY > 4);
      ticking = false;
    });
  },
  { passive: true },
);

// Keep data and time-based labels (Ahora, Hoy, Jugado, the next match) fresh for tabs left open.
let pendingRender = false;
function quietRerender() {
  if (sheet.open || state.picking) return void (pendingRender = true);
  const hadFocus = main.contains(document.activeElement);
  rerender();
  if (hadFocus) focusPage();
}
async function refresh() {
  try {
    const res = await fetch("/api/league", { headers: { accept: "application/json" } });
    if (!res.ok) return;
    const payload = await res.json();
    const changed = payload.league.fetchedAt !== league.fetchedAt || !!payload.stale !== stale;
    hydrate(payload);
    if (changed) quietRerender();
  } catch {
    /* offline: keep what we have */
  }
}
function clockKey() {
  if (!league.rounds.length) return "";
  const ms = allMatches();
  return `${nowLocal().date}|${currentRound()}|${ms.filter(isPast).length}|${ms.filter(isLive).length}`;
}
let lastClock = "";
setInterval(() => {
  if (document.visibilityState !== "visible" || !league) return;
  if (Date.now() - loadedAt > REFRESH_MS) return void refresh();
  const key = clockKey();
  if (key !== lastClock) {
    lastClock = key;
    quietRerender();
  }
}, 60_000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && league && Date.now() - loadedAt > REFRESH_MS) refresh();
});

/* ---------------- boot ---------------- */

async function boot() {
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  // The header logo may have failed before this module ran.
  const brand = document.querySelector(".brand-logo img");
  if (brand?.complete && brand.naturalWidth === 0) brokenImage(brand);
  const tag = document.getElementById("league-data");
  try {
    if (tag) hydrate(JSON.parse(tag.textContent));
    else hydrate(await (await fetch("/api/league")).json());
  } catch {
    main.innerHTML = `<div class="card empty" style="margin-top:24px"><strong>No se pudo cargar la liga</strong><span>Comprueba tu conexión y vuelve a intentarlo.</span><a class="btn" href="">Reintentar</a></div>`;
    return;
  }
  render({ initial: true });
  lastClock = clockKey();
}
boot().catch((err) => {
  console.error(err);
  main.innerHTML = `<div class="card empty" style="margin-top:24px"><strong>Algo ha fallado</strong><span>Recarga la página para volver a intentarlo.</span><a class="btn" href="">Recargar</a></div>`;
});
