## All balance numbers in one place. Units: power in GW, energy in GWh,
## time in game hours, money in Mio EUR, distances in map pixels.
extends RefCounted

enum Mode { TOKENS, MONEY }

enum Kind { INDUSTRY, HOUSING, COAL, WIND, SOLAR, BATTERY, HUB, IMPORT }

enum LineSize { SMALL, BIG }

const KIND_NAMES := {
	Kind.INDUSTRY: "Industrie",
	Kind.HOUSING: "Wohngebiet",
	Kind.COAL: "Kohlekraftwerk",
	Kind.WIND: "Windpark",
	Kind.SOLAR: "Solarpark",
	Kind.BATTERY: "Speicher",
	Kind.HUB: "Umspannwerk",
	Kind.IMPORT: "Import",
}

# --- Time ---------------------------------------------------------------
const REAL_SECONDS_PER_DAY := 150.0
## Speed buttons: Pause, 0.5x, 1x, 2x.
const SPEEDS := [0.0, 0.5, 1.0, 2.0]
const DAYS_TO_WIN := 7
## Sent with feedback, so a report can be matched to a build.
const GAME_VERSION := "0.6"
## The feedback worker's address (tools/feedback-worker). Empty: the window
## explains that feedback is not connected yet.
const FEEDBACK_URL := "https://energiewende-feedback.henrikeloe.workers.dev"
const START_HOUR := 7.0
const TICK_HOURS := 1.0 / 16.0

# --- Consumers ----------------------------------------------------------
## Hours of total outage until a consumer causes a blackout (game over).
## Play-test 2: 8 h felt like "you never lose". Shortened to 6 h now that the
## night has help (40 GWh storage, imports); the bot loses about half a day
## earlier with it, not right after day 3.
const FAIL_HOURS := 6.0
## Hours of full supply to recover a full pressure ring.
const RECOVER_HOURS := 10.0
## A consumer counts as served above this ratio.
const SERVED_RATIO := 0.97
## Demand grows by this share per game day.
const DEMAND_GROWTH_PER_DAY := 0.03
## Hours between new consumers: every 16 h at the start, then faster until
## every 10 h at the end of the week. No random jitter, so the rhythm is easy
## to learn. Tuned with the daily rewards so that peak demand (about 11 GW on
## day 1, 55 GW on day 7) stays below what the player can build.
## Play-test 2: the start felt slow and from day 4 the load exploded. Now new
## areas come a bit faster at the start (every 12 h, was 16) and a bit slower later (every 14 h, was 10).
const SPAWN_INTERVAL_START := 12.0
const SPAWN_INTERVAL_END := 14.0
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
	Kind.BATTERY: 4.0, # charge/discharge power
	Kind.IMPORT: 2.5,
}
## Play-test 2: "import over lines to the neighbours, at night we are lost".
## Two fixed border points deliver green power (Scandinavian wind and water,
## Alpine hydro) day and night, but only this much per day each, so they
## help through a night without replacing your own parks. Refilled at midnight.
const IMPORT_DAY_GWH := 15.0
## A coal plant the player builds: smaller than the old ones on the map.
const NEW_COAL_RATED := 4.0
## Play-test 2 and the bot: at night the game was lost because 18 GWh could
## not carry the day's surplus into the night. 40 GWh at 4 GW lasts 10 hours.
const BATTERY_CAPACITY := 40.0 # GWh
## Wind: play-test 2 found 70 % -> 10 % within hours exaggerated. Slower
## changes, a narrower range, and a look ahead in the left panel.
const WIND_NOISE_FREQUENCY := 0.035
const WIND_SWING := 0.65
const WIND_MIN := 0.15
const WIND_MAX := 0.95
const WIND_FORECAST_HOURS := 6.0
## Play-test 2: 1.5 GW per roof package felt like half a town. Now 0.75 GW.
const BUERGER_PV_RATED := 0.75

## Coal: 1 GWh lignite is roughly 1 kt CO2. Budget for the whole week.
const CO2_BUDGET_GWH := 1500.0

