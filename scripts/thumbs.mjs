// One-off: writes small WebP crests (public/logos/<teamId>.webp, liga.webp) and the PWA icons.
// The upstream logos are 100–700 KB originals shown at 22–72 px. Re-run when a team changes its crest:
//   node scripts/thumbs.mjs
// sharp comes with wrangler's dependencies; no extra install needed.
import sharp from "sharp";
import { mkdir, readFile } from "node:fs/promises";

const API = "https://tusligascanarias.mygol.es/api/tournaments/97";
const UPLOAD = "https://tusligascanarias.mygol.es/upload/";
const out = new URL("../public/", import.meta.url);
await mkdir(new URL("logos/", out), { recursive: true });
await mkdir(new URL("icons/", out), { recursive: true });

async function thumb(path, file, size) {
  const res = await fetch(UPLOAD + path.replace(/^\/+/, ""));
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await sharp(buf)
    .trim({ threshold: 4 })
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 })
    .toFile(new URL(`logos/${file}`, out).pathname);
}

const t = await (await fetch(API, { headers: { accept: "application/json" } })).json();
if (t.logoImgUrl) await thumb(t.logoImgUrl, "liga.webp", 72);
for (const team of t.teams) {
  if (!team.logoImgUrl || /^descansa$/i.test(String(team.name).trim())) continue;
  await thumb(team.logoImgUrl, `${team.id}.webp`, 144).catch((e) => console.warn(team.id, e.message));
}

// PWA / home-screen icons from the favicon (maskable: ball inside the 80% safe zone).
const svg = (await readFile(new URL("favicon.svg", out), "utf8")).trim();
const square = svg.replace('rx="16"', 'rx="0"');
const icon = (src, size, file) => sharp(Buffer.from(src), { density: 600 }).resize(size, size).png().toFile(new URL(`icons/${file}`, out).pathname);
await icon(square, 180, "apple-touch-icon.png");
await icon(svg, 192, "icon-192.png");
await icon(svg, 512, "icon-512.png");
const maskable = square.replace(/<circle cx="32" cy="32" r="17"/, '<circle cx="32" cy="32" r="14"').replace(/(<path d="M32 22\.5)/, '<g transform="translate(32 32) scale(.82) translate(-32 -32)">$1').replace(/<\/svg>$/, "</g></svg>");
await icon(maskable, 512, "icon-maskable-512.png");
console.log("ok");
