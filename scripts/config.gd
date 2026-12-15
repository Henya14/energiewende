## All balance numbers in one place. Units: power in GW, energy in GWh,
## time in game hours, money in Mio EUR, distances in map pixels.
extends RefCounted

enum Mode { TOKENS, MONEY }

enum Kind { INDUSTRY, HOUSING, COAL, WIND, SOLAR, BATTERY, HUB }

enum LineSize { SMALL, BIG }

const KIND_NAMES := {
	Kind.INDUSTRY: "Industrie",
	Kind.HOUSING: "Wohngebiet",
	Kind.COAL: "Kohlekraftwerk",
	Kind.WIND: "Windpark",
	Kind.SOLAR: "Solarpark",
	Kind.BATTERY: "Speicher",
	Kind.HUB: "Umspannwerk",
}

# --- Time ---------------------------------------------------------------
const REAL_SECONDS_PER_DAY := 150.0
## Speed buttons: Pause, 0.5x, 1x, 2x.
const SPEEDS := [0.0, 0.5, 1.0, 2.0]
const DAYS_TO_WIN := 7
const START_HOUR := 7.0
const TICK_HOURS := 1.0 / 16.0

# --- Consumers ----------------------------------------------------------
## Hours of total outage until a consumer causes a blackout (game over).
const FAIL_HOURS := 8.0
## Hours of full supply to recover a full pressure ring.
const RECOVER_HOURS := 10.0
## A consumer counts as served above this ratio.
const SERVED_RATIO := 0.97
## Demand grows by this share per game day.
const DEMAND_GROWTH_PER_DAY := 0.05
## Hours between new consumers: every 12 h at the start, then faster and
## faster until every 5 h at the end of the week. No random jitter, so the
## rhythm is easy to learn.
const SPAWN_INTERVAL_START := 12.0
const SPAWN_INTERVAL_END := 5.0
## A new area is announced this many hours before it appears.
const SPAWN_WARNING_HOURS := 3.0

## Housing demand over the day (index = hour). Peaks in the evening.
const HOUSING_CURVE := [0.8, 0.7, 0.6, 0.55, 0.55, 0.6, 0.75, 0.9, 0.9, 0.8, 0.7, 0.7,
	0.75, 0.7, 0.65, 0.7, 0.8, 0.95, 1.15, 1.3, 1.35, 1.3, 1.15, 0.95]

# --- Producers ----------------------------------------------------------
const RATED := {
	Kind.COAL: 9.0,
	Kind.WIND: 5.0,
	Kind.SOLAR: 5.0,
	Kind.BATTERY: 3.0, # charge/discharge power
}
const BATTERY_CAPACITY := 18.0 # GWh
const BUERGER_PV_RATED := 1.5

## Coal: 1 GWh lignite is roughly 1 kt CO2. Budget for the whole week.
const CO2_BUDGET_GWH := 1500.0

# --- Lines --------------------------------------------------------------
const LINE_CAPACITY := { LineSize.SMALL: 3.0, LineSize.BIG: 8.0 }
const LINE_NAMES := { LineSize.SMALL: "Kleine Trasse", LineSize.BIG: "Große Trasse (HGÜ)" }
## Usable share lost per km. HGUE (big) loses less, as in reality.
const LOSS_PER_KM := { LineSize.SMALL: 0.0008, LineSize.BIG: 0.0004 }
const MIN_EFFICIENCY := 0.55
const MAX_PARALLEL := 3
const KM_PER_PX := 1.39

# --- Economy ------------------------------------------------------------
## Inventory keys are shared by both modes. In token mode an item can only be
## built from inventory. In money mode free items are used first, then money.
const START_INVENTORY_TOKENS := {
	"line_small": 4, "line_big": 1, "wind": 2, "solar": 2, "battery": 0, "hub": 1, "buerger_pv": 0,
}
const START_INVENTORY_MONEY := {
	"line_small": 0, "line_big": 0, "wind": 0, "solar": 0, "battery": 0, "hub": 0, "buerger_pv": 0,
}
const START_MONEY := 120.0
const PRICE := {
	"line_small": 3.0, "line_big": 9.0, "wind": 22.0, "solar": 14.0, "battery": 28.0, "hub": 4.0,
}
## Line price per km on top of the base price.
const LINE_PRICE_PER_KM := { LineSize.SMALL: 0.01, LineSize.BIG: 0.025 }
const REFUND_SHARE := 0.5
## Revenue per GWh delivered and fuel cost per GWh coal.
const REVENUE_PER_GWH := 0.12
const COAL_FUEL_PER_GWH := 0.05

## Reward when the player shuts a coal plant down.
const COAL_SHUTDOWN_REWARD := { "line_small": 2, "wind": 1 }
const COAL_SHUTDOWN_MONEY := 40.0

# --- Upgrades -----------------------------------------------------------
const UPGRADES := [
	{ "id": "small_lines", "title": "+3 kleine Trassen", "text": "Viele Wege, wenig Kapazität je Weg.", "give": { "line_small": 3 } },
	{ "id": "big_line", "title": "+1 große Trasse (HGÜ)", "text": "Ein Weg, viel Kapazität, wenig Verlust.", "give": { "line_big": 1 } },
	{ "id": "wind", "title": "+2 Windparks", "text": "Stark im Norden und auf See.", "give": { "wind": 2 } },
	{ "id": "solar", "title": "+2 Solarparks", "text": "Stark im Süden, nachts nichts.", "give": { "solar": 2 } },
	{ "id": "battery", "title": "+1 Speicher", "text": "Lädt mit Überschuss, hilft nachts.", "give": { "battery": 1 } },
	{ "id": "hubs", "title": "+2 Umspannwerke", "text": "Knotenpunkte für Umwege und Verteilung.", "give": { "hub": 2 } },
	{ "id": "buerger_pv", "title": "Bürger-PV", "text": "Dächer eines Wohngebiets: senkt den Bedarf am Tag.", "give": { "buerger_pv": 1 } },
	{ "id": "solar_research", "title": "Solarforschung", "text": "Alle Solarparks +20 %.", "solar_mult": 0.2 },
	{ "id": "wind_research", "title": "Größere Rotoren", "text": "Alle Windparks +15 %.", "wind_mult": 0.15 },
	{ "id": "cables", "title": "Hochtemperaturseile", "text": "Kleine Trassen +1 GW Kapazität.", "small_bonus": 1.0 },
	{ "id": "grant", "title": "Förderprogramm", "text": "+45 Mio € für den Netzausbau.", "money": 45.0, "money_only": true },
]

# --- Colors (Mini-Metro-like flat palette) --------------------------------
const C_SEA := Color("dbe6ea")
const C_LAND := Color("f6f3ec")
const C_BORDER := Color("c9c1b2")
const C_MOUNTAIN := Color("ddd5c6")
const C_INK := Color("2b2f36")
const C_INK_SOFT := Color("6b7079")
const C_LINE_SMALL := Color("5a6270")
const C_LINE_BIG := Color("22262d")
const C_GREEN := Color("2fae7a")
const C_STORAGE := Color("8a6fd1")
const C_COAL := Color("8c6d5a")
const C_DANGER := Color("e0483e")
const C_WIND := Color("2d9cb3")
const C_SOLAR := Color("f0a32a")
const C_NIGHT := Color(0.09, 0.12, 0.25)
