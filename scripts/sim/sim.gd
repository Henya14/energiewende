## The whole game state and rules. No rendering, so it runs headless in tests.
## The view reads from here, the input calls the build functions.
extends RefCounted

const Config := preload("res://scripts/config.gd")
const Geo := preload("res://scripts/geo.gd")
const PowerNode := preload("res://scripts/sim/power_node.gd")
const PowerLine := preload("res://scripts/sim/power_line.gd")
const FlowSolver := preload("res://scripts/sim/flow_solver.gd")

const K := Config.Kind

var mode: int = Config.Mode.TOKENS
var rng := RandomNumberGenerator.new()
var noise := FastNoiseLite.new()

var nodes := {}
var lines := {}
var _next_id := 1

var inventory := {}
var money := 0.0
var hour_total := 0.0
var co2_used := 0.0
var solar_mult := 1.0
var wind_mult := 1.0
var small_bonus := 0.0
## Raised by the "Grüner Tag" achievement.
var co2_budget: float = Config.CO2_BUDGET_GWH
## Ids from Config.ACHIEVEMENTS, in the order they were reached.
var achieved: Array = []

var spawn_pool: Array = []
var next_spawn_at := 0.0
## Name of the place whose warning was already announced.
var _announced := ""

## running | upgrade | lost | won
var state := "running"
var end_reason := ""
var upgrade_choices: Array = []
## The small daily pick (always all of Config.DAILY_SUPPLY).
var supply_choices: Array = []
## Messages for the UI: { "text": String, "pos": Vector2 or null }.
var events: Array = []

# Current power picture (GW), from the last solve.
var now_demand := 0.0
var now_green := 0.0
var now_import := 0.0
## Counts flow solves (every tick and every build action). The map view
## compares it to know when the grid looks different.
var revision := 0
var now_storage := 0.0
var now_coal := 0.0
var now_unserved := 0.0
var now_curtailed := 0.0
## Coal capacity that is not needed right now (GW).
var now_coal_reserve := 0.0

# Energy totals (GWh).
var total_delivered := 0.0
var total_green := 0.0
var total_coal := 0.0
var total_unserved := 0.0
var total_curtailed := 0.0
# Today's energy (GWh), for the Öko-Korridor. Reset at midnight.
var day_delivered := 0.0
var day_green := 0.0
var day_co2 := 0.0
## Result of the last finished day: Config.EcoTier, its green share and its
## CO₂ as a share of one day's budget (1.0 = exactly the daily share).
var eco_tier: int = Config.EcoTier.NORMAL
var eco_share := 0.0
var eco_co2 := 0.0

var _tick_acc := 0.0
var _spawn_pos_cache := {}

# --- Setup -------------------------------------------------------------------

func start(p_mode: int, seed_value: int = 1) -> void:
	mode = p_mode
	rng.seed = seed_value
	noise.seed = seed_value
	noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise.frequency = Config.WIND_NOISE_FREQUENCY
	inventory = (Config.START_INVENTORY_TOKENS if mode == Config.Mode.TOKENS else Config.START_INVENTORY_MONEY).duplicate()
	money = Config.START_MONEY if mode == Config.Mode.MONEY else 0.0
	hour_total = Config.START_HOUR
	state = "running"

	var by_name := {}
	var tiers := {}
	for place in Geo.PLACES:
		if place.tier == 0:
			var n := _add_place(place)
			by_name[place.name] = n.id
		else:
			if not tiers.has(place.tier):
				tiers[place.tier] = []
			tiers[place.tier].append(place)
	spawn_pool = _spawn_order(tiers)
	add_missing_imports()

	for sl in Geo.START_LINES:
		var r := route_between(by_name[sl[0]], by_name[sl[1]])
		var line := _create_line(by_name[sl[0]], by_name[sl[1]], sl[2], r)
		line.prebuilt = true

	next_spawn_at = hour_total + Config.SPAWN_INTERVAL_START
	_announced = ""
	solve(0.0)

## Tiers stay in order (the learning curve). Inside a tier the next place is
## one from the region that came up least recently, so north, middle and
## south take turns (play-test: early games had only northern towns). The
## shuffle decides between equal choices, so every seed plays differently.
func _spawn_order(tiers: Dictionary) -> Array:
	var last_used := { "north": -1, "middle": -1, "south": -1 }
	var out: Array = []
	var tier_keys := tiers.keys()
	tier_keys.sort()
	for t in tier_keys:
		var group: Array = tiers[t].duplicate()
		_shuffle(group)
		while not group.is_empty():
			var best := 0
			for i in group.size():
				if last_used[Geo.region(group[i])] < last_used[Geo.region(group[best])]:
					best = i
			var place: Dictionary = group.pop_at(best)
			last_used[Geo.region(place)] = out.size()
			out.append(place)
	return out

func _shuffle(arr: Array) -> void:
	for i in range(arr.size() - 1, 0, -1):
		var j := rng.randi_range(0, i)
		var tmp = arr[i]
		arr[i] = arr[j]
		arr[j] = tmp

func _new_node(kind: int, pos: Vector2, node_name := "") -> PowerNode:
	var n := PowerNode.new()
	n.id = _next_id
	_next_id += 1
	n.kind = kind
	n.pos = pos
	n.name = node_name
	n.spawned_at = hour_total
	nodes[n.id] = n
	return n

func _add_place(place: Dictionary) -> PowerNode:
	var n := _new_node(place.kind, Geo.project(place.lon, place.lat), place.name)
	n.base_demand = place.get("demand", 0.0)
	n.label_side = place.get("label", "below")
	return n

# --- Time and weather ----------------------------------------------------------

func day() -> int:
	return int(hour_total / 24.0) + 1

func hour_of_day() -> float:
	return fmod(hour_total, 24.0)

static func sun_at(h: float) -> float:
	if h <= 6.0 or h >= 18.0:
		return 0.0
	return sin(PI * (h - 6.0) / 12.0)

func sun() -> float:
	return sun_at(hour_of_day())

