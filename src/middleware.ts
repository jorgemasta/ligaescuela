import { defineMiddleware } from "astro:middleware";
import { getLeague } from "./lib/league";
import { makeView, TEAM_COOKIE } from "./lib/view";

// Pages need the league; endpoints (logos, calendars, API) load it themselves or not at all.
const ENDPOINT = /^\/(logo|cal|api|mi-equipo)(\/|$)/;

export const onRequest = defineMiddleware(async (ctx, next) => {
  if (ENDPOINT.test(ctx.url.pathname)) return next();
  try {
    const { league, stale } = await getLeague(ctx.locals.cfContext);
    const team = Number(ctx.cookies.get(TEAM_COOKIE)?.value);
    ctx.locals.view = makeView(league, stale, Number.isFinite(team) && team > 0 ? team : null);
  } catch {
    // Upstream down and no backup copy in this colo.
    return new Response(
      "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Liga no disponible</title><p style='font:16px system-ui;padding:24px'>No podemos cargar los datos de la liga ahora mismo. Vuelve a intentarlo en unos minutos.</p>",
      { status: 503, headers: { "content-type": "text/html; charset=utf-8", "retry-after": "60" } },
    );
  }
  const res = await next();
  if ((res.headers.get("content-type") ?? "").startsWith("text/html")) {
    res.headers.set("cache-control", "private, no-cache");
    res.headers.set("x-content-type-options", "nosniff");
    res.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  }
  return res;
});
