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
function nowLocal() {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date()).map((x) => [x.type, x.value]));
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
const fmtDayMonth = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtDayMonthLong = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const shortMonth = (iso) => fmtDayMonth.format(utcDate(iso)).replace(".", "");
const weekday = (iso) => fmtWeekday.format(utcDate(iso));

function relDay(iso) {
  const diff = daysBetween(nowLocal().date, iso);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Mañana";
  if (diff === -1) return "Ayer";
  return null;
}
function dayLabel(iso, { long = false } = {}) {
  const base = `${cap(weekday(iso))} ${long ? fmtDayMonthLong.format(utcDate(iso)) : shortMonth(iso)}`;
  return base;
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

function isPast(m) {
  if (m.played) return true;
  if (!m.date) return false;
  const now = nowLocal();
  if (m.date < now.date) return true;
  if (m.date > now.date) return false;
  if (!m.time) return false;
  const [h, mm] = m.time.split(":").map(Number);
  const end = h * 60 + mm + 60;
  const [nh, nm] = now.time.split(":").map(Number);
  return nh * 60 + nm >= end;
}
function isLive(m) {
  if (!m.date || !m.time || m.played) return false;
  const now = nowLocal();
  if (m.date !== now.date) return false;
  const [h, mm] = m.time.split(":").map(Number);
  const [nh, nm] = now.time.split(":").map(Number);
  const t = nh * 60 + nm;
  return t >= h * 60 + mm && t < h * 60 + mm + 60;
}
function allMatches() {
  return league.rounds.flatMap((r) => r.matches);
}
function roundDates(round, group) {
  const set = new Set();
  for (const m of round.matches) if (m.date && (!group || m.group === group)) set.add(m.date);
  return [...set].sort();
}
function currentRound() {
  // The round with the earliest upcoming dated match; otherwise the last round with activity.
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
  const played = league.rounds.filter((r) => r.matches.some((m) => m.played || m.date));
  return played.length ? played[played.length - 1].n : 1;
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
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))[0];
}
function restRound(id) {
  return league.rounds.filter((r) => r.rests.some((x) => x.team === id)).map((r) => r.n);
}
function groupOf(id) {
  return league.groups.find((g) => g.id === id);
}
function venueQuery(field) {
  const base = field.name.replace(/\s+(F7|F11|\d+)$/i, "").replace(/\s+\d+$/, "");
  return `Campo de fútbol ${base}, ${field.area || "Las Palmas de Gran Canaria"}, Gran Canaria`;
}
function mapsUrl(field) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venueQuery(field))}`;
}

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
  share: '<path d="M12 15V4m0 0L8 8m4-4 4 4M6 12v6.5A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5V12"/>',
  swap: '<path d="M7 7h11m0 0-3.5-3.5M18 7l-3.5 3.5M17 17H6m0 0 3.5 3.5M6 17l3.5-3.5"/>',
  route: '<path d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/><path d="M8 17h7.5a3 3 0 0 0 0-6h-7a3 3 0 0 1 0-6H16"/>',
};
function icon(name, extra = "") {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${ICONS[name]}</svg>`;
}

function crest(id, size = "") {
  const t = league.teams[id];
  if (!t) return `<span class="crest ${size}" data-fallback>?</span>`;
  const px = { sm: 22, "": 28, lg: 56, xl: 72 }[size] ?? 28;
  if (!t.logo) return `<span class="crest ${size}" data-fallback aria-hidden="true">${esc(t.initials)}</span>`;
  return `<span class="crest ${size}" aria-hidden="true" data-initials="${esc(t.initials)}"><img src="/logo/${t.id}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" /></span>`;
}

// Broken logo → initials, without inline handlers.
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    const box = img.closest(".crest");
    if (box) {
      box.setAttribute("data-fallback", "");
      box.insertAdjacentText("beforeend", box.dataset.initials || "");
    } else if (img.closest(".brand-logo")) {
      img.closest(".brand-logo").innerHTML = icon("shield");
    }
  },
  true,
);

/* ---------------- components ---------------- */

