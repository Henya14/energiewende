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

var _tick_acc := 0.0

# --- Setup -------------------------------------------------------------------

func start(p_mode: int, seed_value: int = 1) -> void:
	mode = p_mode
	rng.seed = seed_value
	noise.seed = seed_value
	noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise.frequency = 0.06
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
	spawn_pool = []
	var tier_keys := tiers.keys()
	tier_keys.sort()
	for t in tier_keys:
		var group: Array = tiers[t]
		_shuffle(group)
		spawn_pool.append_array(group)

	for sl in Geo.START_LINES:
		var r := Geo.route(nodes[by_name[sl[0]]].pos, nodes[by_name[sl[1]]].pos)
		var line := _create_line(by_name[sl[0]], by_name[sl[1]], sl[2], r)
		line.prebuilt = true

	next_spawn_at = hour_total + Config.SPAWN_INTERVAL_START
	_announced = ""
	solve(0.0)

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
	var v := noise.get_noise_1d(hour_total)
	return clampf(0.5 + v * 0.9, 0.08, 1.0)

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

## Distributes power for the current hour. With dt > 0 it also books energy,
## money, CO2 and the pressure rings; with dt = 0 it only refreshes the flows
## (after a build action).
func solve(dt: float) -> void:
	_update_power_values()
	for line in lines.values():
		line.reset_flow()
	FlowSolver.reset_delivered(nodes)

	var green := {}
	var storage := {}
	var coal := {}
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
		if n.is_consumer() and n.demand > 0.0:
			need[n.id] = n.demand

	# Merit order: renewables first, then storage, then coal.
	# Leftover renewables charge the storage; the rest is curtailed.
	var room_before := room.duplicate()
	var storage_before := storage.duplicate()
	now_green = FlowSolver.push(nodes, lines, green, need, PowerLine.Source.GREEN)
	now_storage = FlowSolver.push(nodes, lines, storage, need, PowerLine.Source.STORAGE)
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
	var delivered := now_demand - now_unserved
	total_delivered += delivered * dt
	total_green += (now_green + now_storage) * dt
	total_coal += now_coal * dt
	total_unserved += now_unserved * dt
	total_curtailed += now_curtailed * dt
	co2_used += now_coal * dt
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
	if co2_used > Config.CO2_BUDGET_GWH:
		_lose("Das CO₂-Budget ist aufgebraucht. Zu viel Kohlestrom.")

func _lose(reason: String) -> void:
	state = "lost"
	end_reason = reason

func _spawn_next() -> void:
	var place: Dictionary = spawn_pool.pop_front()
	var n := _add_place(place)
	for key in Config.NEW_AREA_GIFT:
		inventory[key] = inventory.get(key, 0) + Config.NEW_AREA_GIFT[key]
	events.append({ "text": "Neu: %s (%s, %.1f GW) · +1 kleine Trasse zum Anschließen" % [n.name, Config.KIND_NAMES[n.kind], n.base_demand * growth()], "pos": n.pos })
	var progress := clampf((hour_total - Config.START_HOUR) / (24.0 * Config.DAYS_TO_WIN), 0.0, 1.0)
	next_spawn_at = hour_total + spawn_interval(progress)

## Hours until the next area, shrinking over the week (progress 0..1).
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
	return { "name": place.name, "kind": place.kind, "pos": Geo.project(place.lon, place.lat),
		"demand": place.get("demand", 0.0), "hours": maxf(0.0, hours) }

func _end_of_day(finished_day: int) -> void:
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
	upgrade_choices = pool.slice(0, 3)
	supply_choices = Config.DAILY_SUPPLY.duplicate()
	state = "upgrade"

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
	var r := Geo.route(nodes[a].pos, nodes[b].pos)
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
	# One step, nothing in between can fail: give the small line back, pay the big one.
	if old_paid > 0.0:
		money += old_paid
	else:
		inventory.line_small = inventory.get("line_small", 0) + 1
	_pay(p, "line_big")
	line.size = Config.LineSize.BIG
	line.paid = p.cost
	_apply_capacity(line)
	_record("upgrade_line", "Trasse aufwerten", before, { "line": line, "old_paid": old_paid })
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
	else:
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

func place_preview(kind: int, p: Vector2) -> Dictionary:
	var result := { "ok": false, "reason": "", "factor": 1.0, "cost": 0.0, "uses_token": false }
	if not BUILD_KEYS.has(kind):
		result.reason = "Kann man nicht bauen"
		return result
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
	var before := _wallet()
	_pay(pv, BUILD_KEYS[kind])
	var n := _new_node(kind, p, Config.KIND_NAMES[kind])
	n.site_factor = pv.factor
	n.base_demand = 0.0
	n.paid = pv.cost
	n.built = true
	if kind == K.COAL:
		n.rated = Config.NEW_COAL_RATED
	_auto_link(n)
	_record("place", "%s bauen" % n.name, before, { "node": n })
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

## Parks close to each other share one connection: link them for free.
func _auto_link(n: PowerNode) -> void:
	if n.kind != K.WIND and n.kind != K.SOLAR:
		return
	for o in nodes.values():
		if o.id == n.id or (o.kind != K.WIND and o.kind != K.SOLAR):
			continue
		if o.pos.distance_to(n.pos) > Config.AUTO_LINK_PX:
			continue
		var line := _create_line(n.id, o.id, Config.LineSize.SMALL,
			{ "path": PackedVector2Array([n.pos, o.pos]), "length": n.pos.distance_to(o.pos) })
		line.auto = true
		_apply_capacity(line)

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
			for line in lines.values().duplicate():
				if line.a == e.node.id or line.b == e.node.id:
					lines.erase(line.id)
			nodes.erase(e.node.id)
		"remove_node":
			nodes[e.node.id] = e.node
			for line in e.lines:
				_restore_line(line)
		"buerger_pv":
			e.node.rooftop_pv -= Config.BUERGER_PV_RATED
		"upgrade_line":
			e.line.size = Config.LineSize.SMALL
			e.line.paid = e.old_paid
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
		"place", "buerger_pv":
			if not nodes.has(e.node.id):
				return "Das gibt es nicht mehr"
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
	var d := now_green + now_storage + now_coal
	if d <= 0.01:
		return 0.0
	return (now_green + now_storage) / d

func co2_share() -> float:
	return co2_used / Config.CO2_BUDGET_GWH
