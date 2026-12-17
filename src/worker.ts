import { fetchLeague, UPLOAD, type League, type Match } from "./data";

interface Env {
  ASSETS: Fetcher;
}

const FRESH_SECONDS = 300; // re-check the official API every 5 minutes
const BACKUP_SECONDS = 60 * 60 * 24 * 30; // keep a last-known-good copy for a month
const CACHE_HOST = "https://liga-minis.cache";
const TZ = "Atlantic/Canary";

async function getLeague(ctx: ExecutionContext): Promise<{ league: League; stale: boolean }> {
  const cache = caches.default;
  const freshKey = new Request(`${CACHE_HOST}/league/fresh/v2`);
  const backupKey = new Request(`${CACHE_HOST}/league/backup/v2`);

  const hit = await cache.match(freshKey);
  if (hit) return { league: (await hit.json()) as League, stale: false };

  try {
    const league = await fetchLeague();
    const body = JSON.stringify(league);
    const put = (key: Request, ttl: number) =>
      cache.put(
        key,
        new Response(body, {
          headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttl}` },
        }),
      );
    ctx.waitUntil(Promise.all([put(freshKey, FRESH_SECONDS), put(backupKey, BACKUP_SECONDS)]));
    return { league, stale: false };
  } catch (err) {
    const backup = await cache.match(backupKey);
    if (backup) return { league: (await backup.json()) as League, stale: true };
    throw err;
  }
}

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

function addMinutes(date: string, time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const hh = String(Math.floor(total / 60) % 24).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${date.replace(/-/g, "")}T${hh}${mm}00`;
}

function matchEvent(league: League, m: Match, host: string, now: Date): string[] {
  if (!m.date || !m.time) return [];
  const home = league.teams[m.home]?.name ?? "Local";
  const away = league.teams[m.away]?.name ?? "Visitante";
  const field = m.field ? league.fields[m.field] : null;
  const location = field ? [field.name, field.area, "Gran Canaria"].filter(Boolean).join(", ") : "";
  const desc = [`Jornada ${m.round} · ${league.category}`, `https://${host}/partido/${m.id}`].join("\n");
  return [
    "BEGIN:VEVENT",
    `UID:partido-${m.id}@${host}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART;TZID=${TZ}:${addMinutes(m.date, m.time, 0)}`,
    `DTEND;TZID=${TZ}:${addMinutes(m.date, m.time, 60)}`,
    `SUMMARY:${icsEscape(`⚽ ${home} – ${away}`)}`,
    ...(location ? [`LOCATION:${icsEscape(location)}`] : []),
    `DESCRIPTION:${icsEscape(desc)}`,
    `URL:https://${host}/partido/${m.id}`,
    "END:VEVENT",
  ];
}

function calendar(name: string, events: string[][]): Response {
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

/* ---------- logos ---------- */

async function logo(path: string | null, ctx: ExecutionContext): Promise<Response> {
  if (!path) return new Response("Not found", { status: 404 });
  const upstream = UPLOAD + path.replace(/^\/+/, "");
  const res = await fetch(upstream, { cf: { cacheEverything: true, cacheTtl: 60 * 60 * 24 * 7 } });
  if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) {
    return new Response("Not found", { status: 404 });
  }
  void ctx;
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "image/jpeg",
      "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}

/* ---------- html shell ---------- */

function safeJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

async function shell(req: Request, env: Env, league: League, stale: boolean): Promise<Response> {
  const url = new URL(req.url);
  const res = await env.ASSETS.fetch(new Request(new URL("/index.html", url), { headers: req.headers }));
  let html = await res.text();
  const payload = `<script id="league-data" type="application/json">${safeJson({ league, stale })}</script>`;
  html = html.replace("<!--LEAGUE_DATA-->", payload);
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }

    // Static files the asset router did not catch (e.g. /robots.txt).
    if (/\.(css|js|svg|png|ico|txt|webmanifest|json)$/.test(path) && !path.startsWith("/api/")) {
      return env.ASSETS.fetch(req);
    }

    let logoMatch: RegExpExecArray | null;
    if ((logoMatch = /^\/logo\/(\d+|liga)$/.exec(path))) {
      const { league } = await getLeague(ctx);
      const target = logoMatch[1] === "liga" ? league.logo : league.teams[Number(logoMatch[1])]?.logo ?? null;
      return logo(target, ctx);
    }

    if (path === "/api/league") {
      const { league, stale } = await getLeague(ctx);
      return new Response(JSON.stringify({ league, stale }), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "public, max-age=60",
          "access-control-allow-origin": "*",
        },
      });
    }

    let cal: RegExpExecArray | null;
    if ((cal = /^\/cal\/(equipo|partido)\/(\d+)\.ics$/.exec(path))) {
      const { league } = await getLeague(ctx);
      const id = Number(cal[2]);
      const now = new Date();
      const matches = league.rounds.flatMap((r) => r.matches);
      if (cal[1] === "equipo") {
        const team = league.teams[id];
        if (!team) return new Response("Equipo no encontrado", { status: 404 });
        const events = matches
          .filter((m) => m.home === id || m.away === id)
          .map((m) => matchEvent(league, m, url.hostname, now))
          .filter((e) => e.length);
        return calendar(`${team.name} · ${league.category}`, events);
      }
      const match = matches.find((m) => m.id === id);
      if (!match || !match.date) return new Response("Partido sin fecha", { status: 404 });
      return calendar("Partido", [matchEvent(league, match, url.hostname, now)]);
    }

    try {
      const { league, stale } = await getLeague(ctx);
      return await shell(req, env, league, stale);
    } catch {
      return new Response(
        "<!doctype html><meta charset=utf-8><title>Liga no disponible</title><p style='font:16px system-ui;padding:24px'>No podemos cargar los datos de la liga ahora mismo. Vuelve a intentarlo en unos minutos.</p>",
        { status: 503, headers: { "content-type": "text/html; charset=utf-8", "retry-after": "60" } },
      );
    }
  },
} satisfies ExportedHandler<Env>;