function timeCell(m) {
  if (m.played) {
    return `<div class="match-time"><strong>${esc(m.time ?? "—")}</strong><span class="played">${icon("check")}Jugado</span></div>`;
  }
  if (!m.time) return `<div class="match-time"><span class="tbd">Sin<br />hora</span></div>`;
  if (isLive(m)) return `<div class="match-time"><strong>${esc(m.time)}</strong><span class="chip accent">Ahora</span></div>`;
  return `<div class="match-time"><strong>${esc(m.time)}</strong></div>`;
}

function teamLine(id, mine) {
  const t = league.teams[id];
  return `<span class="team-line${id === mine ? " mine" : ""}">${crest(id, "sm")}<span class="name">${esc(t?.name ?? "Por definir")}</span></span>`;
}

function matchRow(m, { showGroup = false, showDate = false } = {}) {
  const mine = myTeam();
  const isMine = mine && (m.home === mine || m.away === mine);
  const field = m.field ? league.fields[m.field] : null;
  const g = groupOf(m.group);
  const meta = [];
  if (showDate && m.date) meta.push(`<span>${esc(dayLabel(m.date))}</span>`);
  meta.push(
    field
      ? `${icon("pin")}<span class="field-name">${esc(field.name)}</span>`
      : `${icon("pin")}<span class="field-name">Campo por confirmar</span>`,
  );
  const classes = ["match", isMine ? "is-mine" : "", isPast(m) ? "is-past" : ""].filter(Boolean).join(" ");
  const label = `${league.teams[m.home]?.name} contra ${league.teams[m.away]?.name}`;
  return `<a class="${classes}" href="/partido/${m.id}" aria-label="${esc(label)}">
    ${timeCell(m)}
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

function matchesByDay(matches, opts = {}) {
  const dated = new Map();
  const undated = [];
  for (const m of matches) {
    if (m.date) {
      if (!dated.has(m.date)) dated.set(m.date, []);
      dated.get(m.date).push(m);
    } else undated.push(m);
  }
  const blocks = [];
  for (const [date, ms] of [...dated.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const rel = relDay(date);
    blocks.push(`<section class="day">
      <h3 class="day-head">${esc(dayLabel(date, { long: true }))}${rel ? ` <span class="chip ${rel === "Hoy" ? "accent" : ""}">${rel}</span>` : ""}</h3>
      <div class="list">${ms.map((m) => matchRow(m, opts)).join("")}</div>
    </section>`);
  }
  if (undated.length) {
    blocks.push(`<section class="day">
      <h3 class="day-head">Fecha por confirmar</h3>
      <div class="list">${undated.map((m) => matchRow(m, opts)).join("")}</div>
    </section>`);
  }
  return blocks.join("");
}

function footer() {
  const mins = Math.max(0, Math.round((Date.now() - new Date(league.fetchedAt).getTime()) / 60000));
  const ago = mins < 1 ? "hace un momento" : mins === 1 ? "hace 1 minuto" : mins < 60 ? `hace ${mins} minutos` : "hace más de una hora";
  return `<footer class="foot">
    <p>Datos de la <a href="${OFFICIAL_URL}" target="_blank" rel="noopener">web oficial de la liga</a>, actualizados ${ago}.</p>
    <p>Web no oficial, hecha por familias para consultar el calendario más fácil.</p>
  </footer>`;
}

function staleBanner() {
  if (!stale) return "";
  return `<div class="banner" role="status">${icon("bell")}<span>La web oficial no responde. Te mostramos la última copia guardada; puede faltar algún cambio reciente.</span></div>`;
}

/* ---------------- views ---------------- */

function viewHome() {
  const mine = myTeam();
  const n = currentRound();
  const round = league.rounds.find((r) => r.n === n);
  const dates = roundDates(round);
  const parts = [staleBanner()];

  if (!mine || state.picking) {
    parts.push(`<section class="card picker" aria-labelledby="pick-title">${pickerHtml(mine)}</section>`);
  } else {
    parts.push(myTeamBlock(mine));
  }

  parts.push(`<section class="section" aria-labelledby="round-title">
    <div class="section-head">
      <h2 id="round-title">Jornada ${n}</h2>
      <a class="link" href="/calendario/${n}">Ver jornada</a>
    </div>
    <p class="section-note">${esc(rangeLabel(dates))} · los dos grupos</p>
    ${matchesByDay(round.matches.filter((m) => m.date), { showGroup: true })}
    ${
      round.matches.some((m) => !m.date)
        ? `<p class="section-note" style="margin-top:12px">${round.matches.filter((m) => !m.date).length} partidos de esta jornada aún sin fecha. <a class="link" href="/calendario/${n}">Ver todos</a></p>`
        : ""
    }
  </section>`);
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
      <h2 id="pick-title">¿Cuál es tu equipo?</h2>
      <p>Te enseñamos primero sus partidos. Se guarda solo en este móvil.</p>
    </div>
    ${groups}
    ${mine ? `<div class="btn-row" style="margin-top:14px"><button class="btn ghost" type="button" data-cancel-pick>Cancelar</button></div>` : ""}`;
}

