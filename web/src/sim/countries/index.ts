// The playable countries, in the order the start screen shows them.
import { AT } from "./at";
import { DE } from "./de";
import { DK } from "./dk";
import { FR } from "./fr";
import { GB } from "./gb";
import { IT } from "./it";
import { PL } from "./pl";
import type { Country } from "./types";

export const COUNTRIES: readonly Country[] = [DE, AT, DK, FR, IT, GB, PL];

export function countryById(id: string): Country | null {
  return COUNTRIES.find((c) => c.id === id) ?? null;
}