## 0 at noon, 1 deep in the night. For the night tint.
func darkness() -> float:
	var h := hour_of_day()
	return clampf(1.0 - (sun_at(h) * 3.0) - (0.4 if h > 5.0 and h < 19.0 else 0.0), 0.0, 1.0)

func wind() -> float:
	return wind_at(hour_total)

## Wind at any game hour; the weather is fixed by the seed, so this is also
## the forecast.
func wind_at(h: float) -> float:
	var v := noise.get_noise_1d(h)
	return clampf(0.5 + v * Config.WIND_SWING, Config.WIND_MIN, Config.WIND_MAX)

static func housing_curve(h: float) -> float:
	var i := int(floor(h)) % 24
	var j := (i + 1) % 24
	return lerpf(Config.HOUSING_CURVE[i], Config.HOUSING_CURVE[j], h - floor(h))

func growth() -> float:
	return 1.0 + Config.DEMAND_GROWTH_PER_DAY * (hour_total - Config.START_HOUR) / 24.0

# --- Simulation ----------------------------------------------------------------

func advance(dt_hours: float) -> void:
	if state != "running":
		return
	_tick_acc += dt_hours
	while _tick_acc >= Config.TICK_HOURS and state == "running":
		_tick_acc -= Config.TICK_HOURS
		_step(Config.TICK_HOURS)

func _step(dt: float) -> void:
	var day_before := day()
	hour_total += dt
	solve(dt)
	if state != "running":
		return
	if hour_total >= next_spawn_at and not spawn_pool.is_empty():
		_spawn_next()
	var soon := upcoming()
	if not soon.is_empty() and soon.name != _announced:
		_announced = soon.name
		events.append({ "text": "Bald: %s (%s) in %d h" % [soon.name, Config.KIND_NAMES[soon.kind], ceili(soon.hours)], "pos": soon.pos })
	if day() > day_before:
		_end_of_day(day_before)

func _update_power_values() -> void:
	var h := hour_of_day()
	var s := sun_at(h)
	var w := wind()
	var g := growth()
	for n in nodes.values():
		n.demand = 0.0
		n.available = 0.0
		match n.kind:
			K.INDUSTRY:
				n.demand = n.base_demand * g
			K.HOUSING:
				var net: float = n.base_demand * g * housing_curve(h) - n.rooftop_pv * s * solar_mult
				n.demand = maxf(0.0, net)
				n.available = maxf(0.0, -net)
			K.COAL:
				n.available = n.rated if n.rated > 0.0 else Config.RATED[K.COAL]
			K.WIND:
				n.available = Config.RATED[K.WIND] * n.site_factor * w * wind_mult
			K.SOLAR:
				n.available = Config.RATED[K.SOLAR] * n.site_factor * s * solar_mult
			K.BATTERY:
				n.available = minf(Config.RATED[K.BATTERY], n.stored / Config.TICK_HOURS)
			K.IMPORT:
				n.available = minf(Config.RATED[K.IMPORT], n.stored / Config.TICK_HOURS)

## The border points of Geo.IMPORTS that are not on the map yet (new game,
## or a save from before imports existed).
func add_missing_imports() -> void:
	for imp in Geo.IMPORTS:
		if nodes.values().any(func(n): return n.kind == K.IMPORT and n.name == imp.name):
			continue
		var m := _new_node(K.IMPORT, Geo.project(imp.lon, imp.lat), imp.name)
		m.label_side = imp.get("label", "below")
		m.stored = Config.IMPORT_DAY_GWH # what is left of today's import

## Distributes power for the current hour. With dt > 0 it also books energy,
## money, CO2 and the pressure rings; with dt = 0 it only refreshes the flows
## (after a build action).
func solve(dt: float) -> void:
	revision += 1 # the map redraws its grid only when this changes
	_update_power_values()
	for line in lines.values():
		line.reset_flow()
	FlowSolver.reset_delivered(nodes)

	var green := {}
	var storage := {}
	var coal := {}
	var imports := {}
	var need := {}
	var room := {}
	for n in nodes.values():
		match n.kind:
			K.WIND, K.SOLAR, K.HOUSING:
				if n.available > 0.0:
					green[n.id] = n.available
			K.BATTERY:
				storage[n.id] = n.available
				room[n.id] = minf(Config.RATED[K.BATTERY], (Config.BATTERY_CAPACITY - n.stored) / Config.TICK_HOURS)
			K.COAL:
				coal[n.id] = n.available
			K.IMPORT:
				if n.available > 0.0:
					imports[n.id] = n.available
		if n.is_consumer() and n.demand > 0.0:
			need[n.id] = n.demand

	# Merit order: renewables first, then storage, then imports, then coal.
	# Leftover renewables charge the storage; the rest is curtailed.
	var room_before := room.duplicate()
	var storage_before := storage.duplicate()
	now_green = FlowSolver.push(nodes, lines, green, need, PowerLine.Source.GREEN)
	now_storage = FlowSolver.push(nodes, lines, storage, need, PowerLine.Source.STORAGE)
	# Imported power is green (wind and water); it never charges the storage.
	var imports_before := imports.duplicate()
	now_import = FlowSolver.push(nodes, lines, imports, need, PowerLine.Source.GREEN)
	now_coal = FlowSolver.push(nodes, lines, coal, need, PowerLine.Source.COAL)
	FlowSolver.push(nodes, lines, green, room, PowerLine.Source.GREEN)

	now_demand = 0.0
	now_unserved = 0.0
	now_curtailed = 0.0
	now_coal_reserve = 0.0
	for n in nodes.values():
		n.delivered = 0.0
		n.produced = 0.0
		n.curtailed = 0.0
		n.battery_flow = 0.0
		if n.is_consumer():
			n.delivered = n.demand - need.get(n.id, 0.0)
			now_demand += n.demand
			now_unserved += need.get(n.id, 0.0)
		if green.has(n.id):
			n.curtailed = green[n.id]
			n.produced = n.available - n.curtailed
			now_curtailed += n.curtailed
		elif coal.has(n.id):
			n.produced = n.available - coal[n.id]
			now_coal_reserve += coal[n.id]
		elif imports_before.has(n.id):
			n.produced = imports_before[n.id] - imports[n.id]
		elif n.kind == K.BATTERY:
			var charged: float = room_before[n.id] - room[n.id]
			var discharged: float = storage_before[n.id] - storage[n.id]
			n.battery_flow = charged - discharged

	if dt > 0.0:
		_book(dt)

