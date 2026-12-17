// Share the grid you built (tester Sven: "show off my setup for a country's
// map", e.g. on WhatsApp). Two parts, sent together through the phone's share
// menu:
//   - a picture (map + caption bar), drawn by src/map/share_image.ts,
//   - a link whose #netz=... code holds the build, so a friend can open it
//     and look at the map read-only (Game.openShared).
//
// The code is NOT the save (src/sim/save.ts): a whole save is ~12,000 chars
// as a link and changes whenever a sim field does. A share keeps only what
// the map needs to draw the build (country, places, lines and their paths,
// the result) in a small format of its own (~1,400 chars), deflated and
// base64url. SHARE_VERSION goes up only when old codes can no longer be read.
//
// Nothing here writes to storage. Opening a shared link must never touch
// the viewer's own save, highscores or badges (see Game.openShared).
import { L } from "../i18n";
import * as Config from "../sim/config";
import { countryById } from "../sim/countries";
import { countryName } from "./daily";
import * as Geo from "../sim/geo";
import { PowerLine } from "../sim/power_line";
import { PowerNode } from "../sim/power_node";
import { Sim } from "../sim/sim";
import { Vec2 } from "../sim/vec2";

export const SHARE_VERSION = 1;
/** The hash key of a share link: https://.../#netz=<code>. */
export const SHARE_HASH = "netz";
/** Limits a code must stay within (a hand-made link cannot make the page hang). */
export const MAX_CODE_CHARS = 20000;
export const MAX_JSON_BYTES = 200000;
export const MAX_NODES = 400;
export const MAX_LINES = 800;
export const MAX_PATH_POINTS = 200;
export const MAX_NAME = 40;
/** Coordinates are design pixels; the board is ~1280 x 720. */
const COORD_MIN = -2000;
const COORD_MAX = 4000;
const LABEL_SIDES = ["below", "left", "right", "above"] as const;

/** What the caption says about the game. */
export interface ShareResult {
  day: number;
  /** Green share of all power delivered so far, 0..100. */
  green: number;
  /** Only at the end of a game: the rating (0..100) and its label. */
  score?: number;
  label?: string;
  won?: boolean;
}

/** Node: kind, x, y, name, label side index, baseDemand*10, rated*10,
 * capacity*10, siteFactor*100, rooftopPv*10. */
export type SnapNode = [number, number, number, string, number, number, number, number, number, number];
/** Line: index of a, index of b, size, flags (1 auto, 2 prebuilt), the path
 * between the two ends as x0, y0, x1, y1, ... */
export type SnapLine = [number, number, number, number, number[]];

export interface ShareSnap {
  v: number;
  c: string;
  r: ShareResult;
  n: SnapNode[];
  l: SnapLine[];
}

/** The result of the game as the caption shows it. score: from the end screen. */
export function resultOf(sim: Sim, end?: { score: number; label: string; won: boolean }): ShareResult {
  const green = sim.totalDelivered > 0 ? Math.round((100 * sim.totalGreen) / sim.totalDelivered) : 0;
  const r: ShareResult = { day: Math.min(sim.day(), Config.DAYS_TO_WIN), green: clampInt(green, 0, 100) };
  if (end !== undefined) {
    r.score = clampInt(Math.round(end.score), 0, 100);
    r.label = end.label.slice(0, MAX_NAME);
    r.won = end.won;
  }
  return r;
}

export function snapOf(sim: Sim, result: ShareResult): ShareSnap {
  const index = new Map<number, number>();
  const n: SnapNode[] = [];
  for (const node of sim.nodes.values()) {
    index.set(node.id, n.length);
    const side = LABEL_SIDES.indexOf(node.labelSide as (typeof LABEL_SIDES)[number]);
    n.push([
      node.kind,
      Math.round(node.pos.x),
      Math.round(node.pos.y),
      node.name.slice(0, MAX_NAME),
      side < 0 ? 0 : side,
      Math.round(node.baseDemand * 10),
      Math.round(node.rated * 10),
      Math.round(node.capacity * 10),
      Math.round(node.siteFactor * 100),
      Math.round(node.rooftopPv * 10),
    ]);
  }
  const l: SnapLine[] = [];
  for (const line of sim.lines.values()) {
    const a = index.get(line.a);
    const b = index.get(line.b);
    if (a === undefined || b === undefined) continue;
    const inner: number[] = [];
    for (const p of line.path.slice(1, -1)) inner.push(Math.round(p.x), Math.round(p.y));
    l.push([a, b, line.size, (line.auto ? 1 : 0) | (line.prebuilt ? 2 : 0), inner]);
  }
  return { v: SHARE_VERSION, c: sim.country, r: { ...result }, n, l };
}

// --- Checking a code from outside -------------------------------------------------

const isInt = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
const clampInt = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(x) ? x : lo)));

/** The snapshot if `data` is a well-formed share of this version for a country
 * this build knows; else null. Every value is checked: the code comes from a
 * link anyone can make. */
