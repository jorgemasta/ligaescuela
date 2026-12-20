// Client enhancements. Pages are server-rendered; this only adds what needs the device:
// picking "my team" in place, the group filter, sheets, share/copy, toasts, and keeping an open tab fresh.

const TEAM_COOKIE = "liga97_team";
const GROUP_COOKIE = "liga97_group";
const REFRESH_MS = 5 * 60 * 1000;
const YEAR = 60 * 60 * 24 * 365;

const main = document.getElementById("main") as HTMLElement;
let loadedAt = Date.now();

function setCookie(name: string, value: string | null) {
  document.cookie =
    value == null ? `${name}=; path=/; max-age=0; samesite=lax` : `${name}=${encodeURIComponent(value)}; path=/; max-age=${YEAR}; samesite=lax`;
}
function getCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

// One-time move of the old app's localStorage preferences into cookies the server can read.
(function migrate() {
  try {
    const team = localStorage.getItem("liga97:team");
    const group = localStorage.getItem("liga97:group");
    if (!team && !group) return;
    localStorage.removeItem("liga97:team");
    localStorage.removeItem("liga97:group");
    if (team && !getCookie(TEAM_COOKIE)) setCookie(TEAM_COOKIE, team);
    if (group && !getCookie(GROUP_COOKIE)) setCookie(GROUP_COOKIE, group);
    if (team) void refresh({ url: location.pathname + location.search });
  } catch {
    /* storage blocked */
  }
})();

/* ---------------- soft refresh: re-render <main> from the server, keep scroll ---------------- */

let refreshing = false;
async function refresh({ url = location.pathname + location.search, focus = null as string | null, quiet = false } = {}) {
  if (refreshing) return;
  refreshing = true;
  try {
    const res = await fetch(url, { headers: { accept: "text/html" }, cache: "no-store" });
    if (!res.ok && res.status !== 404) return;
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const next = doc.getElementById("main");
    if (!next) return;
    // Quiet refreshes never interrupt: skip while a sheet is open or the picker has focus.
    if (quiet && (document.querySelector("dialog[open]") || main.querySelector("[data-pick-form]")?.contains(document.activeElement))) return;
    const y = window.scrollY;
    const hadFocus = main.contains(document.activeElement);
    main.replaceChildren(...[...next.childNodes].map((n) => document.importNode(n, true)));
    document.querySelectorAll("dialog.sheet").forEach((d) => d.remove());
    doc.querySelectorAll("dialog.sheet").forEach((d) => document.body.append(document.importNode(d, true)));
    document.title = doc.title;
    document.body.dataset.boundaries = doc.body.dataset.boundaries ?? "";
    document.body.dataset.today = doc.body.dataset.today ?? "";
    if (url !== location.pathname + location.search) history.replaceState(history.state, "", url);
    window.scrollTo(0, y);
    enhance();
    if (focus) (main.querySelector(focus) as HTMLElement | null)?.focus({ preventScroll: true });
    else if (hadFocus && !quiet) main.focus({ preventScroll: true });
    loadedAt = Date.now();
  } catch {
    /* offline: keep what we have */
  } finally {
    refreshing = false;
  }
}

/* ---------------- my team ---------------- */

document.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  if (!form.matches("[data-pick-form]")) return;
  const btn = (e as SubmitEvent).submitter as HTMLButtonElement | null;
  if (!btn?.value) return;
  e.preventDefault();
  const prev = getCookie(TEAM_COOKIE);
  setCookie(TEAM_COOKIE, btn.value);
  const onHome = location.pathname === "/";
  if (onHome) {
    // Back to the plain home with the new team on top.
    void refresh({ url: "/", focus: "#mine-title" }).then(() => window.scrollTo({ top: 0 }));
    return;
  }
  void refresh({ focus: "[data-open-sheet]" });
  const name = btn.dataset.name ?? "Tu equipo";
  toast(`${name} es ahora tu equipo`, {
    label: "Deshacer",
    run: () => {
      setCookie(TEAM_COOKIE, prev);
      void refresh();
    },
  });
});