func _book(dt: float) -> void:
	for n in nodes.values():
		if n.kind == K.BATTERY:
			n.stored = clampf(n.stored + n.battery_flow * dt, 0.0, Config.BATTERY_CAPACITY)
		elif n.kind == K.IMPORT:
			n.stored = maxf(0.0, n.stored - n.produced * dt)
	var delivered := now_demand - now_unserved
	total_delivered += delivered * dt
	total_green += (now_green + now_storage + now_import) * dt
	day_delivered += delivered * dt
	day_green += (now_green + now_storage + now_import) * dt
	total_coal += now_coal * dt
	total_unserved += now_unserved * dt
	total_curtailed += now_curtailed * dt
	co2_used += now_coal * dt
	day_co2 += now_coal * dt
	if mode == Config.Mode.MONEY:
		money += (delivered * Config.REVENUE_PER_GWH - now_coal * Config.COAL_FUEL_PER_GWH) * dt

	for n in nodes.values():
		if not n.is_consumer():
			continue
		var ratio: float = n.served_ratio()
		if ratio < Config.SERVED_RATIO:
			n.pressure += (1.0 - ratio) * dt / Config.FAIL_HOURS
		else:
			n.pressure -= dt / Config.RECOVER_HOURS
		n.pressure = clampf(n.pressure, 0.0, 1.0)
		if n.pressure >= 1.0:
			_lose("Blackout in %s! Das Gebiet war zu lange unterversorgt." % n.name)
			return
	if co2_used > co2_budget:
		_lose("Das CO₂-Budget ist aufgebraucht. Zu viel Kohlestrom.")

func _lose(reason: String) -> void:
	state = "lost"
	end_reason = reason

func _spawn_next() -> void:
	var place: Dictionary = spawn_pool[0]
	var pos := spawn_pos(place)
	spawn_pool.pop_front()
	var n := _add_place(place)
	n.pos = pos
	_auto_link(n) # an Umspannwerk in reach connects the new area for free
	for key in Config.NEW_AREA_GIFT:
		inventory[key] = inventory.get(key, 0) + Config.NEW_AREA_GIFT[key]
	events.append({ "text": "Neu: %s (%s, %.1f GW) · +1 kleine Trasse zum Anschließen" % [n.name, Config.KIND_NAMES[n.kind], n.base_demand * growth()], "pos": n.pos })
	var progress := clampf((hour_total - Config.START_HOUR) / (24.0 * Config.DAYS_TO_WIN), 0.0, 1.0)
	next_spawn_at = hour_total + spawn_interval(progress)

## Where a new area appears: its real spot, or the nearest free spot within
## SPAWN_SHIFT_MAX if a line passes there (play-test 2: towns on top of lines
## looked connected and blocked the line). Cached until the lines change,
## because the warning ghost asks every frame.
func spawn_pos(place: Dictionary) -> Vector2:
	var key := "%s|%d|%d|%d" % [place.name, _next_id, lines.size(), nodes.size()]
	if _spawn_pos_cache.get("key", "") == key:
		return _spawn_pos_cache.pos
	var base := Geo.project(place.lon, place.lat)
	var best := base
	if not _spawn_spot_free(base):
		var r := 8.0
		var found := false
		while r <= Config.SPAWN_SHIFT_MAX and not found:
			for i in 16:
				var p := base + Vector2.from_angle(i * TAU / 16.0) * r
				if _spawn_spot_free(p):
					best = p
					found = true
					break
			r += 6.0
	_spawn_pos_cache = { "key": key, "pos": best }
	return best

func _spawn_spot_free(p: Vector2) -> bool:
	if not Geo.is_land(p) or Geo.mountain_at(p) != "" or node_at(p, 34.0) != -1:
		return false
	for line in lines.values():
		for i in line.path.size() - 1:
			if Geometry2D.get_closest_point_to_segment(p, line.path[i], line.path[i + 1]).distance_to(p) < Config.SPAWN_LINE_CLEARANCE:
				return false
	return true

## Play-test 2: "the plants should see where their power goes, not only the
## towns where it comes from" ("liefert 5,6 nach Rhein-Ruhr"). The solver
## only stores flows per line and per source, so the plant's output is
## followed downstream and split at every node in proportion to what leaves
## it there (used locally, stored, or sent on along each line): proportional
## sharing, the usual way to trace power through a grid.
## Returns [[node id, GW], ...], largest first; storage that charges counts.
func destinations(id: int) -> Array:
	if not nodes.has(id):
		return []
	var src = nodes[id]
	var source: int = PowerLine.Source.GREEN
	var amount: float = src.produced
	if src.kind == K.COAL:
		source = PowerLine.Source.COAL
	elif src.kind == K.IMPORT:
		pass # green, amount = produced
	elif src.kind == K.BATTERY:
		source = PowerLine.Source.STORAGE
		amount = maxf(0.0, -src.battery_flow)
	elif not _is_park(src.kind):
		return []
	var got := {}
	var todo := [[id, amount, 0]]
	while not todo.is_empty():
		var item: Array = todo.pop_back()
		var v = nodes[item[0]]
		var a: float = item[1]
		if a < 0.005 or item[2] > 40:
			continue
		var local := 0.0
		if item[0] != id:
			if v.is_consumer():
				local = v.delivered_by[source]
			elif v.kind == K.BATTERY and source == PowerLine.Source.GREEN:
				local = maxf(0.0, v.battery_flow)
		var outs := []
		var total := local
		for line in lines.values():
			if line.a != v.id and line.b != v.id:
				continue
			var leaving: float = line.flow_by_source[source] * (1.0 if line.a == v.id else -1.0)
			if leaving > 0.0001:
				outs.append([line.other(v.id), leaving])
				total += leaving
		if total <= 0.0001:
			continue
		if local > 0.0:
			got[v.id] = got.get(v.id, 0.0) + a * local / total
		for o in outs:
			todo.append([o[0], a * o[1] / total, item[2] + 1])
	var out := []
	for k in got:
		if got[k] >= 0.05:
			out.append([k, got[k]])
	out.sort_custom(func(x, y): return x[1] > y[1])
	return out

