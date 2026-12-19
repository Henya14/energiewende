// Port of the storage part of scripts/save_game.gd for the browser: the save
// and the settings live in localStorage. One setItem is the atomic write: it
// either replaces the whole value or throws (quota, private mode) and leaves
// the old value as it was, so a failed write never leaves half a save.
// Godot saves (user://savegame.json) are not migrated: other key, other place.
import { fromJson, toJson } from "../sim/save";
import type { Sim } from "../sim/sim";
import type { GameDeps, Settings } from "./api";
import * as Config from "../sim/config";
import { countryById } from "../sim/countries";
import { isPickableStyle } from "../scenery/styles";

export const SAVE_KEY = "energiewende.save.v2";
export const SETTINGS_KEY = "energiewende.settings.v2";
export const DEFAULT_SETTINGS: Readonly<Settings> = { sound: true, details: false, country: "de", style: "original", styleChosen: false };

export type StorageLike = NonNullable<GameDeps["storage"]>;

/** The stored text, or null when there is none or the storage refuses. */
export function readText(storage: StorageLike | null, key: string): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes the whole text in one step. False (old value untouched) when the storage refuses. */
export function writeText(storage: StorageLike | null, key: string, text: string): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

export function saveGame(storage: StorageLike | null, sim: Sim): boolean {
  return writeText(storage, SAVE_KEY, toJson(sim));
}

/** The saved game, or null if there is none or it is not a usable save. */
export function loadGame(storage: StorageLike | null): Sim | null {
  const text = readText(storage, SAVE_KEY);
  return text === null ? null : fromJson(text);
}

/** A saved game worth continuing: still running or at the evening pick. */
export function loadContinuable(storage: StorageLike | null): Sim | null {
  const s = loadGame(storage);
  // Mode B (budget) is gone: its saves are not continued.
  return s !== null && s.mode === Config.Mode.TOKENS && (s.state === "running" || s.state === "upgrade") ? s : null;
}

/** Settings, each value falling back to its default when missing or of the wrong type. */
export function loadSettings(storage: StorageLike | null): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  const text = readText(storage, SETTINGS_KEY);
  if (text === null) return out;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return out;
  }
  if (data !== null && typeof data === "object" && !Array.isArray(data)) {
    const d = data as Record<string, unknown>;
    if (typeof d.sound === typeof out.sound) out.sound = d.sound as boolean;
    if (typeof d.details === typeof out.details) out.details = d.details as boolean;
    if (typeof d.country === "string" && countryById(d.country) !== null) out.country = d.country;
    if (typeof d.style === "string" && isPickableStyle(d.style)) out.style = d.style;
    if (typeof d.styleChosen === "boolean") out.styleChosen = d.styleChosen;
  }
  return out;
}

export function saveSettings(storage: StorageLike | null, settings: Settings): boolean {
  return writeText(storage, SETTINGS_KEY, JSON.stringify(settings));
}