function myTeamBlock(id) {
  const t = league.teams[id];
  const g = groupOf(t.group);
  const next = nextMatchFor(id);
  const upcoming = teamMatches(id)
    .filter((m) => m.date && !isPast(m) && m !== next)
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
    .slice(0, 3);
  const pending = teamMatches(id).filter((m) => !m.date).length;

  return `<section aria-labelledby="mine-title">
    <div class="card">
      <div class="mine-head">
        ${crest(id, "lg")}
        <div class="who">
          <span>Mi equipo · ${esc(g?.name ?? "")}</span>
          <strong id="mine-title"><a href="/equipo/${id}">${esc(t.name)}</a></strong>
        </div>
        <button class="btn sm ghost" type="button" data-change-team>${icon("swap")}Cambiar</button>
      </div>
    </div>
    ${next ? nextHero(next, id) : `<div class="card empty" style="margin-top:12px"><strong>No hay partidos con fecha</strong><span>La liga todavía no ha publicado el horario del próximo partido.</span></div>`}
    ${
      upcoming.length
        ? `<div class="section">
        <div class="section-head"><h2>Después</h2><a class="link" href="/equipo/${id}">Calendario completo</a></div>
        <div class="list">${upcoming.map((m) => fixtureRow(m, id)).join("")}</div>
        ${pending ? `<p class="section-note" style="margin-top:10px">Y ${pending} partidos más aún sin fecha.</p>` : ""}
      </div>`
        : ""
    }
  </section>`;
}

function nextHero(m, mine) {
  const field = m.field ? league.fields[m.field] : null;
  const g = groupOf(m.group);
  const cd = countdown(m.date);
  const side = (id, role) =>
    `<div class="versus-team${id === mine ? " mine" : ""}">${crest(id, "xl")}<span class="name">${esc(league.teams[id]?.name)}</span><span class="role">${role}</span></div>`;
  return `<article class="card hero" style="margin-top:12px" aria-labelledby="hero-when">
    <div class="hero-top">
      <span class="eyebrow">Próximo partido · J${m.round}</span>
      ${cd ? `<span class="chip ${cd === "Hoy" ? "accent" : "sun"}">${esc(cd)}</span>` : ""}
    </div>
    <h2 class="hero-when" id="hero-when">${esc(dayLabel(m.date, { long: true }))}${m.time ? ` · <span class="time num">${esc(m.time)}</span>` : ""}</h2>
    <a class="versus" href="/partido/${m.id}" aria-label="Ver detalles del partido">
      ${side(m.home, "Local")}
      <span class="versus-vs">VS</span>
      ${side(m.away, "Visitante")}
    </a>
    ${
      field
        ? `<div class="place">${icon("pin")}<div><strong>${esc(field.name)}</strong><span>${esc(field.area ?? "")}${g ? ` · ${esc(g.name)}` : ""}</span></div></div>`
        : `<div class="place">${icon("pin")}<div><strong>Campo por confirmar</strong></div></div>`
    }
    <div class="btn-row">
      ${field ? `<a class="btn primary" href="${mapsUrl(field)}" target="_blank" rel="noopener">${icon("route")}Cómo llegar</a>` : ""}
      <button class="btn" type="button" data-subscribe="${mine}">${icon("calendar")}Calendario</button>
    </div>
  </article>`;
}

