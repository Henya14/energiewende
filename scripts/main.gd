## Root: owns the sim, routes input to build actions, drives time and overlays.
extends Node2D

const Config := preload("res://scripts/config.gd")
const Geo := preload("res://scripts/geo.gd")
const Sim := preload("res://scripts/sim/sim.gd")
const WorldView := preload("res://scripts/world_view.gd")
const Hud := preload("res://scripts/ui/hud.gd")
const Background := preload("res://scripts/background.gd")
const K := Config.Kind

const PLACE_KINDS := { "wind": K.WIND, "solar": K.SOLAR, "battery": K.BATTERY, "hub": K.HUB }

var sim: Sim
var background
var world
var hud
## Index into Config.SPEEDS (0 = pause).
var speed := 0
var _speed_before_pause := 2
var tool := "line_small"
var drag_from := -1
var hover_line := -1
var pending_coal := -1
var _last_state := ""

# Screenshot automation: godot --path . -- --shot=out.png --scenario=play --hours=12
var _shot_path := ""
var _shot_frames := -1

func _ready() -> void:
	background = Background.new()
	add_child(background)
	world = WorldView.new()
	add_child(world)
	hud = Hud.new()
	add_child(hud)
	hud.tool_selected.connect(_on_tool_selected)
	hud.speed_selected.connect(_on_speed_selected)
	hud.mode_chosen.connect(start_game)
	hud.upgrade_chosen.connect(func(i): sim.choose_upgrade(i))
	hud.confirm_answered.connect(_on_confirm)
	if not _run_scenario_from_args():
		hud.show_start()

func start_game(mode: int, seed_value := -1) -> void:
	sim = Sim.new()
	sim.start(mode, seed_value if seed_value >= 0 else randi())
	world.sim = sim
	hud.sim = sim
	hud.close_overlay()
	_last_state = sim.state
	pending_coal = -1
	_cancel_drag()
	# Start paused so the player can look at the map first.
	hud.select_speed(0)
	speed = 0
	hud.select_tool("line_small")
	hud.toast("Pausiert: schau dir die Karte an, dann Leertaste oder 1×")
	_on_tool_selected("line_small")

# --- Time ---------------------------------------------------------------------

func _process(delta: float) -> void:
	_tick_screenshot()
	if sim == null:
		return
	if speed > 0 and sim.state == "running" and pending_coal == -1:
		sim.advance(delta * 24.0 / Config.REAL_SECONDS_PER_DAY * Config.SPEEDS[speed])
	for e in sim.events:
		hud.toast(e.text)
		if e.pos != null:
			world.add_pulse(e.pos)
	sim.events.clear()
	if sim.state != _last_state:
		_on_state_changed()
	hud.refresh(delta)
	_update_info()

func _on_state_changed() -> void:
	_last_state = sim.state
	_cancel_drag()
	match sim.state:
		"upgrade":
			hud.show_upgrades(sim.upgrade_choices, sim.day() - 1)
		"running":
			hud.close_overlay()
		"lost", "won":
			hud.show_end(sim.state == "won", sim.end_reason, _stats_text())

func _stats_text() -> String:
	var t := "Erreicht: Tag %d\nÖkostrom-Anteil: %d %%\nCO₂-Budget verbraucht: %d %%\nAbgeregelter Ökostrom: %d GWh\nNicht gelieferter Strom: %d GWh" % [
		mini(sim.day(), Config.DAYS_TO_WIN), roundi(sim.green_share() * 100), roundi(sim.co2_share() * 100),
		roundi(sim.total_curtailed), roundi(sim.total_unserved)]
	if sim.mode == Config.Mode.MONEY:
		t += "\nBudget am Ende: %.0f Mio €" % sim.money
	return t

func _on_speed_selected(i: int) -> void:
	speed = i
	if i > 0:
		_speed_before_pause = i

# --- Tools and input ----------------------------------------------------------------

func _on_tool_selected(t: String) -> void:
	tool = t
	_cancel_drag()
	world.place_kind = PLACE_KINDS.get(t, -1)
	world.place_preview = {}
	world.show_zone_kind = K.WIND if t == "wind" else (K.SOLAR if t == "solar" else -1)

