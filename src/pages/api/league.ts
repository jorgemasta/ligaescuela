import type { APIRoute } from "astro";
import { getLeague } from "../../lib/league";

export const GET: APIRoute = async ({ locals }) => {
  try {
    const { league, stale } = await getLeague(locals.cfContext);
    return new Response(JSON.stringify({ league, stale }), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=60",
        "access-control-allow-origin": "*",
      },
    });
  } catch {
    return new Response("Servicio no disponible", { status: 503, headers: { "retry-after": "60" } });
  }
};