## Play-test 2: the top bar should split Ökostrom into wind and sun. The
## solver mixes all green power, so the delivered green is split by what the
## parks fed in right now: [wind GW, solar GW], adding up to now_green.
func green_split() -> Array:
	var wind := 0.0
	var solar := 0.0
	for n in nodes.values():
		if n.kind == K.WIND:
			wind += n.produced
		elif n.kind == K.SOLAR:
			solar += n.produced
	if wind + solar <= 0.0001:
		return [now_green, 0.0, now_import]
	return [now_green * wind / (wind + solar), now_green * solar / (wind + solar), now_import]

## Hours until the next area, growing over the week (progress 0..1).
static func spawn_interval(progress: float) -> float:
	return lerpf(Config.SPAWN_INTERVAL_START, Config.SPAWN_INTERVAL_END, clampf(progress, 0.0, 1.0))

## The next area if it is announced already: {name, kind, pos, demand, hours}.
func upcoming() -> Dictionary:
	if spawn_pool.is_empty():
		return {}
	var hours := next_spawn_at - hour_total
	if hours > Config.SPAWN_WARNING_HOURS:
		return {}
	var place: Dictionary = spawn_pool[0]
	return { "name": place.name, "kind": place.kind, "pos": spawn_pos(place),
		"demand": place.get("demand", 0.0), "hours": maxf(0.0, hours) }

func _end_of_day(finished_day: int) -> void:
	for n in nodes.values():
		if n.kind == K.IMPORT:
			n.stored = Config.IMPORT_DAY_GWH
	eco_share = day_green_share()
	eco_co2 = day_co2 / maxf(co2_budget / Config.DAYS_TO_WIN, 0.001)
	eco_tier = eco_tier_for(eco_share, eco_co2) if finished_day >= Config.ECO_FROM_DAY else Config.EcoTier.NORMAL
	day_delivered = 0.0
	day_green = 0.0
	day_co2 = 0.0
	if eco_share > Config.ECO_DAY_SHARE:
		_unlock("eco_day")
	if finished_day >= Config.DAYS_TO_WIN:
		state = "won"
		end_reason = "Eine Woche ohne Blackout und unter dem CO₂-Budget."
		return
	var pool: Array = []
	for u in Config.UPGRADES:
		if u.get("money_only", false) and mode != Config.Mode.MONEY:
			continue
		pool.append(u)
	_shuffle(pool)
	upgrade_choices = pool.slice(0, Config.ECO_CHOICES[eco_tier])
	supply_choices = []
	for item in Config.DAILY_SUPPLY:
		if eco_tier != Config.EcoTier.HIGH:
			supply_choices.append(item.duplicate(true))
			continue
		# Öko-Bonus: the same item, twice the amount, and a title that says so.
		var give := {}
		for key in item.give:
			give[key] = item.give[key] * 2
		supply_choices.append({ "id": item.id, "title": item.double_title, "text": item.text, "give": give })
	state = "upgrade"

## Green share sets the step; too much CO₂ that day takes one step off.
static func eco_tier_for(share: float, co2_day := 0.0) -> int:
	var tier: int = Config.EcoTier.NORMAL
	if share < Config.ECO_LOW:
		tier = Config.EcoTier.LOW
	elif share > Config.ECO_HIGH:
		tier = Config.EcoTier.HIGH
	if co2_day > Config.ECO_CO2_DAY_LIMIT:
		tier = maxi(Config.EcoTier.LOW, tier - 1)
	return tier

## Share of today's delivered power that came from wind, sun and storage.
func day_green_share() -> float:
	if day_delivered <= 0.01:
		return 0.0
	return clampf(day_green / day_delivered, 0.0, 1.0)

# --- Achievements ---------------------------------------------------------------

static func achievement(id: String) -> Dictionary:
	for a in Config.ACHIEVEMENTS:
		if a.id == id:
			return a
	return {}

## Unlocks once and pays the reward. Returns false if it was already reached.
func _unlock(id: String) -> bool:
	if id in achieved:
		return false
	var a := achievement(id)
	achieved.append(id)
	for key in a.get("give", {}):
		inventory[key] = inventory.get(key, 0) + a.give[key]
	co2_budget += a.get("co2_budget", 0.0)
	events.append({ "text": "Erfolg: %s · %s" % [a.title, a.reward], "pos": null })
	return true

## Achievements a build action can reach. Runs inside the action, before
## _record, so the reward is part of the action's wallet change: undo takes
## the reward back with the action (and is refused if it was already spent),
## so build, collect, undo cannot hand out a reward for nothing.
func _check_build_achievements() -> Array:
	var got := []
	var solar := 0
	for n in nodes.values():
		if n.kind == K.SOLAR and n.built:
			solar += 1
	if solar >= 2 and _unlock("solar_2"):
		got.append("solar_2")
	return got

## Applies the day's picks: one upgrade (index) and one supply item.
func choose_upgrade(index: int, supply_index := 0) -> void:
	if state != "upgrade" or index < 0 or index >= upgrade_choices.size():
		return
	if supply_index < 0 or supply_index >= supply_choices.size():
		return
	var u: Dictionary = upgrade_choices[index]
	var sup: Dictionary = supply_choices[supply_index]
	# A new day: what was built yesterday stays built.
	journal.clear()
	for key in sup.give:
		inventory[key] = inventory.get(key, 0) + sup.give[key]
	for key in u.get("give", {}):
		inventory[key] = inventory.get(key, 0) + u.give[key]
	solar_mult += u.get("solar_mult", 0.0)
	wind_mult += u.get("wind_mult", 0.0)
	money += u.get("money", 0.0)
	if u.has("small_bonus"):
		small_bonus += u.small_bonus
		for line in lines.values():
			_apply_capacity(line)
	upgrade_choices = []
	supply_choices = []
	state = "running"
	events.append({ "text": "%s und %s" % [sup.title, u.title], "pos": null })
	solve(0.0)

