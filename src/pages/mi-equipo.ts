import type { APIRoute } from "astro";
import { TEAM_COOKIE } from "../lib/view";

// No-JS fallback for the team picker: remember the team, go back to where the form was.
export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const team = String(form.get("team") ?? "");
  const next = String(form.get("next") ?? "/");
  if (/^\d+$/.test(team)) cookies.set(TEAM_COOKIE, team, { path: "/", maxAge: 31536000, sameSite: "lax" });
  const safe = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return redirect(safe === "/" ? "/" : safe, 303);
};