# --- Lines --------------------------------------------------------------
const LINE_CAPACITY := { LineSize.SMALL: 3.0, LineSize.BIG: 8.0 }
const LINE_NAMES := { LineSize.SMALL: "Kleine Trasse", LineSize.BIG: "Große Trasse (HGÜ)" }
## Usable share lost per km. HGUE (big) loses less, as in reality.
const LOSS_PER_KM := { LineSize.SMALL: 0.0008, LineSize.BIG: 0.0004 }
const MIN_EFFICIENCY := 0.55
const MAX_PARALLEL := 3
## Parks per good zone.
const ZONE_SLOTS := 4
## Parks closer than this (about 55 km) connect by themselves.
const AUTO_LINK_PX := 40.0
## Play-test 2: the Umspannwerk had no value of its own (a town works as a
## junction too). Now it distributes for free: it links itself to towns and
## industry within this distance, also to areas that appear there later,
## and parks next to it (AUTO_LINK_PX) join it like a park cluster.
const HUB_LINK_PX := 60.0
## An Umspannwerk or Speicher placed this close to a line is put into it.
const SPLIT_SNAP_PX := 8.0
## Routes keep this distance from places other than their two ends, so a
## line never looks connected to a town it only passes.
const ROUTE_NODE_CLEARANCE := 18.0
const KM_PER_PX := 1.39