export function checkSnap(data: unknown): ShareSnap | null {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.v !== SHARE_VERSION || typeof d.c !== "string" || countryById(d.c) === null) return null;
  const r = d.r as Record<string, unknown> | null;
  if (r === null || typeof r !== "object" || Array.isArray(r)) return null;
  if (!isInt(r.day, 1, 99) || !isInt(r.green, 0, 100)) return null;
  const result: ShareResult = { day: r.day, green: r.green };
  if (r.score !== undefined) {
    if (!isInt(r.score, 0, 100) || typeof r.label !== "string" || r.label.length > MAX_NAME || typeof r.won !== "boolean") return null;
    result.score = r.score;
    result.label = r.label;
    result.won = r.won;
  }
  if (!Array.isArray(d.n) || !Array.isArray(d.l) || d.n.length === 0 || d.n.length > MAX_NODES || d.l.length > MAX_LINES) return null;
  const kinds = Object.values(Config.Kind) as number[];
  const nodes: SnapNode[] = [];
  for (const x of d.n as unknown[]) {
    if (!Array.isArray(x) || x.length !== 10) return null;
    const [kind, px, py, name, side, demand, rated, cap, site, roof] = x as unknown[];
    if (!isInt(kind, 0, 99) || !kinds.includes(kind)) return null;
    if (!isInt(px, COORD_MIN, COORD_MAX) || !isInt(py, COORD_MIN, COORD_MAX)) return null;
    if (typeof name !== "string" || name.length > MAX_NAME || !isInt(side, 0, LABEL_SIDES.length - 1)) return null;
    if (!isInt(demand, 0, 10000) || !isInt(rated, 0, 10000) || !isInt(cap, 0, 100000) || !isInt(site, 0, 1000) || !isInt(roof, 0, 10000)) return null;
    nodes.push([kind, px, py, name, side, demand, rated, cap, site, roof]);
  }
  const lines: SnapLine[] = [];
  const sizes = Object.values(Config.LineSize) as number[];
  for (const x of d.l as unknown[]) {
    if (!Array.isArray(x) || x.length !== 5) return null;
    const [a, b, size, flags, path] = x as unknown[];
    if (!isInt(a, 0, nodes.length - 1) || !isInt(b, 0, nodes.length - 1) || a === b) return null;
    if (!isInt(size, 0, 9) || !sizes.includes(size) || !isInt(flags, 0, 3)) return null;
    if (!Array.isArray(path) || path.length % 2 !== 0 || path.length > 2 * MAX_PATH_POINTS) return null;
    for (const v of path) if (!isInt(v, COORD_MIN, COORD_MAX)) return null;
    lines.push([a, b, size, flags, path as number[]]);
  }
  return { v: SHARE_VERSION, c: d.c, r: result, n: nodes, l: lines };
}

/** A sim that shows the shared build (never played: Game.openShared keeps it
 * still). Built on a fresh game of the country, so every field the map reads
 * has its normal value; the places and lines are the shared ones. Null when
 * the country is unknown (checkSnap already refuses those). */
export function simFromSnap(snap: ShareSnap): Sim | null {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 1, snap.c);
  return Geo.withCountry(snap.c, () => {
    s.nodes.clear();
    s.lines.clear();
    const ids: number[] = [];
    for (const [kind, x, y, name, side, demand, rated, cap, site, roof] of snap.n) {
      const n = new PowerNode();
      n.id = s._nextId++;
      n.kind = kind;
      n.pos = new Vec2(x, y);
      n.name = name;
      n.labelSide = LABEL_SIDES[side];
      n.baseDemand = demand / 10;
      n.rated = rated / 10;
      n.capacity = cap / 10;
      n.siteFactor = site / 100;
      n.rooftopPv = roof / 10;
      n.exportLeft = s.exportDayGwh();
      s.nodes.set(n.id, n);
      ids.push(n.id);
    }
    for (const [a, b, size, flags, inner] of snap.l) {
      const l = new PowerLine();
      l.id = s._nextId++;
      l.a = ids[a];
      l.b = ids[b];
      l.size = size;
      l.auto = (flags & 1) !== 0;
      l.prebuilt = (flags & 2) !== 0;
      const path = [s.nodes.get(l.a)!.pos];
      for (let i = 0; i < inner.length; i += 2) path.push(new Vec2(inner[i], inner[i + 1]));
      path.push(s.nodes.get(l.b)!.pos);
      l.path = path;
      let len = 0;
      for (let i = 1; i < path.length; i++) len += path[i].distanceTo(path[i - 1]);
      l.lengthPx = len;
      s.lines.set(l.id, l);
    }
    for (const l of s.lines.values()) s._applyCapacity(l);
    // Only what was built: no city still to come ("Bald: ..."), no stock
    // to build with (the fresh game's tokens are not the sharer's).
    s.spawnPool = [];
    s.inventory = {};
    // Midday of the shared day: the map is light, and one solve gives the
    // lines their flow (colours, beads) as in a running game.
    s.hourTotal = (snap.r.day - 1) * 24 + 12;
    s.solve(Config.TICK_HOURS);
    s.events.length = 0;
    return s;
  });
}

