## Golden master for the TypeScript rebuild: plays fixed scenarios with the
## Godot sim and writes, for every game hour, what the game looks like
## (totals, every node, every line, inventory, choices, events). The TS port
## must produce the same trace (web/test/golden.test.ts).
##
## godot --headless --path . --script res://tools/golden/trace.gd
## Writes web/test/golden/<scenario>.json.
extends SceneTree

const Config := preload("res://scripts/config.gd")
const Geo := preload("res://scripts/geo.gd")
const Sim := preload("res://scripts/sim/sim.gd")
const K := Config.Kind

const STEP := 0.25

## Every scenario: mode, seed, how many days, whether blackouts and the CO2
## budget are switched off (so a weak player still sees all seven days), and
## actions at fixed game hours. The demo player (as in the screenshot mode of
## main.gd) builds a start network and connects each new area to the nearest
## point; evenings take the first upgrade and the first supply.
const SCENARIOS := [
	{ "name": "tokens_seed1", "mode": 0, "seed": 1, "days": 7, "endless": true, "demo": true, "actions": [] },
	{ "name": "tokens_seed3_real", "mode": 0, "seed": 3, "days": 7, "endless": false, "demo": true, "actions": [] },
	{ "name": "money_seed5", "mode": 1, "seed": 5, "days": 7, "endless": true, "demo": true, "actions": [] },
	{ "name": "actions_seed2", "mode": 0, "seed": 2, "days": 4, "endless": true, "demo": false, "actions": [
		["give", 7.0, { "wind": 3, "solar": 3, "battery": 2, "hub": 2, "coal": 1, "line_small": 6, "line_big": 3, "buerger_pv": 2 }],
		["place", 7.0, "w1", K.WIND, 7.2, 54.3],
		["place", 7.0, "w2", K.WIND, 7.6, 54.15],
		["place", 7.0, "bad", K.WIND, 10.0, 47.4],
		["line", 7.25, "w1", "Rhein-Ruhr", 1],
		["place", 7.5, "s1", K.SOLAR, 8.3, 49.0],
		["line", 7.5, "s1", "Rhein-Ruhr", 0],
		["undo", 8.0],
		["line", 8.0, "s1", "Rhein-Ruhr", 1],
		["place", 9.0, "h1", K.HUB, 9.2, 52.6],
		["place", 9.25, "b1", K.BATTERY, 8.2, 53.4],
		["line", 9.25, "b1", "Rhein-Ruhr", 0],
		["line", 9.5, "Rhein-Ruhr", "Berlin", 0],
		["upgrade", 10.0, "Rhein-Ruhr", "Berlin"],
		["undo", 10.25],
		["upgrade", 10.5, "Rhein-Ruhr", "Berlin"],
		["place", 10.75, "h2", K.HUB, 10.25, 51.97],
		["pv", 11.0, "Rhein-Ruhr"],
		["pv", 11.0, "Berlin"],
		["unpv", 11.5, "Berlin"],
		["place", 12.0, "c1", K.COAL, 11.0, 52.4],
		["line", 12.0, "c1", "Berlin", 1],
		["line", 12.5, "Import Skandinavien", "Berlin", 1],
		["line", 12.5, "Import Alpen", "w1", 0],
		["remove_line", 13.0, "w1", "Rhein-Ruhr"],
		["undo", 13.25],
		["remove_node", 14.0, "w2"],
		["undo", 14.25],
		["remove_node", 15.0, "s1"],
		["line", 16.0, "h1", "Rhein-Ruhr", 0],
		["shutdown", 20.0, "Lausitz"],
		["undo", 20.25],
		["connect_all", 31.0],
		["shutdown", 40.0, "Rheinisches Revier"],
	] },
]

func _initialize() -> void:
	var dir := ProjectSettings.globalize_path("res://") + "web/test/golden/"
	DirAccess.make_dir_recursive_absolute(dir)
	for sc in SCENARIOS:
		var trace := run(sc)
		var f := FileAccess.open(dir + sc.name + ".json", FileAccess.WRITE)
		f.store_string(JSON.stringify(trace, "", true, true))
		f.close()
		print("%s: %d hours, ended %s at %.2f" % [sc.name, trace.hours.size(), trace.end.state, trace.end.hour_total])
	quit()

