// Port of scripts/save_game.gd (the JSON part; storage is a later step).
//
// The sim is serialized generically: every field of the sim and of the
// objects it holds (PowerNode, PowerLine, the RNG, the noise). A field added
// to the sim later is saved and loaded without touching this file.
//
// JSON has only one number type and no vectors, so values are tagged:
// a finite number -> number (JSON text of a JS number is always exact), a
// non-finite one -> {"f64": hex of the 8 bytes, little-endian}, a bigint
// (the 64-bit RNG state) -> {"int": "123"}, Vec2 -> {"vec2": [x, y]}, an
// array of Vec2 (a path) -> {"vec2s": [x0, y0, x1, ...]}, Map ->
// {"dict": [[key, value], ...]} (keys can be numbers), a plain object ->
// {"rec": [[key, value], ...]}, a class instance -> {"obj": class, "props": {...}}.
import { applyStorms } from "./incidents";
import { PowerLine } from "./power_line";
import { PowerNode } from "./power_node";
import { GodotNoise } from "./noise";
import { Rng } from "./random";
import { Sim } from "./sim";
import { Vec2 } from "./vec2";
import * as Geo from "./geo";

/** A save with another version is ignored (new game), never half-loaded. */
export const VERSION = 1;
/** Not saved: the undo journal points at objects by identity (cleared on
 * load), events are UI messages already shown. */
export const SKIP: readonly string[] = ["journal", "events", "_spawnPosCache", "onAction"];
/** Only these may be created from a file. */
export const CLASSES = ["Sim", "PowerNode", "PowerLine", "RandomNumberGenerator", "FastNoiseLite"] as const;
export const STATES: readonly string[] = ["running", "upgrade", "lost", "won"];

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

// --- Game ------------------------------------------------------------------------

export function toJson(sim: Sim): string {
  return JSON.stringify({ version: VERSION, sim: encode(sim) });
}

/** The sim from a save text, or null if the text is not a usable save of this
 * version. Never changes anything outside the new sim. */
export function fromJson(text: string): Sim | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainObject(data)) return null;
  if (typeof data.version !== "number" || data.version !== VERSION) return null;
  const dec = new Decoder();
  const s = dec.value(data.sim as Json);
  if (dec.error !== "" || !(s instanceof Sim)) return null;
  // A save of a country this build does not know is ignored, never half-loaded.
  // The checks run with the save's own map (the page's country is restored).
  const ok = Geo.withCountry(s.country, () => {
    if (!_plausible(s)) return false;
    s.journal.length = 0;
    s.events.length = 0;
    s.addMissingImports(); // saves from before the imports existed
    // Lines keep the capacity they were built with: saves from before 0.8 would go
    // on with 6 and 8 GW next to new lines of 9 and 18. A storm's cut stays cut.
    for (const l of s.lines.values()) s._applyCapacity(l);
    applyStorms(s);
    // Saves from before totalGreenMade: the closest the old totals give.
    if (s.totalGreenMade < s.totalCurtailed) s.totalGreenMade = s.totalGreen + s.totalCurtailed;
    return true;
  });
  return ok === true ? s : null;
}

/** Catches saves that parse but would break the game (hand-edited, or from a
 * build whose fields meant something else). */
export function _plausible(s: Sim): boolean {
  if (!STATES.includes(s.state) || s.nodes.size === 0) return false;
  for (const [id, n] of s.nodes) {
    if (!(n instanceof PowerNode) || n.id !== id) return false;
  }
  for (const [id, l] of s.lines) {
    if (!(l instanceof PowerLine) || l.id !== id || !s.nodes.has(l.a) || !s.nodes.has(l.b)) return false;
  }
  return true;
}

// --- Encoding --------------------------------------------------------------------

const f64 = new Float64Array(1);
const bytes = new Uint8Array(f64.buffer);

