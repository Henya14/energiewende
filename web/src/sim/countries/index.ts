// The playable countries, in the order the start screen shows them.
import { DE } from "./de";
import type { Country } from "./types";

export const COUNTRIES: readonly Country[] = [DE];

export function countryById(id: string): Country | null {
  return COUNTRIES.find((c) => c.id === id) ?? null;
}