function fixtureRow(m, teamId) {
  const home = m.home === teamId;
  const opp = home ? m.away : m.home;
  const field = m.field ? league.fields[m.field] : null;
  const when = m.date ? `${dayLabel(m.date)}${m.time ? ` · ${m.time}` : ""}` : "Fecha por confirmar";
  const past = isPast(m);
  const next = nextMatchFor(teamId);
  const classes = ["fixture", past ? "is-past" : "", next && next.id === m.id ? "is-next" : ""].filter(Boolean).join(" ");
  return `<a class="${classes}" href="/partido/${m.id}">
    <span class="j">J${m.round}</span>
    <div style="min-width:0">
      <div class="opp">${crest(opp, "sm")}<span class="name">${esc(league.teams[opp]?.name)}</span></div>
      <div class="when num">${esc(when)}${field ? ` · ${esc(field.name)}` : ""}</div>
    </div>
    <div class="side">
      <span class="chip ${home ? "accent" : ""}">${home ? "Casa" : "Fuera"}</span>
      ${m.played ? `<span class="played">${icon("check")}Jugado</span>` : ""}
    </div>
  </a>`;
}

function viewCalendar(n) {
  const cur = currentRound();
  if (!n || !league.rounds.some((r) => r.n === n)) n = cur;
  const round = league.rounds.find((r) => r.n === n);
  const groupPref = store.get(STORE_GROUP);
  const group = league.groups.some((g) => String(g.id) === groupPref) ? Number(groupPref) : 0;
  const matches = round.matches.filter((m) => !group || m.group === group);
  const rests = round.rests.filter((x) => !group || x.group === group);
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

  const seg = [
    { id: 0, label: "Todos" },
    ...league.groups.map((g) => ({ id: g.id, label: g.name })),
  ];

  const restHtml = rests.length
    ? `<section class="day"><h3 class="day-head">Descansan</h3><div class="list">${rests
        .map((x) => `<a class="rest-line" href="/equipo/${x.team}">${crest(x.team, "sm")}<strong>${esc(league.teams[x.team].name)}</strong></a>`)
        .join("")}</div></section>`
    : "";

  const html = `${staleBanner()}
  <div class="round-bar">
    <div class="round-nav">
      <a class="icon-btn" href="/calendario/${n - 1}" aria-label="Jornada anterior" ${n <= first ? 'aria-disabled="true" tabindex="-1"' : ""}>${icon("back")}</a>
      <div class="round-title">
        <strong>Jornada ${n}</strong>
        <span>${esc(rangeLabel(roundDates(round, group)))}${n === cur ? " · próxima" : ""}</span>
      </div>
      <a class="icon-btn" href="/calendario/${n + 1}" aria-label="Jornada siguiente" ${n >= last ? 'aria-disabled="true" tabindex="-1"' : ""}>${icon("chev")}</a>
    </div>
    <nav class="strip" aria-label="Jornadas">${strip}</nav>
    <div class="filters">
      <div class="segmented" role="group" aria-label="Grupo">
        <span class="thumb" aria-hidden="true"></span>
        ${seg.map((s) => `<button type="button" data-group="${s.id}" aria-pressed="${s.id === group}">${esc(s.label)}</button>`).join("")}
      </div>
    </div>
  </div>
  <h1 class="sr-only">Calendario · Jornada ${n}</h1>
  <div style="margin-top:14px">
    ${matches.length ? matchesByDay(matches, { showGroup: !group }) : `<div class="card empty"><strong>Sin partidos</strong></div>`}
    ${restHtml}
  </div>
  ${footer()}`;
  return { title: `Jornada ${n}`, html, after: afterCalendar };
}

function afterCalendar(root, { initial }) {
  const active = root.querySelector('.strip a[aria-current="page"]');
  if (active) {
    const strip = active.parentElement;
    const target = active.offsetLeft - strip.clientWidth / 2 + active.clientWidth / 2;
    strip.scrollTo({ left: target, behavior: initial ? "instant" : "smooth" });
  }
  placeThumb(root.querySelector(".segmented"), true);
}