func _line_size() -> int:
	return Config.LineSize.BIG if tool == "line_big" else Config.LineSize.SMALL

func _cancel_drag() -> void:
	drag_from = -1
	if world:
		world.drag_from = -1
		world.drag_preview = {}

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		_on_key(event)
		return
	if sim == null or sim.state != "running" or pending_coal != -1:
		return
	var pos: Vector2 = world.get_global_mouse_position()
	if event is InputEventMouseMotion:
		_on_move(pos)
	elif event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_LEFT:
			if event.pressed:
				_on_left_down(pos)
			else:
				_on_left_up(pos)
		elif event.button_index == MOUSE_BUTTON_RIGHT and event.pressed:
			_cancel_drag()
			_demolish_at(pos)

func _on_key(event: InputEventKey) -> void:
	if sim == null:
		return
	if event.keycode == KEY_SPACE:
		hud.select_speed(0 if speed > 0 else _speed_before_pause)
		_on_speed_selected(0 if speed > 0 else _speed_before_pause)
	elif event.keycode >= KEY_1 and event.keycode <= KEY_8:
		hud.select_tool(Hud.TOOLS[event.keycode - KEY_1][0])
	elif event.keycode == KEY_TAB:
		world.show_all_numbers = not world.show_all_numbers
		hud.toast("Zahlen-Ansicht an" if world.show_all_numbers else "Zahlen-Ansicht aus")
	elif event.keycode == KEY_ESCAPE:
		_cancel_drag()

func _on_move(pos: Vector2) -> void:
	var n: int = world.node_at(pos)
	world.hover_node = n
	hover_line = world.line_at(pos) if n == -1 else -1
	world.hover_line = hover_line if tool == "demolish" else -1
	world.info_line = hover_line
	if drag_from != -1:
		world.drag_pos = pos
		if n != -1 and n != drag_from:
			world.drag_preview = sim.line_preview(drag_from, n, _line_size())
		else:
			world.drag_preview = { "reason": "Ziel wählen", "ok": false }
	if PLACE_KINDS.has(tool):
		world.place_pos = pos
		world.place_preview = sim.place_preview(PLACE_KINDS[tool], pos)

func _on_left_down(pos: Vector2) -> void:
	var n: int = world.node_at(pos)
	world.selected_node = n
	match tool:
		"line_small", "line_big":
			if n != -1:
				drag_from = n
				world.drag_from = n
				world.drag_pos = pos
				world.drag_preview = { "reason": "Ziel wählen", "ok": false }
		"wind", "solar", "battery", "hub":
			var r: Dictionary = sim.place(PLACE_KINDS[tool], pos)
			if not r.ok:
				hud.toast(r.reason, true)
			world.place_preview = sim.place_preview(PLACE_KINDS[tool], pos)
		"buerger_pv":
			if n != -1:
				var r2: Dictionary = sim.apply_buerger_pv(n)
				if not r2.ok:
					hud.toast(r2.reason, true)
		"demolish":
			_demolish_at(pos)

func _on_left_up(pos: Vector2) -> void:
	if drag_from == -1:
		return
	var target: int = world.node_at(pos)
	if target != -1 and target != drag_from:
		var r: Dictionary = sim.build_line(drag_from, target, _line_size())
		if not r.ok:
			hud.toast(r.reason, true)
	_cancel_drag()

func _demolish_at(pos: Vector2) -> void:
	var n: int = world.node_at(pos)
	if n != -1:
		var node = sim.nodes[n]
		if node.kind == K.COAL:
			pending_coal = n
			var reward := "+2 kleine Trassen und +1 Windpark"
			if sim.mode == Config.Mode.MONEY:
				reward += " und %.0f Mio €" % Config.COAL_SHUTDOWN_MONEY
			hud.show_confirm("%s abschalten?" % node.name,
				"Das Kraftwerk geht für immer vom Netz, seine Trassen kommen zurück in den Vorrat. Als Strukturhilfe bekommst du %s.\n\nReicht die Versorgung ohne die Kohle?" % reward)
		elif sim.can_remove_node(n):
			sim.remove_node(n)
		elif node.is_consumer():
			hud.toast("Städte und Industrie kann man nicht abreißen", true)
		return
	var l: int = world.line_at(pos)
	if l != -1:
		sim.remove_line(l)