/* ---------------- group filter (calendar) ---------------- */

function selectGroup(link: HTMLAnchorElement) {
  const seg = link.closest<HTMLElement>("[data-segmented]");
  if (!seg) return;
  const items = [...seg.querySelectorAll<HTMLAnchorElement>("[data-group]")];
  const group = link.dataset.group ?? "0";
  items.forEach((a) => (a.ariaCurrent = a === link ? "true" : null));
  seg.style.setProperty("--i", String(items.indexOf(link)));
  setCookie(GROUP_COOKIE, group === "0" ? null : group);
  // Every group's list is already in the page: swap which one shows, focus stays on the control.
  document.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== group));
  const sub = document.querySelector<HTMLElement>("[data-round-sub]");
  const text = sub?.dataset[`g${group}`];
  if (sub && text != null) sub.textContent = text;
  const url = new URL(location.href);
  url.searchParams.delete("grupo");
  history.replaceState(history.state, "", url.pathname + url.search);
}

/* ---------------- clicks ---------------- */

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;

  const grp = target.closest<HTMLAnchorElement>("a[data-group]");
  if (grp) {
    e.preventDefault();
    selectGroup(grp);
    return;
  }
  const open = target.closest<HTMLElement>("[data-open-sheet]");
  if (open) {
    const d = document.getElementById(open.dataset.openSheet!) as HTMLDialogElement | null;
    if (d && !d.open) d.showModal();
    return;
  }
  if (target.closest("[data-close-sheet]")) {
    (target.closest("dialog") as HTMLDialogElement | null)?.close();
    return;
  }
  if (target instanceof HTMLDialogElement && target.open) {
    target.close(); // backdrop tap
    return;
  }
  const share = target.closest<HTMLElement>("[data-share]");
  if (share) {
    void doShare(share);
    return;
  }
  const copy = target.closest<HTMLElement>("[data-copy]");
  if (copy) {
    e.preventDefault();
    navigator.clipboard?.writeText(copy.dataset.copy!).then(
      () => toast("Enlace copiado"),
      () => toast("No se pudo copiar"),
    );
    return;
  }
  if (target.closest("[data-toast-action]")) {
    toastAction?.();
    dismissToast();
    return;
  }
  // Back only goes back when the previous page really is the one the link names.
  const back = target.closest<HTMLAnchorElement>("a[data-back]");
  if (back && document.referrer) {
    const ref = new URL(document.referrer);
    if (ref.origin === location.origin && ref.pathname === new URL(back.href).pathname && history.length > 1) {
      e.preventDefault();
      history.back();
    }
  }
});

async function doShare(el: HTMLElement) {
  const url = new URL(el.dataset.shareUrl ?? location.pathname, location.origin).href;
  const data: ShareData = { title: el.dataset.shareTitle ?? document.title, text: el.dataset.shareText, url };
  try {
    if (navigator.share) {
      await navigator.share(data);
      return;
    }
    await navigator.clipboard.writeText(data.text ? `${data.text}\n${url}` : url);
    toast("Copiado para compartir");
  } catch {
    /* user cancelled */
  }
}

/* ---------------- toast ---------------- */

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let toastDeadline = 0;
let toastPaused = 0; // ms left while the tab is hidden
let toastAction: (() => void) | null = null;

