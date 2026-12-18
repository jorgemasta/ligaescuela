// Fetches the official mygol API and turns it into a compact, display-ready model.

export const TOURNAMENT_ID = 97;
const API = "https://tusligascanarias.mygol.es/api";
export const UPLOAD = "https://tusligascanarias.mygol.es/upload/";

// mygol uses a placeholder team for byes.
const BYE_NAMES = /^descansa$/i;

export interface Team {
  id: number;
  name: string; // display name, properly cased
  short: string; // compact name for tight rows
  initials: string;
  group: number;
  logo: string | null; // upstream path, served through /logo/:id
}

export interface Field {
  id: number;
  name: string;
  area: string | null;
}

export interface Match {
  id: number;
  round: number;
  group: number;
  home: number;
  away: number;
  field: number | null;
  date: string | null; // YYYY-MM-DD, local Canary time
  time: string | null; // HH:MM
  duration: number; // minutes
  played: boolean;
  // Upstream free-text comments are deliberately not exposed: they are typed by referees and
  // clubs, can name children or accuse teams, and nobody here can moderate them.
}

export interface Group {
  id: number;
  name: string; // "Grupo A"
  letter: string;
  teams: number[];
}

export interface Round {
  n: number;
  name: string;
  matches: Match[];
  rests: { group: number; team: number }[];
}

export interface League {
  id: number;
  name: string;
  season: string | null;
  category: string;
  logo: string | null;
  points: { win: number; draw: number; loss: number };
  groups: Group[];
  teams: Record<number, Team>;
  fields: Record<number, Field>;
  rounds: Round[];
  fetchedAt: string;
}

// Hand-checked display names: the API ships shouting caps without accents.
const TEAM_NAMES: Record<number, [string, string]> = {
  1400: ["Acodetti CF", "Acodetti"],
  1401: ["UD Las Palmas A", "Las Palmas A"],
  1402: ["UD Las Palmas B", "Las Palmas B"],
  1403: ["UD Las Palmas C", "Las Palmas C"],
  1404: ["UD Las Palmas D", "Las Palmas D"],
  1405: ["CD Guiniguada", "Guiniguada"],
  1407: ["UD Tamaraceite A", "Tamaraceite A"],
  1408: ["CD U. San Lázaro", "San Lázaro"],
  1409: ["Atlético GC", "Atlético GC"],
  1410: ["AD Huracán", "Huracán"],
  1411: ["Atlético Isleta", "At. Isleta"],
  1412: ["CD Corazón de María A", "Corazón María A"],
  1413: ["Real Club Victoria", "R.C. Victoria"],
  1414: ["CF Unión Viera B", "Unión Viera B"],
  1417: ["CF Unión Viera A", "Unión Viera A"],
  1423: ["Veteranos del Pilar A", "Vet. Pilar A"],
  1424: ["Veteranos del Pilar B", "Vet. Pilar B"],
  1425: ["UD Tamaraceite B", "Tamaraceite B"],
  1427: ["CD Corazón de María B", "Corazón María B"],
};

const ACCENTS: Record<string, string> = {
  batan: "Batán",
  poligono: "Polígono",
  cristobal: "Cristóbal",
  atl: "Atl.",
  huracan: "Huracán",
  lazaro: "Lázaro",
  union: "Unión",
  maria: "María",
  atletico: "Atlético",
  galdar: "Gáldar",
  telde: "Telde",
  miniprebenjamin: "Miniprebenjamín",
  prebenjamin: "Prebenjamín",
  benjamin: "Benjamín",
};
const KEEP_UPPER = new Set(["F7", "F11", "UD", "CD", "CF", "AD", "GC", "II", "III", "C.F.", "C.D."]);
const LOWER = new Set(["de", "del", "la", "las", "los", "el", "y"]);