function placeThumb(seg, instant) {
  if (!seg) return;
  const thumb = seg.querySelector(".thumb");
  const on = seg.querySelector('button[aria-pressed="true"]');
  if (!thumb || !on) return;
  if (instant) thumb.style.transition = "none";
  thumb.style.width = `${on.offsetWidth}px`;
  thumb.style.transform = `translateX(${on.offsetLeft}px)`;
  if (instant) {
    thumb.getBoundingClientRect();
    thumb.style.transition = "";
  }
}

function viewTeams() {
  const mine = myTeam();
  const html = `${staleBanner()}
  <header class="page-head">
    <h1>Equipos</h1>
    <p>${Object.keys(league.teams).length} equipos en ${league.groups.length} grupos. Toca uno para ver todo su calendario.</p>
  </header>
  ${league.groups
    .map(
      (g) => `<section class="section" aria-labelledby="g-${g.id}">
      <div class="section-head"><h2 id="g-${g.id}">${esc(g.name)}</h2><span class="chip">${g.teams.length} equipos</span></div>
      <div class="list">
        ${g.teams
          .map((id) => {
            const t = league.teams[id];
            const next = nextMatchFor(id);
            const opp = next ? (next.home === id ? next.away : next.home) : null;
            const sub = next
              ? `${dayLabel(next.date)}${next.time ? ` · ${next.time}` : ""} · ${next.home === id ? "vs" : "en casa de"} ${league.teams[opp]?.short ?? ""}`
              : "Sin próximo partido con fecha";
            return `<a class="team-row${id === mine ? " is-mine" : ""}" href="/equipo/${id}">
              ${crest(id, "lg")}
              <div class="info"><strong>${esc(t.name)}</strong><span>${esc(sub)}</span></div>
              ${id === mine ? `<span class="chip sun">Mi equipo</span>` : ""}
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
  const ms = teamMatches(id);
  const played = ms.filter((m) => m.played).length;
  const dated = ms.filter((m) => m.date && !isPast(m)).length;
  const tbd = ms.filter((m) => !m.date).length;
  const rests = new Set(restRound(id));

  const rows = league.rounds
    .map((r) => {
      const m = r.matches.find((x) => x.home === id || x.away === id);
      if (m) return fixtureRow(m, id);
      if (rests.has(r.n)) return `<div class="fixture rest"><span class="j">J${r.n}</span><span>Descansa esta jornada</span><span></span></div>`;
      return "";
    })
    .join("");

  const html = `${staleBanner()}
  ${backLink("/equipos", "Equipos")}
  <header class="detail-head">
    <div class="title">
      ${crest(id, "xl")}
      <div style="min-width:0">
        <h1>${esc(t.name)}</h1>
        <div class="sub"><span class="chip">${esc(g?.name ?? "")}</span>${id === mine ? '<span class="chip sun">Mi equipo</span>' : ""}</div>
      </div>
    </div>
    <div class="btn-row">
      ${
        id === mine
          ? ""
          : `<button class="btn" type="button" data-pick="${id}">${icon("star")}Es mi equipo</button>`
      }
      <button class="btn ${id === mine ? "primary" : "ghost"}" type="button" data-subscribe="${id}">${icon("calendar")}Añadir al calendario</button>
    </div>
  </header>
  <div class="stats section" style="margin-top:20px">
    <div class="stat"><strong>${played}</strong><span>Jugados</span></div>
    <div class="stat"><strong>${dated}</strong><span>Con fecha</span></div>
    <div class="stat"><strong>${tbd}</strong><span>Sin fecha</span></div>
  </div>
  <section class="section" aria-labelledby="fx">
    <div class="section-head"><h2 id="fx">Todos sus partidos</h2></div>
    <div class="list">${rows}</div>
  </section>
  ${footer()}`;
  return { title: t.name, html };
}

function viewMatch(id) {
  const m = byId.matches.get(id);
  if (!m) return viewNotFound("No encontramos ese partido.");
  const mine = myTeam();
  const field = m.field ? league.fields[m.field] : null;
  const g = groupOf(m.group);
  const round = league.rounds.find((r) => r.n === m.round);
  const cd = m.date && !isPast(m) ? countdown(m.date) : null;
  const meetings = allMatches()
    .filter((x) => x.id !== m.id && ((x.home === m.home && x.away === m.away) || (x.home === m.away && x.away === m.home)))
    .sort((a, b) => a.round - b.round);
  const others = round.matches.filter((x) => x.id !== m.id && x.group === m.group);

  const side = (tid, role) =>
    `<a class="versus-team${tid === mine ? " mine" : ""}" href="/equipo/${tid}">${crest(tid, "xl")}<span class="name">${esc(league.teams[tid]?.name)}</span><span class="role">${role}</span></a>`;

  let status = "";
  if (m.played) status = `<span class="chip accent">${icon("check", 'style="width:12px;height:12px"')}Jugado</span>`;
  else if (isLive(m)) status = `<span class="chip accent">Jugándose ahora</span>`;
  else if (cd) status = `<span class="chip ${cd === "Hoy" ? "accent" : "sun"}">${esc(cd)}</span>`;

  const html = `${staleBanner()}
  ${backLink(`/calendario/${m.round}`, `Jornada ${m.round}`)}
  <article class="card hero">
    <div class="hero-top">
      <span class="eyebrow">Jornada ${m.round} · ${esc(g?.name ?? "")}</span>
      ${status}
    </div>
    <h1 class="hero-when">${
      m.date
        ? `${esc(dayLabel(m.date, { long: true }))}${m.time ? ` · <span class="time num">${esc(m.time)}</span>` : ""}`
        : "Fecha por confirmar"
    }</h1>
    <div class="versus">
      ${side(m.home, "Local")}
      <span class="versus-vs">VS</span>
      ${side(m.away, "Visitante")}
    </div>
    ${
      field
        ? `<a class="place" href="/campo/${field.id}">${icon("pin")}<div><strong>${esc(field.name)}</strong><span>${esc(field.area ?? "")}</span></div></a>`
        : `<div class="place">${icon("pin")}<div><strong>Campo por confirmar</strong><span>Se publica junto con el horario.</span></div></div>`
    }
    ${m.note ? `<div class="note"><strong>Nota del partido</strong>${esc(m.note)}</div>` : ""}
    <div class="btn-row">
      ${field ? `<a class="btn primary" href="${mapsUrl(field)}" target="_blank" rel="noopener">${icon("route")}Cómo llegar</a>` : ""}
      ${m.date && m.time && !isPast(m) ? `<a class="btn" href="/cal/partido/${m.id}.ics">${icon("calendar")}Calendario</a>` : ""}
      <button class="btn ghost" type="button" data-share>${icon("share")}Compartir</button>
    </div>
  </article>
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
  const title = `${league.teams[m.home]?.short} – ${league.teams[m.away]?.short}`;
  return { title, html };
}

function viewFields() {
  const counts = new Map();
  for (const m of allMatches()) if (m.field) counts.set(m.field, (counts.get(m.field) || 0) + 1);
  const fields = Object.values(league.fields).sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
  const html = `${staleBanner()}
  <header class="page-head">
    <h1>Campos</h1>
    <p>Dónde se juega. Los campos se asignan a medida que la liga publica los horarios.</p>
  </header>
  <div class="list">
    ${fields
      .map((f) => {
        const next = allMatches()
          .filter((m) => m.field === f.id && m.date && !isPast(m))
          .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))[0];
        const sub = [f.area, next ? `próximo: ${dayLabel(next.date)}${next.time ? ` ${next.time}` : ""}` : null]
          .filter(Boolean)
          .join(" · ");
        return `<a class="team-row" href="/campo/${f.id}">
          <span class="crest lg" data-fallback aria-hidden="true">${icon("pin", 'style="width:24px;height:24px;color:var(--accent)"')}</span>
          <div class="info"><strong>${esc(f.name)}</strong><span>${esc(sub)}</span></div>
          <span class="chip">${counts.get(f.id) || 0}</span>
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
  const ms = allMatches().filter((m) => m.field === id);
  const upcoming = ms.filter((m) => !isPast(m));
  const past = ms.filter(isPast).reverse();
  const html = `${staleBanner()}
  ${backLink("/campos", "Campos")}
  <header class="detail-head">
    <div class="title">
      <span class="crest xl" data-fallback aria-hidden="true">${icon("pin", 'style="width:32px;height:32px;color:var(--accent)"')}</span>
      <div style="min-width:0"><h1>${esc(f.name)}</h1><div class="sub">${f.area ? `<span class="chip">${esc(f.area)}</span>` : ""}</div></div>
    </div>
    <div class="btn-row"><a class="btn primary" href="${mapsUrl(f)}" target="_blank" rel="noopener">${icon("route")}Cómo llegar</a></div>
  </header>
  <section class="section">
    <div class="section-head"><h2>Próximos partidos aquí</h2></div>
    ${upcoming.length ? matchesByDay(upcoming, { showGroup: true }) : `<div class="card empty"><span>No hay partidos programados en este campo.</span></div>`}
  </section>
  ${past.length ? `<section class="section"><div class="section-head"><h2>Ya jugados</h2></div>${matchesByDay(past, { showGroup: true })}</section>` : ""}
  ${footer()}`;
  return { title: f.name, html };
}

function viewNotFound(msg = "Esta página no existe.") {
  return {
    title: "No encontrado",
    html: `<div class="card empty" style="margin-top:24px"><strong>Vaya</strong><span>${esc(msg)}</span><a class="btn" href="/">Volver al inicio</a></div>`,
  };
}

function backLink(href, label) {
  return `<a class="back" href="${href}" data-back>${icon("back")}${esc(label)}</a>`;
}

/* ---------------- router ---------------- */

const state = { picking: false };
const NAV = [
  { href: "/", label: "Inicio", icon: "home", match: (p) => p === "/" },
  { href: "/calendario", label: "Calendario", icon: "calendar", match: (p) => p.startsWith("/calendario") || p.startsWith("/partido") },
  { href: "/equipos", label: "Equipos", icon: "shield", match: (p) => p.startsWith("/equipo") },
  { href: "/campos", label: "Campos", icon: "pin", match: (p) => p.startsWith("/campo") },
];

function renderNav(path) {
  const items = (withIcons) =>
    NAV.map(
      (n) =>
        `<a href="${n.href}" ${n.match(path) ? 'aria-current="page"' : ""}>${withIcons ? icon(n.icon) : ""}<span>${n.label}</span></a>`,
    ).join("");
  document.querySelector(".nav-top").innerHTML = items(false);
  document.querySelector(".nav-bottom").innerHTML = items(true);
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

function render({ initial = false, keepScroll = false } = {}) {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const view = route(path);
  renderNav(path);
  main.innerHTML = view.html;
  document.title = view.title ? `${view.title} · Liga Minipre Escuela` : "Liga Miniprebenjamín Escuela";
  view.after?.(main, { initial });
  if (!keepScroll && !initial) {
    const y = history.state?.scrollY;
    window.scrollTo(0, typeof y === "number" ? y : 0);
  }
}

function navigate(href, { replace = false } = {}) {
  history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, "");
  if (replace) history.replaceState({ scrollY: 0 }, "", href);
  else history.pushState({ scrollY: 0 }, "", href);
  state.picking = false;
  render();
  // Move focus for screen readers without scrolling.
  main.focus({ preventScroll: true });
}

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;

  const pick = target.closest("[data-pick]");
  if (pick) {
    const id = Number(pick.dataset.pick);
    store.set(STORE_TEAM, String(id));
    state.picking = false;
    if (location.pathname === "/") {
      render({ keepScroll: true });
      window.scrollTo({ top: 0 });
    } else {
      render({ keepScroll: true });
      toast(`${league.teams[id].name} es ahora tu equipo`);
    }
    return;
  }
  if (target.closest("[data-change-team]")) {
    state.picking = true;
    render({ keepScroll: true });
    return;
  }
  if (target.closest("[data-cancel-pick]")) {
    state.picking = false;
    render({ keepScroll: true });
    return;
  }
  const grp = target.closest("[data-group]");
  if (grp) {
    store.set(STORE_GROUP, grp.dataset.group === "0" ? null : grp.dataset.group);
    const seg = grp.closest(".segmented");
    seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === grp)));
    placeThumb(seg, false);
    const y = window.scrollY;
    render({ keepScroll: true });
    window.scrollTo(0, y);
    return;
  }
  const sub = target.closest("[data-subscribe]");
  if (sub) {
    openSubscribe(Number(sub.dataset.subscribe));
    return;
  }
  if (target.closest("[data-share]")) {
    share();
    return;
  }
  if (target.closest("[data-close-sheet]")) {
    closeSheet();
    return;
  }

  const a = target.closest("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith("/cal/") || url.pathname.startsWith("/logo/")) return;
  e.preventDefault();
  if (a.getAttribute("aria-disabled") === "true") return;
  if (a.hasAttribute("data-back") && history.state?.fromApp) {
    history.back();
    return;
  }
  if (url.pathname === location.pathname) {
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  navigate(url.pathname + url.search);
  history.replaceState({ ...history.state, fromApp: true }, "");
});