func _on_confirm(yes: bool) -> void:
	if yes and pending_coal != -1:
		sim.shutdown_coal(pending_coal)
	pending_coal = -1
	hud.close_overlay()

# --- Info panel ---------------------------------------------------------------------

func _update_info() -> void:
	var id: int = world.hover_node if world.hover_node != -1 else world.selected_node
	var info: Array
	if id != -1 and sim.nodes.has(id):
		info = _node_info(sim.nodes[id])
	elif hover_line != -1 and sim.lines.has(hover_line):
		info = _line_info(sim.lines[hover_line])
	else:
		info = _tool_help()
	hud.set_info(info[0], info[1])

func _node_info(n) -> Array:
	var title: String = n.name
	var body := ""
	match n.kind:
		K.INDUSTRY, K.HOUSING:
			body = "Industrie: braucht rund um die Uhr gleich viel Strom." if n.kind == K.INDUSTRY else "Wohngebiet: braucht abends am meisten, nachts weniger."
			body += "\n\nBedarf: %.1f GW\nGeliefert: %.1f GW (%d %%)" % [n.demand, n.delivered, roundi(n.served_ratio() * 100)]
			if n.pressure > 0.01:
				body += "\nBlackout-Gefahr: %d %%" % roundi(n.pressure * 100)
			if n.rooftop_pv > 0.0:
				body += "\nBürger-PV auf den Dächern: %.1f GW" % n.rooftop_pv
		K.COAL:
			body = "Zuverlässig, aber jede GWh verbraucht CO₂-Budget. Läuft nur, wenn Ökostrom nicht reicht.\n\nLiefert %.1f von %.1f GW\n\nRechtsklick: abschalten (Strukturhilfe)" % [n.produced, n.available]
		K.WIND, K.SOLAR:
			body = "Standort-Ertrag: %d %%\nVerfügbar: %.1f GW\nEingespeist: %.1f GW\nAbgeregelt: %.1f GW" % [roundi(n.site_factor * 100), n.available, n.produced, n.curtailed]
			if n.curtailed > 0.2:
				body += "\n\nDer Strom kommt nicht weg: mehr Trassen oder ein Speicher helfen."
		K.BATTERY:
			var state := "lädt" if n.battery_flow > 0.05 else ("entlädt" if n.battery_flow < -0.05 else "wartet")
			body = "Füllstand: %.0f / %.0f GWh\n%s mit %.1f GW\n\nLädt nur mit Ökostrom-Überschuss." % [n.stored, Config.BATTERY_CAPACITY, state.capitalize(), absf(n.battery_flow)]
		K.HUB:
			body = "Knotenpunkt: verbindet mehrere Trassen. Nützlich für Umwege um Gebirge."
	return [title, body]

func _line_info(l) -> Array:
	var title: String = Config.LINE_NAMES[l.size]
	var km: float = l.length_px * Config.KM_PER_PX
	var body := "%d km\nKapazität: %.1f GW (−%d %% Verlust)\nAuslastung: %d %%\nFluss: %.1f GW" % [
		roundi(km), l.capacity, roundi((1.0 - l.capacity / l.base_capacity) * 100), roundi(l.load_ratio() * 100), absf(l.flow)]
	if l.load_ratio() >= 0.97:
		body += "\n\nEngpass! Eine zweite Trasse oder eine große Trasse hilft."
	return [title, body]

func _tool_help() -> Array:
	match tool:
		"line_small":
			return ["Kleine Trasse", "Von einem Punkt zum anderen ziehen. Günstig, aber wenig Kapazität und mehr Verlust auf langen Strecken. Bis zu 3 Trassen nebeneinander."]
		"line_big":
			return ["Große Trasse (HGÜ)", "Viel Kapazität und halber Verlust: gut für den langen Weg von Nord nach Süd."]
		"wind":
			return ["Windpark", "Auf die Karte klicken. Türkise Zonen: viel Wind. Auf See nur in den Offshore-Zonen. Im Süden weht wenig."]
		"solar":
			return ["Solarpark", "Auf die Karte klicken. Gelbe Zonen: viel Sonne. Nachts liefert Solar nichts."]
		"battery":
			return ["Speicher", "Lädt mit Ökostrom, der sonst abgeregelt würde, und hilft abends und nachts."]
		"hub":
			return ["Umspannwerk", "Ein Knotenpunkt, um Trassen zu verzweigen oder um ein Gebirge herumzuführen."]
		"buerger_pv":
			return ["Bürger-PV", "Auf ein Wohngebiet klicken: Solar auf den Dächern senkt den Bedarf am Tag."]
		"demolish":
			return ["Abreißen", "Trasse oder Kraftwerk anklicken. Der Vorrat (oder die Hälfte des Preises) kommt zurück."]
	return ["", ""]

