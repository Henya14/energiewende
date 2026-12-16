// Fakes for the browser APIs the game uses (localStorage, BroadcastChannel,
// Math.random) and the sound output, shared by the tests.
import type { SoundOutput } from "../src/audio/director";
import type { GameDeps } from "../src/game/api";

/** localStorage in memory; `failing` makes setItem throw like a full quota. */
export class FakeStorage {
  map = new Map<string, string>();
  failing = false;
  writes = 0;
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.writes += 1;
    if (this.failing) throw new Error("QuotaExceededError");
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

type FakeChannel = { postMessage(m: unknown): void; onmessage: ((e: { data: unknown }) => void) | null; close(): void };

/** A BroadcastChannel bus: a message reaches every other open channel of the
 * same name (not the sender), as a copy. */
export function channelBus(): NonNullable<GameDeps["channel"]> {
  const open = new Map<string, Set<FakeChannel>>();
  return (name: string) => {
    if (!open.has(name)) open.set(name, new Set());
    const members = open.get(name)!;
    const ch: FakeChannel = {
      onmessage: null,
      postMessage(m: unknown) {
        for (const o of [...members]) if (o !== ch && o.onmessage) o.onmessage({ data: structuredClone(m) });
      },
      close() {
        members.delete(ch);
      },
    };
    members.add(ch);
    return ch;
  };
}

/** Deterministic Math.random stand-in. */
export function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}


/** A SoundOutput that writes down what it was told to play (as "effect:place",
 * "ambient:on", "chord:2" ...); effects go into `played` too. */
export function fakeOutput(played: string[] = [], log: string[] = []): SoundOutput & { log: string[]; wind: (db: number, pitch: number) => void; lastWind: [number, number] } {
  const out = {
    log,
    lastWind: [NaN, NaN] as [number, number],
    effect(name: string) {
      played.push(name);
      log.push(`effect:${name}`);
    },
    ambient(on: boolean) {
      log.push(`ambient:${on ? "on" : "off"}`);
    },
    chord(index: number) {
      log.push(`chord:${index}`);
    },
    wind(db: number, pitch: number) {
      out.lastWind = [db, pitch];
    },
    note(instrument: string, semis: number) {
      log.push(`note:${instrument}:${semis}`);
    },
    release() {
      log.push("release");
    },
  };
  return out;
}