# --- Building: lines -------------------------------------------------------------

static func line_key(size: int) -> String:
	return "line_small" if size == Config.LineSize.SMALL else "line_big"

func line_efficiency(size: int, length_px: float) -> float:
	var km := length_px * Config.KM_PER_PX
	return clampf(1.0 - Config.LOSS_PER_KM[size] * km, Config.MIN_EFFICIENCY, 1.0)

func line_base_capacity(size: int) -> float:
	return Config.LINE_CAPACITY[size] + (small_bonus if size == Config.LineSize.SMALL else 0.0)

func _apply_capacity(line: PowerLine) -> void:
	line.base_capacity = Config.LINE_CAPACITY[Config.LineSize.BIG] if line.auto else line_base_capacity(line.size)
	line.capacity = line.base_capacity * line_efficiency(line.size, line.length_px)

func parallel_count(a: int, b: int) -> int:
	var count := 0
	for line in lines.values():
		if (line.a == a and line.b == b) or (line.a == b and line.b == a):
			count += 1
	return count

## What it would take to build a line. Never changes state.
func line_preview(a: int, b: int, size: int) -> Dictionary:
	var result := { "ok": false, "reason": "", "path": PackedVector2Array(), "km": 0.0,
		"capacity": 0.0, "efficiency": 1.0, "cost": 0.0, "uses_token": false }
	if a == b or not nodes.has(a) or not nodes.has(b):
		result.reason = "Ziel wählen"
		return result
	var r := route_between(a, b)
	result.path = r.path
	result.km = r.length * Config.KM_PER_PX
	result.efficiency = line_efficiency(size, r.length)
	result.capacity = line_base_capacity(size) * result.efficiency
	if r.blocked_by != "":
		result.reason = "%s im Weg: über ein Umspannwerk umleiten" % r.blocked_by
		return result
	if parallel_count(a, b) >= Config.MAX_PARALLEL:
		result.reason = "Höchstens %d Trassen zwischen zwei Punkten" % Config.MAX_PARALLEL
		return result
	return _with_payment(result, line_key(size), Config.PRICE[line_key(size)] + Config.LINE_PRICE_PER_KM[size] * result.km)

## Route between two nodes that keeps clear of every other node.
func route_between(a: int, b: int) -> Dictionary:
	var others := PackedVector2Array()
	for n in nodes.values():
		if n.id != a and n.id != b:
			others.append(n.pos)
	return Geo.route(nodes[a].pos, nodes[b].pos, others)

func _with_payment(result: Dictionary, key: String, price: float) -> Dictionary:
	if inventory.get(key, 0) > 0:
		result.uses_token = true
		result.ok = true
	elif mode == Config.Mode.MONEY:
		result.cost = price
		result.ok = money >= price
		if not result.ok:
			result.reason = "Zu wenig Geld (%.0f Mio € nötig)" % price
	else:
		result.reason = "Kein Vorrat mehr: Upgrades bringen Nachschub"
	return result

func _pay(result: Dictionary, key: String) -> void:
	if result.uses_token:
		inventory[key] -= 1
	else:
		money -= result.cost

func build_line(a: int, b: int, size: int) -> Dictionary:
	var p := line_preview(a, b, size)
	if not p.ok:
		return p
	var before := _wallet()
	_pay(p, line_key(size))
	var line := _create_line(a, b, size, { "path": p.path, "length": p.km / Config.KM_PER_PX })
	line.paid = p.cost
	_record("build_line", "%s bauen" % Config.LINE_NAMES[size], before, { "line": line })
	solve(0.0)
	p["line_id"] = line.id
	return p

func _create_line(a: int, b: int, size: int, r: Dictionary) -> PowerLine:
	var line := PowerLine.new()
	line.id = _next_id
	_next_id += 1
	line.a = a
	line.b = b
	line.size = size
	line.path = r.path
	line.length_px = r.length
	_apply_capacity(line)
	lines[line.id] = line
	return line

## Small line -> big line on the same route: costs a big line, the small one
## comes back fully (token, or its full price). Never changes state.
func upgrade_preview(id: int) -> Dictionary:
	var result := { "ok": false, "reason": "", "cost": 0.0, "uses_token": false, "refund": 0.0 }
	if not lines.has(id):
		result.reason = "Keine Trasse"
		return result
	var line: PowerLine = lines[id]
	if line.auto or line.size != Config.LineSize.SMALL:
		result.reason = "Nur kleine Trassen lassen sich aufwerten"
		return result
	result.refund = line.paid
	var price: float = Config.PRICE.line_big + Config.LINE_PRICE_PER_KM[Config.LineSize.BIG] * line.length_px * Config.KM_PER_PX
	var big := "line_big"
	if inventory.get(big, 0) > 0:
		result.uses_token = true
		result.ok = true
	elif mode == Config.Mode.MONEY:
		result.cost = price
		result.ok = money + line.paid >= price
		if not result.ok:
			result.reason = "Zu wenig Geld (%.0f Mio € nötig)" % (price - line.paid)
	else:
		result.reason = "Keine große Trasse im Vorrat"
	return result