func run(sc: Dictionary) -> Dictionary:
	var sim := Sim.new()
	sim.start(sc.mode, sc.seed)
	var labels := {}
	var results: Array = []
	var hours: Array = []
	var events: Array = []
	if sc.demo:
		demo_build(sim)
	var actions: Array = sc.actions.duplicate(true)
	var last_hour := -1
	var end_hour: float = Config.START_HOUR + 24.0 * sc.days
	while sim.hour_total < end_hour and sim.state != "won" and sim.state != "lost":
		while not actions.is_empty() and sim.hour_total >= actions[0][1]:
			results.append(act(sim, actions.pop_front(), labels))
		if sim.state == "upgrade":
			sim.choose_upgrade(0, 0)
			results.append({ "op": "choose", "hour": sim.hour_total, "inventory": _sorted(sim.inventory) })
		sim.advance(STEP)
		if sc.endless:
			for n in sim.nodes.values():
				n.pressure = 0.0
			sim.co2_used = 0.0
		if sc.demo:
			demo_autoconnect(sim)
		for e in sim.events:
			events.append({ "hour": sim.hour_total, "text": e.text })
		sim.events.clear()
		var h := int(floor(sim.hour_total))
		if h != last_hour:
			last_hour = h
			hours.append(snapshot(sim))
	return { "scenario": sc, "hours": hours, "events": events, "results": results, "end": snapshot(sim) }

func snapshot(sim) -> Dictionary:
	var nodes := []
	for n in sim.nodes.values():
		nodes.append([n.id, n.kind, n.name, n.pos.x, n.pos.y, n.demand, n.delivered, n.produced, n.curtailed, n.pressure, n.stored, n.available, n.rooftop_pv])
	var lines := []
	for l in sim.lines.values():
		lines.append([l.id, l.a, l.b, l.size, l.capacity, l.flow, l.auto, l.length_px])
	return {
		"hour_total": sim.hour_total, "day": sim.day(), "state": sim.state, "money": sim.money,
		"inventory": _sorted(sim.inventory), "co2_used": sim.co2_used, "wind": sim.wind(), "sun": sim.sun(),
		"totals": [sim.total_delivered, sim.total_green, sim.total_coal, sim.total_unserved, sim.total_curtailed],
		"now": [sim.now_green, sim.now_storage, sim.now_import, sim.now_coal, sim.now_demand, sim.now_unserved, sim.now_curtailed, sim.now_coal_reserve],
		"eco": [sim.eco_tier, sim.eco_share, sim.eco_co2], "achieved": sim.achieved.duplicate(),
		"next_spawn_at": sim.next_spawn_at, "upcoming": sim.upcoming().get("name", ""),
		"upgrade_choices": sim.upgrade_choices.map(func(u): return u.id),
		"supply_choices": sim.supply_choices.map(func(u): return u.id),
		"end_reason": sim.end_reason, "nodes": nodes, "lines": lines,
	}

func _sorted(d: Dictionary) -> Dictionary:
	var out := {}
	var keys := d.keys()
	keys.sort()
	for k in keys:
		out[k] = d[k]
	return out

## Node id by label (built in this scenario) or by place name.
func _id(sim, labels: Dictionary, key: String) -> int:
	if labels.has(key):
		return labels[key]
	for n in sim.nodes.values():
		if n.name == key:
			return n.id
	return -1

func _line_between(sim, a: int, b: int) -> int:
	for l in sim.lines.values():
		if (l.a == a and l.b == b) or (l.a == b and l.b == a):
			return l.id
	return -1

func _result(op: String, sim, r: Dictionary) -> Dictionary:
	var out := { "op": op, "hour": sim.hour_total }
	for k in ["ok", "reason", "cost", "uses_token", "refund", "node_id", "line_id", "km", "capacity"]:
		if r.has(k):
			out[k] = r[k]
	return out

