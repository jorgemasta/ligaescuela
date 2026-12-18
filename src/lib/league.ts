import { fetchLeague, type League } from "./data";

const FRESH_SECONDS = 300; // re-check the official API every 5 minutes
const BACKUP_SECONDS = 60 * 60 * 24 * 30; // keep a last-known-good copy for a month
const CACHE_HOST = "https://liga-minis.cache";

export interface Loaded {
  league: League;
  stale: boolean;
}

// One upstream fetch per 5 minutes per colo; if the official API is down, serve the backup copy.
export async function getLeague(ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Loaded> {
  const cache = (caches as unknown as { default: Cache }).default;
  const freshKey = new Request(`${CACHE_HOST}/league/fresh/v4`);
  const backupKey = new Request(`${CACHE_HOST}/league/backup/v4`);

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
