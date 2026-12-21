// One playable country: its map, places, border points and special rule.
// Pure data in lon/lat; geo.ts projects it onto the board. Positions of
// zones are lon/lat too, their radius is in board pixels (like before).
export type LonLat = readonly [number, number];

export interface CountryZone {
  name: string;
  kind: number;
  lon: number;
  lat: number;
  /** Board pixels. */
  radius: number;
  factor: number;
  offshore?: boolean;
}

export interface CountryMountain {
  name: string;
  /** A polygon, or an ellipse [lon, lat, rx, ry] in degrees. */
  poly?: readonly LonLat[];
  ellipse?: readonly [number, number, number, number];
}

export interface CountryPlace {
  name: string;
  kind: number;
  lon: number;
  lat: number;
  demand?: number;
  tier: number;
  label?: string;
  /** Always the first new place of this day (Palma on day 6). */
  fromDay?: number;
}

export interface BorderPoint {
  name: string;
  lon: number;
  lat: number;
  label?: string;
  /** Only with this game's rules: the Godot traces know the old points only. */
  newRules?: boolean;
}

/** Special rules (sim/rules.ts). "none": the basic game. */
export type RuleId = "none" | "pumped" | "seacable" | "nuclear" | "heatwave" | "teatime" | "coalexit" | "latedinner" | "finale";

export interface Country {
  id: string;
  /** "Deutschland" */
  name: string;
  /** "in Deutschland" style phrase is built from name; adjective-free texts only. */
  rule: RuleId;
  /** The finale: several rules at once (`rule` is then "finale"). */
  rules?: readonly RuleId[];
  /** Fixed days of the heat wave; default: two drawn days. */
  heatDays?: readonly number[];
  /** Fixed maintenance day per AKW name; default: drawn. */
  offDays?: Readonly<Record<string, number>>;
  /** Title and one sentence for the start screen. */
  ruleTitle: string;
  blurb: string;
  /** Projection: x = (lon - lon0) * k * cosLat + originX, y = (lat0 - lat) * k + originY. */
  proj: { lon0: number; lat0: number; k: number; cosLat: number; originX: number; originY: number };
  outline: readonly LonLat[];
  /** More land parts (islands); building works on every part. */
  islands?: readonly (readonly LonLat[])[];
  seas: readonly (readonly LonLat[])[];
  rivers: readonly (readonly LonLat[])[];
  mountains: readonly CountryMountain[];
  zones: readonly CountryZone[];
  places: readonly CountryPlace[];
  borders: readonly BorderPoint[];
  startLines: readonly (readonly [string, string, number])[];
  /** Spawn regions: north at or above, south below these latitudes. */
  regions: { northFromLat: number; southBelowLat: number };
  /** Base yield by latitude between southLat and northLat. */
  climate: { northLat: number; southLat: number; windSouth: number; windNorth: number; sunSouth: number; sunNorth: number };
  /** Balance per country; missing values use Config. */
  balance?: {
    /** GWh for the week (the special rule may scale it). */
    co2Budget?: number;
    /** GWh a border point takes abroad per day. */
    exportDayGwh?: number;
    /** The daily import and export of this many border points, shared by
     * all of them: more points are more ways, not more power. */
    sharedDayPoints?: number;
    /** Added to Config.START_INVENTORY_TOKENS (e.g. more HGÜ for islands). */
    startInventory?: Partial<Record<string, number>>;
    /** Henrik, 2026-12-17: the smart bot should win about 6 of 8. Added on
     * top under the new rules only, so the classic golden traces stay. */
    newRulesInventory?: Partial<Record<string, number>>;
    /** Homes' demand factor in the Dunkelflaute (new rules); default Config.LULL_COLD. */
    lullCold?: number;
    /** Factor on the CO₂ budget under the new rules (default 1). */
    co2NewRules?: number;
    /** Green share of the week for the full green points (score.ts); default
     * GREEN_FULL. Lower where the start makes 90 % impossible. */
    greenFull?: number;
    /** Extra ct the power price falls per hour (new rules; default 0). */
    priceFallMore?: number;
  };
}
