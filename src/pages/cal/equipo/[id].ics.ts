import type { APIRoute } from "astro";
import { getLeague } from "../../../lib/league";
import { calendar, matchEvent } from "../../../lib/ics";

export const GET: APIRoute = async ({ params, locals, url }) => {
  let league;
  try {
    ({ league } = await getLeague(locals.cfContext));
  } catch {
    return new Response("Servicio no disponible", { status: 503, headers: { "retry-after": "60" } });
  }
  const id = Number(params.id);
  const team = /^\d+$/.test(params.id ?? "") ? league.teams[id] : undefined;
  if (!team) return new Response("Equipo no encontrado", { status: 404 });
  const now = new Date();
  const events = league.rounds
    .flatMap((r) => r.matches)
    .filter((m) => m.home === id || m.away === id)
    .map((m) => matchEvent(league, m, url.origin, now))
    .filter((e) => e.length);
  return calendar(`${team.name} · ${league.category}`, events);
};