func upgrade_line(id: int) -> Dictionary:
	var p := upgrade_preview(id)
	if not p.ok:
		return p
	var line: PowerLine = lines[id]
	var before := _wallet()
	var old_paid: float = line.paid
	var old_refund_token: bool = line.refund_token
	# One step, nothing in between can fail: give the small line back, pay the big one.
	if old_paid > 0.0:
		money += old_paid
	elif old_refund_token:
		inventory.line_small = inventory.get("line_small", 0) + 1
	_pay(p, "line_big")
	line.size = Config.LineSize.BIG
	line.paid = p.cost
	line.refund_token = true
	_apply_capacity(line)
	_record("upgrade_line", "Trasse aufwerten", before, { "line": line, "old_paid": old_paid, "old_refund_token": old_refund_token })
	solve(0.0)
	return p

func remove_line(id: int) -> void:
	if not lines.has(id):
		return
	var line: PowerLine = lines[id]
	if line.auto:
		return
	var before := _wallet()
	_drop_line(line)
	_record("remove_line", "%s abreißen" % Config.LINE_NAMES[line.size], before, { "line": line })
	solve(0.0)

func _drop_line(line: PowerLine) -> void:
	if line.auto:
		lines.erase(line.id)
		return
	if line.paid > 0.0:
		money += line.paid * Config.REFUND_SHARE
	elif line.refund_token:
		inventory[line_key(line.size)] = inventory.get(line_key(line.size), 0) + 1
	lines.erase(line.id)

# --- Building: plants and hubs ----------------------------------------------------

const BUILD_KEYS := { K.WIND: "wind", K.SOLAR: "solar", K.BATTERY: "battery", K.HUB: "hub", K.COAL: "coal" }

func node_at(p: Vector2, radius := 16.0) -> int:
	var best := -1
	var best_d := radius
	for n in nodes.values():
		var d: float = n.pos.distance_to(p)
		if d <= best_d:
			best_d = d
			best = n.id
	return best

## What it would take to build `kind` at p. Never changes state. An
## Umspannwerk or Speicher near a line snaps onto it: then "pos" is the point
## on the line and "splits_line" the line it is put into. All rules apply at
## "pos".
func place_preview(kind: int, p: Vector2) -> Dictionary:
	var result := { "ok": false, "reason": "", "factor": 1.0, "cost": 0.0, "uses_token": false, "pos": p }
	if not BUILD_KEYS.has(kind):
		result.reason = "Kann man nicht bauen"
		return result
	var split := split_target(kind, p)
	if not split.is_empty():
		p = split.pos
		result.pos = p
		result.splits_line = split.line
		result.split_segment = split.segment
	var offshore := kind == K.WIND and Geo.in_offshore_zone(p)
	if not Geo.is_land(p) and not offshore:
		result.reason = "Nur an Land" if kind != K.WIND else "Nur an Land (Wind auch in den Offshore-Zonen)"
		return result
	var mountain := Geo.mountain_at(p)
	if mountain != "":
		result.reason = "%s: hier kann man nicht bauen" % mountain
		return result
	# A coal plant has a supply ring like a town, so it needs more room.
	if node_at(p, 34.0 if kind == K.COAL else 20.0) != -1:
		result.reason = "Zu nah an einem anderen Punkt"
		return result
	var slots := zone_slots(kind, p)
	if slots.name != "" and slots.used >= Config.ZONE_SLOTS:
		result.reason = "%s voll (%d/%d): Park abreißen oder woanders bauen" % [slots.name, slots.used, Config.ZONE_SLOTS]
		return result
	result.zone = slots
	result.factor = Geo.site_factor(kind, p)
	return _with_payment(result, BUILD_KEYS[kind], Config.PRICE[BUILD_KEYS[kind]])

func place(kind: int, p: Vector2) -> Dictionary:
	var pv := place_preview(kind, p)
	if not pv.ok:
		return pv
	# Every check is done; nothing below can fail, so the action is all or nothing.
	var before := _wallet()
	_pay(pv, BUILD_KEYS[kind])
	var n := _new_node(kind, pv.pos, Config.KIND_NAMES[kind])
	n.site_factor = pv.factor
	n.base_demand = 0.0
	n.paid = pv.cost
	n.built = true
	if kind == K.COAL:
		n.rated = Config.NEW_COAL_RATED
	var split := {}
	if pv.has("splits_line"):
		split = _split_line(lines[pv.splits_line], n, pv.split_segment)
	_auto_link(n)
	var got := _check_build_achievements()
	_record("place", "%s bauen" % n.name, before, { "node": n, "split": split, "achieved": got })
	solve(0.0)
	pv["node_id"] = n.id
	return pv

func can_remove_node(id: int) -> bool:
	return nodes.has(id) and BUILD_KEYS.has(nodes[id].kind)

func _remove_lines_of(id: int) -> void:
	for line in lines.values().duplicate():
		if line.a == id or line.b == id:
			_drop_line(line)

## The good zone of this kind at p and how many of its slots are taken.
func zone_slots(kind: int, p: Vector2) -> Dictionary:
	for z in Geo.zones():
		if z.kind != kind or p.distance_to(z.center) > z.radius:
			continue
		var used := 0
		for n in nodes.values():
			if n.kind == kind and n.pos.distance_to(z.center) <= z.radius:
				used += 1
		return { "name": z.name, "used": used }
	return { "name": "", "used": 0 }

static func _is_park(kind: int) -> bool:
	return kind == K.WIND or kind == K.SOLAR

## Parks close to each other share one connection, and a Speicher next to a
## park joins that cluster: the nodes a new `kind` at p links to for free.
## Two Speicher alone do not link. The place preview draws the same list.
func auto_link_partners(kind: int, p: Vector2, except := -1) -> Array:
	var out: Array = []
	var consumer := kind == K.INDUSTRY or kind == K.HOUSING
	if not _is_park(kind) and kind != K.BATTERY and kind != K.HUB and not consumer:
		return out
	for o in nodes.values():
		if o.id == except:
			continue
		var d: float = o.pos.distance_to(p)
		var near := d <= Config.AUTO_LINK_PX
		var hub_reach := d <= Config.HUB_LINK_PX
		if kind == K.HUB:
			# The hub distributes: towns in reach, parks right next to it.
			if (o.is_consumer() and hub_reach) or (_is_park(o.kind) and near):
				out.append(o.id)
		elif consumer:
			if o.kind == K.HUB and hub_reach:
				out.append(o.id)
		elif near and (_is_park(o.kind) or (o.kind == K.BATTERY and _is_park(kind)) or (o.kind == K.HUB and _is_park(kind))):
			out.append(o.id)
	return out