export function titleCase(raw: string): string {
  const words = raw.trim().replace(/\s+/g, " ").split(" ");
  return words
    .map((w, i) => {
      const up = w.toUpperCase();
      if (KEEP_UPPER.has(up) || /^\d/.test(w) || /^[A-Z]$/.test(w)) return up;
      const bare = w.toLowerCase().replace(/\.$/, "");
      if (ACCENTS[bare]) return ACCENTS[bare];
      // "Naranjo Sosa - Las Arenas": a word after a dash starts a new name.
      if (i > 0 && words[i - 1] !== "-" && LOWER.has(w.toLowerCase())) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(" ");
}

// Keep the team letter with its name ("Veteranos del Pilar A"), so a line break never orphans it.
function glueSuffix(name: string): string {
  return name.replace(/ (\p{Lu})$/u, "\u00a0$1");
}

function initials(name: string): string {
  const skip = /^(ud|cd|cf|ad|c\.?d\.?|c\.?f\.?|de|del|la|las|el|u\.)$/i;
  const parts = name.split(/\s+/).filter((p) => !skip.test(p) && /\p{L}/u.test(p));
  const letters = parts.map((p) => [...p.replace(/^\P{L}+/u, "")][0]).join("");
  return (letters || [...name].slice(0, 2).join("")).slice(0, 3).toUpperCase();
}

function splitDate(iso: string): { date: string | null; time: string | null } {
  // Undated matches come as 0001-01-01 (and byes as 1901-01-01).
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || "");
  if (!m || Number(m[1]) < 2000) return { date: null, time: null };
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { accept: "application/json", "user-agent": "liga-minis/1.0" },
    cf: { cacheTtl: 60 },
    // A hung upstream must fail fast so the backup copy is served instead.
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return (await res.json()) as T;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function fetchLeague(): Promise<League> {
  const [t, days, allFields] = await Promise.all([
    getJson<any>(`/tournaments/${TOURNAMENT_ID}`),
    getJson<any[]>(`/matches/fortournament/${TOURNAMENT_ID}`),
    getJson<any[]>(`/fields`).catch(() => [] as any[]),
  ]);

  const byeIds = new Set<number>(
    (t.teams as any[]).filter((x) => BYE_NAMES.test(String(x.name).trim())).map((x) => x.id),
  );

  const groupOf = new Map<number, number>();
  for (const tg of t.teamGroups as any[]) groupOf.set(tg.idTeam, tg.idGroup);

  const groups: Group[] = (t.groups as any[])
    .slice()
    .sort((a, b) => a.sequenceOrder - b.sequenceOrder || a.id - b.id)
    .map((g, i) => {
      const letter = /grupo\s+([a-z])\b/i.exec(g.name)?.[1]?.toUpperCase() ?? String.fromCharCode(65 + i);
      const teamIds = (t.teamGroups as any[])
        .filter((tg) => tg.idGroup === g.id && !byeIds.has(tg.idTeam))
        .map((tg) => tg.idTeam as number);
      return { id: g.id, name: `Grupo ${letter}`, letter, teams: teamIds };
    });

  const teams: Record<number, Team> = {};
  for (const x of t.teams as any[]) {
    if (byeIds.has(x.id)) continue;
    const [name, short] = TEAM_NAMES[x.id] ?? [titleCase(x.name), titleCase(x.name)];
    teams[x.id] = {
      id: x.id,
      name: glueSuffix(name),
      short: glueSuffix(short),
      initials: initials(name),
      group: groupOf.get(x.id) ?? 0,
      logo: x.logoImgUrl || null,
    };
  }
  for (const g of groups) g.teams.sort((a, b) => teams[a].name.localeCompare(teams[b].name, "es"));

  const fieldInfo = new Map<number, any>();
  for (const f of allFields) fieldInfo.set(f.id, f);

  const fields: Record<number, Field> = {};
  const rounds = new Map<number, Round>();

  for (const day of days) {
    const n = Number(/(\d+)/.exec(day.name)?.[1] ?? day.sequenceOrder);
    let round = rounds.get(n);
    if (!round) {
      round = { n, name: `Jornada ${n}`, matches: [], rests: [] };
      rounds.set(n, round);
    }
    for (const m of day.matches as any[]) {
      const homeBye = byeIds.has(m.idHomeTeam);
      const awayBye = byeIds.has(m.idVisitorTeam);
      if (homeBye || awayBye) {
        const team = homeBye ? m.idVisitorTeam : m.idHomeTeam;
        if (teams[team]) round.rests.push({ group: m.idGroup, team });
        continue;
      }
      const { date, time } = splitDate(m.startTime);
      const fid = m.idField || null;
      if (fid && !fields[fid]) {
        const info = fieldInfo.get(fid) ?? m.field ?? {};
        const area = String(info.address ?? "").trim();
        fields[fid] = {
          id: fid,
          // "BARRIO ATL." is the Barrio Atlántico pitch; the abbreviation also confuses Maps.
          name: titleCase(String(info.name ?? m.field?.name ?? `Campo ${fid}`)).replace(/^Barrio Atl\.(?= |$)/, "Barrio Atlántico"),
          area: area ? titleCase(area) : null,
        };
      }
      round.matches.push({
        id: m.id,
        round: n,
        group: m.idGroup,
        home: m.idHomeTeam,
        away: m.idVisitorTeam,
        field: fid,
        date,
        time,
        duration: Number(m.duration) > 0 ? Number(m.duration) : 60,
        played: m.status === 5,
      });
    }
  }

  const sortedRounds = [...rounds.values()].sort((a, b) => a.n - b.n);
  // A well-formed but empty answer (maintenance, hidden tournament) must not overwrite the backup.
  if (Object.keys(teams).length < 2 || !sortedRounds.some((r) => r.matches.length)) {
    throw new Error("implausible league payload");
  }
  for (const r of sortedRounds) {
    r.matches.sort(
      (a, b) =>
        (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
        (a.time ?? "").localeCompare(b.time ?? "") ||
        a.group - b.group ||
        a.id - b.id,
    );
  }

  const rawName = String(t.name ?? "").trim();
  const season = /(\d{4}\/\d{4})/.exec(rawName)?.[1] ?? null;
  const category = titleCase(rawName.replace(/\d{4}\/\d{4}/, "").trim());

  return {
    id: TOURNAMENT_ID,
    name: rawName,
    season,
    category,
    logo: t.logoImgUrl || null,
    points: { win: t.victoryPoints ?? 3, draw: t.tiePoints ?? 1, loss: t.defeatPoints ?? 0 },
    groups,
    teams,
    fields,
    rounds: sortedRounds,
    fetchedAt: new Date().toISOString(),
  };
}