# --- Economy ------------------------------------------------------------
## Inventory keys are shared by both modes. In token mode an item can only be
## built from inventory. In money mode free items are used first, then money.
const START_INVENTORY_TOKENS := {
	"line_small": 6, "line_big": 2, "wind": 3, "solar": 2, "battery": 1, "hub": 2, "buerger_pv": 0, "coal": 1,
}
const START_INVENTORY_MONEY := {
	"line_small": 0, "line_big": 0, "wind": 0, "solar": 0, "battery": 0, "hub": 0, "buerger_pv": 0, "coal": 0,
}
const START_MONEY := 170.0
const PRICE := {
	"line_small": 3.0, "line_big": 9.0, "wind": 22.0, "solar": 14.0, "battery": 28.0, "hub": 4.0, "coal": 30.0,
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

## Undo: actions younger than this (game hours) can be taken back, at most
## UNDO_MAX of them. While paused no time passes, so everything stays undoable.
const UNDO_HOURS := 2.0
const UNDO_MAX := 20

## Every new area brings one small line, so it can always be connected.
const NEW_AREA_GIFT := { "line_small": 1 }
## A new area keeps this far from lines (px) and moves at most SPAWN_SHIFT_MAX
## to find such a spot (play-test 2: towns appeared on top of lines).
const SPAWN_LINE_CLEARANCE := 14.0
const SPAWN_SHIFT_MAX := 40.0

# --- Daily rewards ---------------------------------------------------------
## After each day the player picks one small supply item AND one upgrade.
const DAILY_SUPPLY := [
	{ "id": "s_wind", "title": "+1 Windpark", "double_title": "+2 Windparks", "text": "Stark im Norden und auf See.", "give": { "wind": 1 } },
	{ "id": "s_solar", "title": "+1 Solarpark", "double_title": "+2 Solarparks", "text": "Stark im Süden, nachts nichts.", "give": { "solar": 1 } },
	{ "id": "s_lines", "title": "+2 kleine Trassen", "double_title": "+4 kleine Trassen", "text": "Für neue Verbindungen.", "give": { "line_small": 2 } },
	{ "id": "s_battery", "title": "+1 Speicher", "double_title": "+2 Speicher", "text": "Bringt Strom vom Tag in die Nacht.", "give": { "battery": 1 } },
]

# --- Öko-Korridor ----------------------------------------------------------
## Each day's share of green power (wind, sun, storage) decides the next pick.
## Day 1 has no effect: the grid starts on coal, a penalty there is unfair.
const ECO_FROM_DAY := 2
const ECO_LOW := 0.4
const ECO_HIGH := 0.7
enum EcoTier { LOW, NORMAL, HIGH }
## Upgrades offered per tier. HIGH also doubles the supply pick.
const ECO_CHOICES := [2, 3, 4]

## Play-test 2: "no pressure to shut coal down" (44 % coal, three coal plants
## built). The evening result now also looks at CO₂: a day that burns more
## than its share of the week's budget (budget / 7) drops one step.
const ECO_CO2_DAY_LIMIT := 1.0

# --- Erfolge -----------------------------------------------------------------
## Each one unlocks once per game and gives its reward right away.
const ECO_DAY_SHARE := 0.5
const ACHIEVEMENTS := [
	{ "id": "solar_2", "title": "Sonnenseite", "text": "2 Solarparks gebaut", "reward": "+1 Solarpark", "give": { "solar": 1 } },
	{ "id": "eco_day", "title": "Grüner Tag", "text": "Ein ganzer Tag über 50 % Ökostrom", "reward": "CO₂-Budget +10 %", "co2_budget": 150.0 },
	{ "id": "coal_off", "title": "Kohleausstieg", "text": "Ein altes Kohlekraftwerk abgeschaltet", "reward": "+1 Speicher", "give": { "battery": 1 } },
]
## Three of these are offered each day.
const UPGRADES := [
	{ "id": "big_line", "title": "+1 große Trasse (HGÜ)", "text": "Viel Kapazität. Kann auch eine kleine Trasse aufwerten.", "give": { "line_big": 1 } },
	{ "id": "wind", "title": "+2 Windparks", "text": "Stark im Norden und auf See.", "give": { "wind": 2 } },
	{ "id": "solar", "title": "+2 Solarparks", "text": "Stark im Süden, nachts nichts.", "give": { "solar": 2 } },
	{ "id": "battery", "title": "+2 Speicher", "text": "Laden tagsüber, liefern abends und nachts.", "give": { "battery": 2 } },
	{ "id": "hubs", "title": "+2 Umspannwerke, +2 kleine Trassen", "text": "Knotenpunkte für Umwege und Verteilung.", "give": { "hub": 2, "line_small": 2 } },
	{ "id": "buerger_pv", "title": "2× Bürger-PV", "text": "Dächer von Wohngebieten: senkt den Bedarf am Tag.", "give": { "buerger_pv": 2 } },
	{ "id": "solar_research", "title": "Solarforschung", "text": "Alle Solarparks +20 %.", "solar_mult": 0.2 },
	{ "id": "wind_research", "title": "Größere Rotoren", "text": "Alle Windparks +15 %.", "wind_mult": 0.15 },
	{ "id": "cables", "title": "Hochtemperaturseile", "text": "Kleine Trassen +1 GW Kapazität.", "small_bonus": 1.0 },
	{ "id": "grant", "title": "Förderprogramm", "text": "+45 Mio € für den Netzausbau.", "money": 45.0, "money_only": true },
]

# --- Colors: flat map (game look) + wooden board-game pieces (style 6a) ----
const C_SEA := Color("dbe6ea")
const C_LAND := Color("f6f3ec")
const C_BOARD := Color("e7e2d7")
const C_BORDER := Color("c9c1b2")
const C_MOUNTAIN := Color("ddd5c6")
const C_INK := Color("3a2e22")
const C_INK_SOFT := Color("7a6a55")
const C_GREEN := Color("3f9e5e")
const C_STORAGE := Color("7a5bb5")
const C_COAL := Color("8a5a3a")
const C_DANGER := Color("c0392b")
const C_DANGER_DARK := Color("8a2219")
const C_AMBER := Color("e08a1e")
const C_WIND := Color("2d9cb3")
const C_SOLAR := Color("f0a32a")
const C_IMPORT := Color("4f9a8a")
const C_NIGHT := Color(0.09, 0.12, 0.25)

# Pieces: [top, side]
const PIECE := {
	Kind.HOUSING: [Color("c0533f"), Color("7d2f22")],
	Kind.INDUSTRY: [Color("5f7590"), Color("3c4c60")],
	Kind.COAL: [Color("3a3330"), Color("1d1917")],
	Kind.WIND: [Color("f4f1ea"), Color("b9b2a2")],
	Kind.SOLAR: [Color("2e4a78"), Color("1a2b47")],
	Kind.BATTERY: [Color("7a5bb5"), Color("4b3574")],
	Kind.HUB: [Color("e0bd6a"), Color("b08a35")],
	Kind.IMPORT: [Color("4f9a8a"), Color("2f6157")],
}
const C_STICK := [Color("d9b07a"), Color("9c7244")]
const C_CABLE := [Color("34363f"), Color("6a6e7c")]
const C_BLADE := Color("2f7f7a")
const C_STAMP := Color("f3ead6")

# UI cards (cardboard)
const C_CARD := Color("f1e6cc")
const C_CARD_IN := Color("fff8e6")
const C_CARD_EDGE := Color("d6c39c")
const C_PLATE := Color("fbf3dc")
const C_SLOT := Color("e2cfa4")
const C_KEYBG := Color("e3d3ae")
const C_TRACK := Color("dccdaa")
const C_CHIP := Color("d9a441")
const C_CHIP_SIDE := Color("9c6f22")

# --- Screen layout -----------------------------------------------------------
const LEFT_PANEL := Rect2(12, 12, 234, 696)
const BOARD := Rect2(284, 8, 700, 704)
const BOARD_RADIUS := 16.0
const BALANCE := Rect2(352, 12, 576, 72)
## Info card on the right, anchored to the bottom.
const INFO_CARD := Rect2(1000, 0, 266, 0)

## Day-night loop of the scenery on the start screen (no game yet; "--bg" sets
## its phase). In a game the scenery follows the game clock.
const BG_CYCLE_SECONDS := 480.0