function dismissToast() {
  clearTimeout(toastTimer);
  toastAction = null;
  const el = document.querySelector(".toast:not([data-leaving])");
  if (!el) return;
  el.setAttribute("data-leaving", "");
  setTimeout(() => el.remove(), 220);
}
function armToast(ms: number) {
  clearTimeout(toastTimer);
  toastDeadline = Date.now() + ms;
  toastTimer = setTimeout(dismissToast, ms);
}
function toast(text: string, action: { label: string; run: () => void } | null = null) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  const span = document.createElement("span");
  span.textContent = text;
  el.append(span);
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.toastAction = "";
    b.className = "relative min-h-8 flex-none rounded-[4px] px-2.5 font-bold text-sun select-none after:absolute after:inset-x-0 after:-inset-y-1.5 transition-transform duration-160 ease-out active:scale-96";
    b.textContent = action.label;
    el.append(b);
  }
  document.body.append(el);
  toastAction = action?.run ?? null;
  armToast(action ? 5000 : 2600);
}
// The undo window must not run out while the tab is in the background.
document.addEventListener("visibilitychange", () => {
  if (!document.querySelector(".toast:not([data-leaving])")) return;
  if (document.visibilityState === "hidden") {
    clearTimeout(toastTimer);
    toastPaused = Math.max(1500, toastDeadline - Date.now());
  } else if (toastPaused) {
    armToast(toastPaused);
    toastPaused = 0;
  }
});

/* ---------------- per-render enhancements ---------------- */

// Wheel → sideways scroll for horizontal rails (no horizontal wheel on most mice).
function wheelScroll(el: HTMLElement) {
  el.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    },
    { passive: false },
  );
}

// "Mi equipo" carousel: the dots follow the card snapped in view.
function wireAgenda() {
  const track = main.querySelector<HTMLElement>("[data-agenda]");
  if (!track || track.dataset.ready) return;
  track.dataset.ready = "1";
  wheelScroll(track);
  const dots = [...(main.querySelector("[data-agenda-dots]")?.children ?? [])] as HTMLElement[];
  const cards = [...track.children] as HTMLElement[];
  if (!dots.length) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const i = cards.indexOf(e.target as HTMLElement);
        dots.forEach((d, j) => {
          d.classList.toggle("w-4", j === i);
          d.classList.toggle("bg-ink", j === i);
          d.classList.toggle("w-1.5", j !== i);
          d.classList.toggle("bg-line-strong", j !== i);
        });
      }
    },
    { root: track, threshold: 0.6 },
  );
  cards.forEach((c) => io.observe(c));
}

function enhance() {
  wireAgenda();
  // Round strip: centre the current round; the mouse wheel scrolls it sideways.
  const strip = main.querySelector<HTMLElement>("[data-strip]");
  if (strip && !strip.dataset.ready) {
    strip.dataset.ready = "1";
    const active = strip.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) strip.scrollLeft = active.offsetLeft - strip.clientWidth / 2 + active.clientWidth / 2;
    wheelScroll(strip);
  }
}
enhance();

/* ---------------- chrome ---------------- */

const top = document.querySelector<HTMLElement>("[data-top]");
let ticking = false;
window.addEventListener(
  "scroll",
  () => {
    if (ticking || !top) return;
    ticking = true;
    requestAnimationFrame(() => {
      if (window.scrollY > 4) top.dataset.scrolled = "";
      else delete top.dataset.scrolled;
      ticking = false;
    });
  },
  { passive: true },
);

// Keep time-based labels (Ahora, Hoy, Jugado, the next match) and data fresh for tabs left open.
const canary = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Atlantic/Canary",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function nowCanary() {
  const p = Object.fromEntries(canary.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
function due(): boolean {
  if (Date.now() - loadedAt > REFRESH_MS) return true;
  const now = nowCanary();
  if (now.date !== document.body.dataset.today) return true;
  const marks = (document.body.dataset.boundaries ?? "").split(",").filter(Boolean);
  return marks.some((t) => t <= now.time);
}
setInterval(() => {
  if (document.visibilityState === "visible" && due()) void refresh({ quiet: true });
}, 60_000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && due()) void refresh({ quiet: true });
});
// Back/forward cache: a restored page may be hours old.
window.addEventListener("pageshow", (e) => {
  if (e.persisted && due()) void refresh({ quiet: true });
});