# --- Screenshot automation ------------------------------------------------------------

func _run_scenario_from_args() -> bool:
	var args := {}
	for a in OS.get_cmdline_user_args():
		var parts := a.trim_prefix("--").split("=", true, 1)
		args[parts[0]] = parts[1] if parts.size() > 1 else ""
	if not args.has("shot") and not args.has("dump"):
		return false
	_shot_path = args.get("shot", "")
	if args.has("bg"):
		background.phase_offset = float(args.bg)
	_shot_frames = 40 if _shot_path != "" else -1
	var scenario: String = args.get("scenario", "start")
	if scenario == "start":
		hud.show_start()
		return true
	start_game(int(args.get("mode", "0")), 5)
	if scenario == "play" or scenario == "upgrade" or scenario == "build":
		_demo_build()
	var hours := float(args.get("hours", "0"))
	var guard := 0
	while sim.hour_total < Config.START_HOUR + hours and sim.state != "lost" and sim.state != "won" and guard < 5000:
		if sim.state == "upgrade":
			if scenario == "upgrade":
				break
			sim.choose_upgrade(0)
		sim.advance(0.25)
		_demo_autoconnect()
		guard += 1
	if scenario == "build":
		hud.select_tool(args.get("tool", "wind"))
		var p := Geo.project(float(args.get("lon", "8.6")), float(args.get("lat", "53.6")))
		world.place_pos = p
		world.place_preview = sim.place_preview(PLACE_KINDS.get(tool, K.WIND), p)
	if args.has("drag"):
		var from := _find("Rhein-Ruhr")
		var to := _find(args.drag)
		if from != -1 and to != -1:
			hud.select_tool("line_big")
			drag_from = from
			world.drag_from = from
			world.drag_pos = sim.nodes[to].pos
			world.drag_preview = sim.line_preview(from, to, Config.LineSize.BIG)
	if args.has("numbers"):
		world.show_all_numbers = true
	if args.has("dump"):
		_dump_state(args.dump)
		get_tree().quit()
	speed = 0
	hud.select_speed(0)
	print("scenario done: hour ", sim.hour_total, " nodes ", sim.nodes.size(), " lines ", sim.lines.size(), " state ", sim.state)
	return true

