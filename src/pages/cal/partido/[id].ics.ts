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
  const match = league.rounds.flatMap((r) => r.matches).find((m) => m.id === id);
  if (!match || !match.date || !match.time) return new Response("Partido sin fecha", { status: 404 });
  return calendar("Partido", [matchEvent(league, match, url.origin, new Date())]);
};