func _auto_link(n: PowerNode) -> void:
	for id in auto_link_partners(n.kind, n.pos, n.id):
		if parallel_count(n.id, id) > 0:
			continue # already joined (a hub put into a line to this town)
		var o: PowerNode = nodes[id]
		var line := _create_line(n.id, o.id, Config.LineSize.SMALL,
			{ "path": PackedVector2Array([n.pos, o.pos]), "length": n.pos.distance_to(o.pos) })
		line.auto = true
		_apply_capacity(line)

## The line an Umspannwerk or Speicher at p would be put into:
## { line, pos (closest point on it), segment (index in its path) } or {}.
## The nearest line wins; on a tie the oldest (lowest id), so preview and
## build always agree.
func split_target(kind: int, p: Vector2) -> Dictionary:
	if kind != K.HUB and kind != K.BATTERY:
		return {}
	var best := {}
	var best_d := Config.SPLIT_SNAP_PX + 0.001
	var ids := lines.keys()
	ids.sort()
	for id in ids:
		var line: PowerLine = lines[id]
		if line.auto:
			continue
		for i in line.path.size() - 1:
			var q := Geometry2D.get_closest_point_to_segment(p, line.path[i], line.path[i + 1])
			var d := q.distance_to(p)
			if d < best_d:
				best_d = d
				best = { "line": id, "pos": q, "segment": i }
	return best

## Replaces `line` by two lines line.a-n and n-line.b along the same path,
## same size. The price is split by length, and only the first half gives a
## token back, so demolishing both halves refunds exactly what the whole
## line would have. Returns what undo needs to put the old line back.
func _split_line(line: PowerLine, n: PowerNode, segment: int) -> Dictionary:
	var first := PackedVector2Array()
	for k in segment + 1:
		first.append(line.path[k])
	first.append(n.pos)
	var second := PackedVector2Array([n.pos])
	for k in range(segment + 1, line.path.size()):
		second.append(line.path[k])
	first = _without_repeats(first)
	second = _without_repeats(second)
	lines.erase(line.id)
	var la := _create_line(line.a, n.id, line.size, { "path": first, "length": Geo._length(first) })
	var lb := _create_line(n.id, line.b, line.size, { "path": second, "length": Geo._length(second) })
	var share := la.length_px / maxf(la.length_px + lb.length_px, 0.001)
	la.paid = line.paid * share
	lb.paid = line.paid - la.paid
	la.refund_token = line.refund_token
	lb.refund_token = false
	la.prebuilt = line.prebuilt
	lb.prebuilt = line.prebuilt
	return { "old": line, "halves": [la, lb] }

static func _without_repeats(path: PackedVector2Array) -> PackedVector2Array:
	var out := PackedVector2Array()
	for q in path:
		if out.is_empty() or out[out.size() - 1].distance_to(q) > 0.01:
			out.append(q)
	return out

func remove_node(id: int) -> void:
	if not can_remove_node(id):
		return
	var n: PowerNode = nodes[id]
	var before := _wallet()
	var its_lines: Array = []
	for line in lines.values():
		if line.a == id or line.b == id:
			its_lines.append(line)
	_remove_lines_of(id)
	if n.paid > 0.0:
		money += n.paid * Config.REFUND_SHARE
	else:
		var key: String = BUILD_KEYS[n.kind]
		inventory[key] = inventory.get(key, 0) + 1
	nodes.erase(id)
	_record("remove_node", "%s abreißen" % n.name, before, { "node": n, "lines": its_lines })
	solve(0.0)

func shutdown_coal(id: int) -> bool:
	# Only the old plants on the map pay Strukturhilfe; a self-built one is
	# demolished like a park (remove_node), else build+shutdown would be free loot.
	if not nodes.has(id) or nodes[id].kind != K.COAL or nodes[id].built:
		return false
	var n: PowerNode = nodes[id]
	# Shutting down pays Strukturhilfe and cannot be taken back. Older entries
	# could refer to its lines, so the journal starts fresh.
	journal.clear()
	_remove_lines_of(id)
	nodes.erase(id)
	for key in Config.COAL_SHUTDOWN_REWARD:
		inventory[key] = inventory.get(key, 0) + Config.COAL_SHUTDOWN_REWARD[key]
	if mode == Config.Mode.MONEY:
		money += Config.COAL_SHUTDOWN_MONEY
	events.append({ "text": "%s abgeschaltet: Strukturhilfe erhalten" % n.name, "pos": n.pos })
	_unlock("coal_off")
	solve(0.0)
	return true

func apply_buerger_pv(id: int) -> Dictionary:
	if not nodes.has(id) or nodes[id].kind != K.HOUSING:
		return { "ok": false, "reason": "Bürger-PV geht nur auf Wohngebieten" }
	if inventory.get("buerger_pv", 0) <= 0:
		return { "ok": false, "reason": "Keine Bürger-PV im Vorrat" }
	var before := _wallet()
	inventory.buerger_pv -= 1
	nodes[id].rooftop_pv += Config.BUERGER_PV_RATED
	_record("buerger_pv", "Bürger-PV in %s" % nodes[id].name, before, { "node": nodes[id] })
	events.append({ "text": "Bürger-PV in %s" % nodes[id].name, "pos": nodes[id].pos })
	solve(0.0)
	return { "ok": true, "reason": "" }