## Writes the current game state as JSON (for style mockups outside Godot).
func _dump_state(path: String) -> void:
	var v2 := func(p: Vector2) -> Array: return [snappedf(p.x, 0.1), snappedf(p.y, 0.1)]
	var poly := func(pts: PackedVector2Array) -> Array:
		var out := []
		for p in pts:
			out.append(v2.call(p))
		return out
	var kinds := { K.INDUSTRY: "industry", K.HOUSING: "housing", K.COAL: "coal", K.WIND: "wind", K.SOLAR: "solar", K.BATTERY: "battery", K.HUB: "hub" }
	var data := { "viewport": [1280, 720], "map": {}, "nodes": [], "lines": [], "summary": {} }
	data.map.outline = poly.call(Geo.outline())
	data.map.seas = Geo.seas().map(func(x): return poly.call(x))
	data.map.rivers = Geo.rivers().map(func(x): return poly.call(x))
	data.map.mountains = Geo.mountains().map(func(m): return { "name": m.name, "poly": poly.call(m.poly) })
	data.map.zones = Geo.zones().map(func(z): return { "name": z.name, "kind": kinds[z.kind], "center": v2.call(z.center), "radius": z.radius, "factor": z.factor })
	for n in sim.nodes.values():
		data.nodes.append({ "id": n.id, "kind": kinds[n.kind], "name": n.name, "pos": v2.call(n.pos), "label_side": n.label_side,
			"demand": snappedf(n.demand, 0.1), "delivered": snappedf(n.delivered, 0.1), "available": snappedf(n.available, 0.1),
			"produced": snappedf(n.produced, 0.1), "curtailed": snappedf(n.curtailed, 0.1), "stored": snappedf(n.stored, 0.1),
			"served_ratio": snappedf(n.served_ratio(), 0.01), "blackout_timer": snappedf(n.pressure, 0.01), "radius": world.node_radius(n) })
	for l in sim.lines.values():
		data.lines.append({ "a": l.a, "b": l.b, "size": "big" if l.size == Config.LineSize.BIG else "small", "path": poly.call(l.path),
			"flow_a_to_b": snappedf(l.flow, 0.1), "capacity": snappedf(l.capacity, 0.1), "load": snappedf(l.load_ratio(), 0.01),
			"flow_green": snappedf(l.flow_by_source[0], 0.1), "flow_storage": snappedf(l.flow_by_source[1], 0.1), "flow_coal": snappedf(l.flow_by_source[2], 0.1) })
	var soon := sim.upcoming()
	if not soon.is_empty():
		data.upcoming = { "name": soon.name, "kind": kinds[soon.kind], "pos": v2.call(soon.pos), "demand": soon.demand, "hours": soon.hours }
	data.summary = { "mode": "tokens" if sim.mode == Config.Mode.TOKENS else "money", "day": sim.day(), "hour": sim.hour_of_day(),
		"sun": sim.sun(), "wind": sim.wind(), "now_green": sim.now_green, "now_storage": sim.now_storage, "now_coal": sim.now_coal,
		"now_unserved": sim.now_unserved, "now_demand": sim.now_demand, "coal_reserve": sim.now_coal_reserve, "curtailed": sim.now_curtailed,
		"co2_share": sim.co2_share(), "green_share": sim.green_share(), "inventory": sim.inventory, "money": sim.money,
		"tools": Hud.TOOLS.map(func(t): return t[1]) }
	var f := FileAccess.open(path, FileAccess.WRITE)
	f.store_string(JSON.stringify(data, "  "))
	f.close()
	print("dumped ", path)

func _find(node_name: String) -> int:
	for n in sim.nodes.values():
		if n.name == node_name:
			return n.id
	return -1

func _demo_build() -> void:
	sim.inventory.line_big += 2
	sim.inventory.wind += 1
	sim.inventory.battery += 1
	var w1: Dictionary = sim.place(K.WIND, Geo.project(7.2, 54.3))
	var w2: Dictionary = sim.place(K.WIND, Geo.project(8.3, 53.55))
	var hub: Dictionary = sim.place(K.HUB, Geo.project(8.0, 52.4))
	var sol: Dictionary = sim.place(K.SOLAR, Geo.project(7.4, 50.55))
	var bat: Dictionary = sim.place(K.BATTERY, Geo.project(7.65, 51.25))
	if w1.ok and hub.ok:
		sim.build_line(w1.node_id, hub.node_id, Config.LineSize.BIG)
	if w2.ok and hub.ok:
		sim.build_line(w2.node_id, hub.node_id, Config.LineSize.SMALL)
	var ruhr := _find("Rhein-Ruhr")
	if hub.ok:
		sim.build_line(hub.node_id, ruhr, Config.LineSize.BIG)
	if sol.ok:
		sim.build_line(sol.node_id, _find("Rhein-Ruhr"), Config.LineSize.SMALL)
	if bat.ok:
		sim.build_line(bat.node_id, ruhr, Config.LineSize.SMALL)

## Screenshot helper only: connects new consumers to the nearest node.
func _demo_autoconnect() -> void:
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
			sim.inventory.line_small += 1
			sim.build_line(n.id, best, Config.LineSize.SMALL)

func _tick_screenshot() -> void:
	if _shot_frames < 0:
		return
	_shot_frames -= 1
	if _shot_frames == 0:
		await RenderingServer.frame_post_draw
		var img := get_viewport().get_texture().get_image()
		img.save_png(_shot_path)
		print("saved ", _shot_path)
		get_tree().quit()
