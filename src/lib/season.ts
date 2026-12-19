// One team's season, round by round: its match (or its rest) in every round, with a state.
import type { Match } from "./data";
import type { View } from "./view";

export type Slot =
  | { n: number; kind: "match"; m: Match; home: boolean; opp: number; state: "past" | "live" | "next" | "dated" | "tbd" }
  | { n: number; kind: "rest"; state: "past" | "dated" | "tbd" };

export function season(v: View, id: number) {
  const next = v.nextMatchFor(id);
  const rests = new Set(v.restRounds(id));
  const slots: Slot[] = [];
  for (const r of v.league.rounds) {
    const m = r.matches.find((x) => x.home === id || x.away === id);
    if (m) {
      const state = v.isLive(m) ? "live" : v.isPast(m) ? "past" : m === next ? "next" : m.date ? "dated" : "tbd";
      slots.push({ n: r.n, kind: "match", m, home: m.home === id, opp: m.home === id ? m.away : m.home, state });
    } else if (rests.has(r.n)) {
      const st = v.roundState(r);
      slots.push({ n: r.n, kind: "rest", state: st === "done" ? "past" : st });
    }
  }
  const matches = slots.filter((s) => s.kind === "match") as Extract<Slot, { kind: "match" }>[];
  const played = matches.filter((s) => s.state === "past");
  return {
    next,
    slots,
    matches,
    played,
    upcoming: matches.filter((s) => s.state !== "past"),
    home: matches.filter((s) => s.home).length,
    rests: slots.filter((s) => s.kind === "rest").length,
  };
}