## Play-test 2: Bürger-PV could not be taken off again. Demolish on a housing
## area removes one package and gives its token back (it was never bought).
func remove_buerger_pv(id: int) -> Dictionary:
	if not nodes.has(id) or nodes[id].kind != K.HOUSING:
		return { "ok": false, "reason": "Bürger-PV gibt es nur auf Wohngebieten" }
	if nodes[id].rooftop_pv < Config.BUERGER_PV_RATED - 0.001:
		return { "ok": false, "reason": "Hier ist keine Bürger-PV" }
	var before := _wallet()
	nodes[id].rooftop_pv = maxf(0.0, nodes[id].rooftop_pv - Config.BUERGER_PV_RATED)
	inventory.buerger_pv = inventory.get("buerger_pv", 0) + 1
	_record("remove_buerger_pv", "Bürger-PV in %s abbauen" % nodes[id].name, before, { "node": nodes[id] })
	events.append({ "text": "Bürger-PV in %s abgebaut: zurück im Vorrat" % nodes[id].name, "pos": nodes[id].pos })
	solve(0.0)
	return { "ok": true, "reason": "" }

## What the roofs of an area make right now (GW).
func rooftop_now(n) -> float:
	return n.rooftop_pv * sun() * solar_mult

## Demand before the area's own roofs: housing follows the day curve.
func gross_demand(n) -> float:
	if n.kind == K.HOUSING:
		return n.base_demand * growth() * housing_curve(hour_of_day())
	return n.demand

# --- Undo ---------------------------------------------------------------------------
# Every build or demolish action writes one entry: what it changed in the
# wallet (tokens and money) and the objects needed to reverse it. Undo checks
# everything first and only then changes state, so a refused undo leaves the
# game exactly as it was. Only the newest entry can be undone (a stack), so
# an entry never refers to something a later action changed.

## Newest last. { type, label, at, tokens: {key: delta}, money: delta, ... }
var journal: Array = []

func _wallet() -> Dictionary:
	return { "inventory": inventory.duplicate(), "money": money }

func _record(type: String, label: String, before: Dictionary, data: Dictionary) -> void:
	var tokens := {}
	for key in inventory:
		var d: int = inventory[key] - before.inventory.get(key, 0)
		if d != 0:
			tokens[key] = d
	var entry := { "type": type, "label": label, "at": hour_total, "tokens": tokens, "money": money - before.money }
	entry.merge(data)
	journal.append(entry)
	if journal.size() > Config.UNDO_MAX:
		journal.pop_front()

## Entries older than the window go. Older entries lie lower in the stack, so
## the expired ones are always at the bottom.
func _prune_journal() -> void:
	while not journal.is_empty() and hour_total - journal[0].at > Config.UNDO_HOURS:
		journal.pop_front()

## What the next undo would take back, or "" if nothing.
func undo_label() -> String:
	_prune_journal()
	return "" if journal.is_empty() else journal.back().label

func undo() -> Dictionary:
	_prune_journal()
	if journal.is_empty():
		return { "ok": false, "reason": "Nichts zum Zurücknehmen" }
	var e: Dictionary = journal.back()
	var reason := _undo_blocker(e)
	if reason != "":
		return { "ok": false, "reason": reason }
	# All checks passed: from here on nothing can fail half-way.
	for key in e.tokens:
		inventory[key] = inventory.get(key, 0) - e.tokens[key]
	money -= e.money
	match e.type:
		"build_line":
			lines.erase(e.line.id)
		"remove_line":
			_restore_line(e.line)
		"place":
			for id in e.get("achieved", []):
				achieved.erase(id)
			for line in lines.values().duplicate():
				if line.a == e.node.id or line.b == e.node.id:
					lines.erase(line.id)
			nodes.erase(e.node.id)
			if not e.split.is_empty():
				# The very same line object: same id, size, price and path.
				_restore_line(e.split.old)
		"remove_node":
			nodes[e.node.id] = e.node
			for line in e.lines:
				_restore_line(line)
		"buerger_pv":
			e.node.rooftop_pv -= Config.BUERGER_PV_RATED
		"remove_buerger_pv":
			e.node.rooftop_pv += Config.BUERGER_PV_RATED
		"upgrade_line":
			e.line.size = Config.LineSize.SMALL
			e.line.paid = e.old_paid
			e.line.refund_token = e.old_refund_token
			_apply_capacity(e.line)
	journal.pop_back()
	solve(0.0)
	return { "ok": true, "reason": "", "label": e.label }

func _restore_line(line: PowerLine) -> void:
	_apply_capacity(line)
	lines[line.id] = line

## Why the newest entry cannot be undone right now, or "".
func _undo_blocker(e: Dictionary) -> String:
	for key in e.tokens:
		if inventory.get(key, 0) - e.tokens[key] < 0:
			return "Zurück geht nicht: der Vorrat wurde schon verbaut"
	if money - e.money < -0.001:
		return "Zurück geht nicht: zu wenig Geld (%.0f Mio € nötig)" % e.money
	match e.type:
		"build_line", "upgrade_line":
			if not lines.has(e.line.id):
				return "Die Trasse gibt es nicht mehr"
		"remove_line":
			if not nodes.has(e.line.a) or not nodes.has(e.line.b):
				return "Ein Ende der Trasse gibt es nicht mehr"
			if parallel_count(e.line.a, e.line.b) >= Config.MAX_PARALLEL:
				return "Höchstens %d Trassen zwischen zwei Punkten" % Config.MAX_PARALLEL
		"place", "buerger_pv", "remove_buerger_pv":
			if not nodes.has(e.node.id):
				return "Das gibt es nicht mehr"
			for half in e.get("split", {}).get("halves", []):
				if not lines.has(half.id):
					return "Die Trasse gibt es nicht mehr"
		"remove_node":
			for line in e.lines:
				var other: int = line.b if line.a == e.node.id else line.a
				if not nodes.has(other):
					return "Eine Verbindung gibt es nicht mehr"
	return ""

# --- Read helpers for the UI ----------------------------------------------------------

func green_share() -> float:
	if total_delivered <= 0.01:
		return 0.0
	return clampf(total_green / total_delivered, 0.0, 1.0)

func now_green_share() -> float:
	var d := now_green + now_storage + now_import + now_coal
	if d <= 0.01:
		return 0.0
	return (now_green + now_storage + now_import) / d

func co2_share() -> float:
	return co2_used / co2_budget