window.addEventListener("popstate", () => {
  closeSheet(true);
  state.picking = false;
  render();
});

/* ---------------- sheet ---------------- */

const sheet = document.getElementById("sheet");

function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><div class="sheet-body">${html}</div>`;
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

function openSubscribe(id) {
  const t = league.teams[id];
  const path = `/cal/equipo/${id}.ics`;
  const webcal = `webcal://${location.host}${path}`;
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
  openSheet(`
    <h2 id="sheet-title">Partidos de ${esc(t.name)} en tu calendario</h2>
    <p>Se añaden todos y se actualizan solos cuando la liga publica o cambia un horario.</p>
    <a class="opt" href="${webcal}">${icon("apple")}<span>iPhone, iPad o Mac<small>Calendario de Apple</small></span></a>
    <a class="opt" href="${google}" target="_blank" rel="noopener">${icon("google")}<span>Google Calendar<small>Android o web</small></span></a>
    <a class="opt" href="${path}" download="${esc(t.short)}.ics">${icon("download")}<span>Descargar archivo .ics<small>Outlook u otras apps (no se actualiza solo)</small></span></a>
    <button class="btn ghost" type="button" data-close-sheet>Cerrar</button>
  `);
}

async function share() {
  const data = { title: document.title, url: location.href };
  try {
    if (navigator.share) {
      await navigator.share(data);
      return;
    }
    await navigator.clipboard.writeText(location.href);
    toast("Enlace copiado");
  } catch {
    /* user cancelled */
  }
}