func act(sim, a: Array, labels: Dictionary) -> Dictionary:
	match a[0]:
		"give":
			for k in a[2]:
				sim.inventory[k] = sim.inventory.get(k, 0) + a[2][k]
			return { "op": "give", "hour": sim.hour_total }
		"place":
			var r: Dictionary = sim.place(a[3], Geo.project(a[4], a[5]))
			if r.ok:
				labels[a[2]] = r.node_id
			return _result("place " + a[2], sim, r)
		"line":
			return _result("line", sim, sim.build_line(_id(sim, labels, a[2]), _id(sim, labels, a[3]), a[4]))
		"upgrade":
			return _result("upgrade", sim, sim.upgrade_line(_line_between(sim, _id(sim, labels, a[2]), _id(sim, labels, a[3]))))
		"undo":
			return _result("undo", sim, sim.undo())
		"pv":
			return _result("pv", sim, sim.apply_buerger_pv(_id(sim, labels, a[2])))
		"unpv":
			return _result("unpv", sim, sim.remove_buerger_pv(_id(sim, labels, a[2])))
		"remove_line":
			sim.remove_line(_line_between(sim, _id(sim, labels, a[2]), _id(sim, labels, a[3])))
			return { "op": "remove_line", "hour": sim.hour_total, "lines": sim.lines.size() }
		"remove_node":
			sim.remove_node(_id(sim, labels, a[2]))
			return { "op": "remove_node", "hour": sim.hour_total, "nodes": sim.nodes.size() }
		"shutdown":
			return { "op": "shutdown", "hour": sim.hour_total, "ok": sim.shutdown_coal(_id(sim, labels, a[2])) }
		"connect_all":
			sim.inventory["line_big"] = sim.inventory.get("line_big", 0) + 20
			demo_autoconnect(sim)
			return { "op": "connect_all", "hour": sim.hour_total, "lines": sim.lines.size() }
	return { "op": "unknown " + str(a[0]) }

# --- The demo player, as in main.gd (_demo_build, _demo_autoconnect) -----------

func demo_build(sim) -> void:
	sim.inventory.line_big += 2
	sim.inventory.wind += 1
	sim.inventory.battery += 1
	var w1: Dictionary = sim.place(K.WIND, Geo.project(7.2, 54.3))
	var w2: Dictionary = sim.place(K.WIND, Geo.project(8.3, 53.55))
	var hub: Dictionary = sim.place(K.HUB, Geo.project(8.0, 52.4))
	var sol: Dictionary = sim.place(K.SOLAR, Geo.project(7.4, 50.55))
	var bat: Dictionary = sim.place(K.BATTERY, Geo.project(7.65, 51.25))
	var ruhr := -1
	for n in sim.nodes.values():
		if n.name == "Rhein-Ruhr":
			ruhr = n.id
	if w1.ok and hub.ok:
		sim.build_line(w1.node_id, hub.node_id, Config.LineSize.BIG)
	if w2.ok and hub.ok:
		sim.build_line(w2.node_id, hub.node_id, Config.LineSize.SMALL)
	if hub.ok:
		sim.build_line(hub.node_id, ruhr, Config.LineSize.BIG)
	if sol.ok:
		sim.build_line(sol.node_id, ruhr, Config.LineSize.SMALL)
	if bat.ok:
		sim.build_line(bat.node_id, ruhr, Config.LineSize.SMALL)

func demo_autoconnect(sim) -> void:
	for n in sim.nodes.values():
		if not n.is_consumer():
			continue
		var connected := false
		for l in sim.lines.values():
			if l.a == n.id or l.b == n.id:
				connected = true
				break
		if connected:
			continue
		var best := -1
		var best_d := INF
		for m in sim.nodes.values():
			if m.id == n.id:
				continue
			var d: float = m.pos.distance_to(n.pos)
			if d < best_d and sim.line_preview(n.id, m.id, Config.LineSize.SMALL).reason == "":
				best_d = d
				best = m.id
		if best != -1:
			var size := Config.LineSize.SMALL
			if sim.line_preview(n.id, best, size).capacity < n.base_demand * sim.growth() * 1.4:
				size = Config.LineSize.BIG
			sim.inventory[Sim.line_key(size)] += 1
			sim.build_line(n.id, best, size)