// --- The code in the link -----------------------------------------------------------

/** Browsers and Node 18+ have CompressionStream with this format. */
type Codec = "deflate-raw";

async function pipe(bytes: Uint8Array, stream: ReadableWritablePair<Uint8Array, BufferSource>, limit: number): Promise<Uint8Array | null> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  const reader = out.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // A tiny code can inflate to gigabytes: stop reading past the limit.
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export async function encodeSnap(snap: ShareSnap): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(snap));
  const z = await pipe(json, new CompressionStream("deflate-raw" satisfies Codec), Number.MAX_SAFE_INTEGER);
  return toBase64Url(z!);
}

/** The snapshot in a code, or null when the code is broken, too big, of
 * another version or for an unknown country. Never throws. */
export async function decodeSnap(code: string): Promise<ShareSnap | null> {
  if (code.length === 0 || code.length > MAX_CODE_CHARS) return null;
  const bytes = fromBase64Url(code);
  if (bytes === null) return null;
  try {
    const json = await pipe(bytes, new DecompressionStream("deflate-raw" satisfies Codec), MAX_JSON_BYTES);
    if (json === null) return null;
    return checkSnap(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json)));
  } catch {
    return null;
  }
}

/** The page's address with the code in the hash (the code never reaches a server). */
export function shareUrl(page: string, code: string): string {
  const base = page.split("#")[0];
  return `${base}#${SHARE_HASH}=${code}`;
}

/** The code in a location hash ("#netz=..."), or null when there is none. */
export function codeFromHash(hash: string): string | null {
  const m = /^#?netz=([A-Za-z0-9_-]+)$/.exec(hash);
  return m === null ? null : m[1];
}

/** Opens the code of each new hash, newest first: a code that is still
 * decoding when a newer one comes in opens nothing (two links tapped in a
 * row show the second, never the first over it). */
export function hashOpener(decode: (code: string) => Promise<ShareSnap | null>, open: (snap: ShareSnap | null) => void): (hash: string) => Promise<void> {
  let seq = 0;
  return async (hash: string) => {
    const code = codeFromHash(hash);
    if (code === null) return;
    const mine = ++seq;
    const snap = await decode(code);
    if (mine === seq) open(snap);
  };
}

// --- Words -------------------------------------------------------------------------

/** One line for the picture and the message, e.g. "Deutschland · Tag 7 · 82/100 · 74 % grün". */
export function captionLine(country: string, r: ShareResult): string {
  const parts = [countryName(country), L(`Tag ${r.day}`, `Day ${r.day}`)];
  if (r.score !== undefined) parts.push(L(`${r.score}/100`, `${r.score}/100`));
  parts.push(L(`${r.green} % grün`, `${r.green} % green`));
  return parts.join(" · ");
}

/** The text next to picture and link in the message. */
export function shareText(country: string, r: ShareResult): string {
  const head = r.score !== undefined ? L("Mein Stromnetz in Energiewende:", "My power grid in Energiewende:") : L("Mein Stromnetz in Energiewende, noch im Bau:", "My power grid in Energiewende, still building:");
  return `${head} ${captionLine(country, r)}`;
}

// --- Sending -----------------------------------------------------------------------

export interface SharePayload {
  file: File;
  text: string;
  url: string;
}

/** What the browser offers (navigator, a link click for the download, the clipboard). */
export interface ShareDeps {
  share?: (data: { files?: File[]; text?: string; url?: string; title?: string }) => Promise<void>;
  canShare?: (data: { files?: File[] }) => boolean;
  download: (file: File) => void;
  copy?: (text: string) => Promise<void>;
}

export type ShareOutcome = "shared" | "cancelled" | "downloaded" | "failed";

/** Sends picture and link: the share menu where it takes files (phones),
 * else the picture is downloaded and the link copied (laptops). A closed
 * share menu is "cancelled", not a reason to download. */
export async function sendShare(p: SharePayload, deps: ShareDeps): Promise<{ outcome: ShareOutcome; copied: boolean }> {
  if (deps.share !== undefined && deps.canShare?.({ files: [p.file] }) === true) {
    try {
      // url in the text as well: WhatsApp on Android drops the url field when files come along.
      await deps.share({ files: [p.file], text: `${p.text}\n${p.url}`, title: "Energiewende" });
      return { outcome: "shared", copied: false };
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return { outcome: "cancelled", copied: false };
      // NotAllowedError (no user gesture left) and the like: fall back to the download.
    }
  }
  let copied = false;
  try {
    deps.download(p.file);
  } catch {
    return { outcome: "failed", copied: false };
  }
  if (deps.copy !== undefined) {
    try {
      await deps.copy(p.url);
      copied = true;
    } catch {
      copied = false;
    }
  }
  return { outcome: "downloaded", copied };
}

/** File name of the picture, e.g. energiewende-deutschland-tag7.png. */
export function fileName(country: string, r: ShareResult): string {
  const slug = countryName(country)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `energiewende-${slug}-${L("tag", "day")}${r.day}.png`;
}
