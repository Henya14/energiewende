## One point in the grid: consumer, producer, storage or hub.
extends RefCounted

var id: int
var kind: int
var pos: Vector2
var name := ""
## Where the map label goes: below, left or right.
var label_side := "below"
var base_demand := 0.0
var site_factor := 1.0
var rooftop_pv := 0.0
var stored := 0.0
## Unserved pressure 0..1. At 1 the area has a blackout: game over.
var pressure := 0.0
var spawned_at := 0.0
## What the player paid in money mode (for the refund).
var paid := 0.0
## Built by the player (only matters for coal: no Strukturhilfe on shutdown).
var built := false
## Power in GW; 0 means the default for the kind (Config.RATED).
var rated := 0.0

# Results of the last flow solve (GW).
var demand := 0.0
var available := 0.0
var delivered := 0.0
## delivered split by source, indexed like PowerLine.Source (green, storage,
## coal). Filled by the flow solver; sums to delivered.
var delivered_by := [0.0, 0.0, 0.0]
var produced := 0.0
var curtailed := 0.0
## Positive: battery charging, negative: discharging.
var battery_flow := 0.0

func is_consumer() -> bool:
	return kind == 0 or kind == 1 # INDUSTRY, HOUSING

func served_ratio() -> float:
	if demand <= 0.001:
		return 1.0
	return clampf(delivered / demand, 0.0, 1.0)