let toastTimer;
function toast(text) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.textContent = text;
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.setAttribute("data-leaving", "");
    setTimeout(() => el.remove(), 220);
  }, 2600);
}

/* ---------------- chrome ---------------- */

const top = document.querySelector(".top");
let ticking = false;
window.addEventListener(
  "scroll",
  () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      top.dataset.scrolled = String(window.scrollY > 4);
      ticking = false;
    });
  },
  { passive: true },
);

// Keep data fresh for tabs left open over the weekend.
async function refresh() {
  try {
    const res = await fetch("/api/league", { headers: { accept: "application/json" } });
    if (!res.ok) return;
    const payload = await res.json();
    const changed = payload.league.fetchedAt !== league.fetchedAt;
    hydrate(payload);
    if (changed && !sheet.open) {
      const y = window.scrollY;
      render({ keepScroll: true });
      window.scrollTo(0, y);
    }
  } catch {
    /* offline: keep what we have */
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - loadedAt > REFRESH_MS) refresh();
});

/* ---------------- boot ---------------- */

async function boot() {
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  const tag = document.getElementById("league-data");
  if (tag) {
    hydrate(JSON.parse(tag.textContent));
  } else {
    const res = await fetch("/api/league");
    hydrate(await res.json());
  }
  render({ initial: true });
}
boot().catch(() => {
  main.innerHTML = `<div class="card empty" style="margin-top:24px"><strong>No se pudo cargar la liga</strong><span>Comprueba tu conexión y vuelve a intentarlo.</span><a class="btn" href="">Reintentar</a></div>`;
});