function f64ToHex(x: number): string {
  f64[0] = x;
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

function hexToF64(hex: string): number | null {
  if (!/^[0-9a-fA-F]{16}$/.test(hex)) return null;
  for (let i = 0; i < 8; i++) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return f64[0];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Which fields of an object belong in a save. */
function wanted(name: string): boolean {
  return !SKIP.includes(name);
}

function fieldsOf(o: object): string[] {
  return Object.keys(o).filter(wanted);
}

export function encode(v: unknown): Json {
  if (v === null || v === undefined) return null;
  switch (typeof v) {
    case "boolean":
    case "string":
      return v;
    case "number":
      // Only inf and nan need the bits; JSON text of a finite number is exact.
      return Number.isFinite(v) ? v : { f64: f64ToHex(v) };
    case "bigint":
      return { int: v.toString() };
  }
  if (v instanceof Vec2) return { vec2: [v.x, v.y] };
  if (Array.isArray(v)) {
    if (v.length > 0 && v.every((x) => x instanceof Vec2)) {
      const flat: number[] = [];
      for (const p of v as Vec2[]) flat.push(p.x, p.y);
      return { vec2s: flat };
    }
    return v.map(encode);
  }
  if (v instanceof Map) {
    const pairs: Json[] = [];
    for (const [k, x] of v) pairs.push([encode(k), encode(x)]);
    return { dict: pairs };
  }
  if (v instanceof Rng) {
    // Saved order: an RNG gets its seed before its state.
    return { obj: "RandomNumberGenerator", props: { seed: encode(v.getSeed()), state: encode(v.getState()) } };
  }
  if (v instanceof GodotNoise) {
    return { obj: "FastNoiseLite", props: { noiseType: v.noiseType, seed: v.seed, frequency: v.frequency } };
  }
  if (v instanceof Sim || v instanceof PowerNode || v instanceof PowerLine) {
    const name = v instanceof Sim ? "Sim" : v instanceof PowerNode ? "PowerNode" : "PowerLine";
    const props: Record<string, Json> = {};
    const rec = v as unknown as Record<string, unknown>;
    for (const key of fieldsOf(v)) props[key] = encode(rec[key]);
    return { obj: name, props };
  }
  if (isPlainObject(v)) {
    const pairs: Json[] = [];
    for (const key of Object.keys(v)) pairs.push([key, encode(v[key])]);
    return { rec: pairs };
  }
  throw new Error(`cannot save a ${Object.prototype.toString.call(v)}`);
}

/** What kind of value this is, for the type check on load. */
function typeOf(v: unknown): string {
  if (v === null || v === undefined) return "nil";
  if (typeof v !== "object") return typeof v;
  if (v instanceof Vec2) return "vec2";
  if (Array.isArray(v)) return "array";
  if (v instanceof Map) return "map";
  if (isPlainObject(v)) return "record";
  return "object"; // a class instance: the prototype must match too
}

/** Turns tagged JSON back into values. The first problem sets error and
 * everything after it returns null, so a broken file yields no sim at all. */
export class Decoder {
  error = "";

  fail(msg: string): null {
    if (this.error === "") this.error = msg;
    return null;
  }

  value(j: Json | undefined): unknown {
    if (this.error !== "") return null;
    if (j === undefined) return this.fail("missing value");
    if (j === null || typeof j === "boolean" || typeof j === "string" || typeof j === "number") return j;
    if (Array.isArray(j)) {
      const out: unknown[] = [];
      for (const x of j) out.push(this.value(x));
      return out;
    }
    return this._tagged(j);
  }

  _tagged(d: { [key: string]: Json }): unknown {
    if ("obj" in d) {
      if (typeof d.obj !== "string" || !isPlainObject(d.props)) return this.fail("bad object");
      return this._object(d.obj, d.props as { [key: string]: Json });
    }
    const keys = Object.keys(d);
    if (keys.length !== 1) return this.fail("bad tag");
    const tag = keys[0];
    const v = d[tag];
    switch (tag) {
      case "int":
        if (typeof v === "string" && /^[+-]?\d+$/.test(v)) return BigInt(v);
        break;
      case "f64":
        if (typeof v === "string") {
          const x = hexToF64(v);
          if (x !== null) return x;
        }
        break;
      case "vec2":
        if (this._numbers(v, 2)) return new Vec2((v as number[])[0], (v as number[])[1]);
        break;
      case "vec2s":
        if (this._numbers(v, -1) && (v as number[]).length % 2 === 0) {
          const flat = v as number[];
          const pts: Vec2[] = [];
          for (let i = 0; i < flat.length; i += 2) pts.push(new Vec2(flat[i], flat[i + 1]));
          return pts;
        }
        break;
      case "dict":
        if (Array.isArray(v)) {
          const out = new Map<unknown, unknown>();
          for (const pair of v) {
            if (!Array.isArray(pair) || pair.length !== 2) return this.fail("bad pair");
            out.set(this.value(pair[0]), this.value(pair[1]));
          }
          return out;
        }
        break;
      case "rec":
        if (Array.isArray(v)) {
          const out: Record<string, unknown> = {};
          for (const pair of v) {
            if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") return this.fail("bad pair");
            out[pair[0]] = this.value(pair[1]);
          }
          return out;
        }
        break;
    }
    return this.fail(`bad ${tag}`);
  }

  _numbers(v: Json, count: number): boolean {
    if (!Array.isArray(v) || (count >= 0 && v.length !== count)) return false;
    return v.every((x) => typeof x === "number");
  }

  _object(type: string, props: { [key: string]: Json }): unknown {
    let o: object;
    switch (type) {
      case "Sim":
        o = new Sim();
        break;
      case "PowerNode":
        o = new PowerNode();
        break;
      case "PowerLine":
        o = new PowerLine();
        break;
      case "RandomNumberGenerator": {
        const rng = new Rng();
        // Saved order: an RNG gets its seed before its state.
        for (const key of Object.keys(props)) {
          // As for every object (save_game.gd:262): a field this version does
          // not know is skipped, so a save from a newer version still loads.
          if (key !== "seed" && key !== "state") continue;
          const v = this.value(props[key]);
          if (this.error !== "") return null;
          if (key === "seed" && typeof v === "number") rng.seed(v);
          else if (key === "state" && typeof v === "bigint") rng.setState(v);
          else return this.fail(`type of ${type}.${key}`);
        }
        return rng;
      }
      case "FastNoiseLite": {
        const noise = new GodotNoise();
        for (const key of Object.keys(props)) {
          if (key !== "seed" && key !== "frequency" && key !== "noiseType") continue; // unknown field: skipped, as above
          const v = this.value(props[key]);
          if (this.error !== "") return null;
          if (typeof v !== "number") return this.fail(`type of ${type}.${key}`);
          try {
            if (key === "seed") noise.seed = v;
            else if (key === "frequency") noise.frequency = v;
            else if (key === "noiseType") noise.noiseType = v;
          } catch {
            return this.fail(`bad ${type}.${key}`);
          }
        }
        return noise;
      }
      default:
        return this.fail("not allowed: " + type);
    }
    const known = new Set(fieldsOf(o));
    for (const key of Object.keys(props)) {
      if (!known.has(key)) continue; // field removed since this save was written
      const v = this.value(props[key]);
      if (this.error !== "") return null;
      if (!this._assign(o, key, v)) return this.fail(`type of ${type}.${key}`);
    }
    return o;
  }

  /** Sets o.key = v if the types fit the field. False if they do not. */
  _assign(o: object, key: string, v: unknown): boolean {
    const rec = o as Record<string, unknown>;
    const t = typeOf(rec[key]);
    if (t !== "nil" && typeOf(v) !== t) return false;
    if (t === "object" && Object.getPrototypeOf(v) !== Object.getPrototypeOf(rec[key])) return false;
    rec[key] = v;
    return true;
  }
}
