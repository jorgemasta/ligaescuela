import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getLeague } from "../../lib/league";
import { UPLOAD } from "../../lib/data";

// Crests are pre-sized to 144px WebP in public/logos (scripts/thumbs.mjs, ~5 KB each instead of
// 100–700 KB originals). A team that appears later falls back to proxying the original.
export const GET: APIRoute = async ({ params, url, locals }) => {
  const key = params.id ?? "";
  if (!/^(\d+|liga)$/.test(key)) return new Response("Not found", { status: 404 });

  const assets = (env as unknown as { ASSETS: Fetcher }).ASSETS;
  const thumb = await assets.fetch(new Request(new URL(`/logos/${key}.webp`, url)));
  if (thumb.ok && (thumb.headers.get("content-type") ?? "").startsWith("image/")) {
    return new Response(thumb.body, {
      headers: { "content-type": "image/webp", "cache-control": "public, max-age=604800, stale-while-revalidate=2592000" },
    });
  }

  let path: string | null = null;
  try {
    const { league } = await getLeague(locals.cfContext);
    path = key === "liga" ? league.logo : (league.teams[Number(key)]?.logo ?? null);
  } catch {
    return new Response("Servicio no disponible", { status: 503, headers: { "retry-after": "60" } });
  }
  if (!path) return new Response("Not found", { status: 404 });
  const res = await fetch(UPLOAD + path.replace(/^\/+/, ""), {
    cf: { cacheEverything: true, cacheTtl: 60 * 60 * 24 * 7 },
    signal: AbortSignal.timeout(6000),
  } as RequestInit);
  if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return new Response("Not found", { status: 404 });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "image/jpeg",
      "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
};
