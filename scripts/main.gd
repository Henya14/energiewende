## Root: owns the sim, routes input to build actions, drives time and overlays.
extends Node2D

const Config := preload("res://scripts/config.gd")
const Geo := preload("res://scripts/geo.gd")
const Sim := preload("res://scripts/sim/sim.gd")
const WorldView := preload("res://scripts/world_view.gd")
const Hud := preload("res://scripts/ui/hud.gd")
const Background := preload("res://scripts/background.gd")
const Selection := preload("res://scripts/ui/selection.gd")
const FlowSolver := preload("res://scripts/sim/flow_solver.gd")
const Menu := preload("res://scripts/ui/menu.gd")
const StatsPanel := preload("res://scripts/ui/stats_panel.gd")
const Audio := preload("res://scripts/audio.gd")
const K := Config.Kind

const PLACE_KINDS := { "wind": K.WIND, "solar": K.SOLAR, "battery": K.BATTERY, "hub": K.HUB, "coal": K.COAL }

var sim: Sim
var background
var world
var hud
var menu
var stats
var audio
## A finger is less exact than a mouse: points and lines react this much further out.
const TOUCH_PAD := 10.0
var touch := false
var rotate_hint: Control

## Index into Config.SPEEDS (0 = pause).
var speed := 0
var _speed_before_pause := 2
## Active tool; "select" means nothing gets built. Mirrors selection.tool.
var tool := "select"
var selection := Selection.new()
var drag_from := -1
var hover_line := -1
var pending_coal := -1
var _last_state := ""
## Speed before the menu paused the game.
var _menu_speed := 0
## Real seconds the sim may advance in one frame at most.
const MAX_SIM_FRAME_SECONDS := 0.1

# Screenshot automation: godot --path . -- --shot=out.png --scenario=play --hours=12
var _shot_path := ""
var _shot_frames := -1

func _ready() -> void:
	# Phones: the canvas is scaled down to about half, so a finger needs more
	# reach than a mouse, and portrait leaves the game tiny (rotate hint).
	touch = DisplayServer.is_touchscreen_available() or "--touch" in OS.get_cmdline_user_args()
	background = Background.new()
	add_child(background)
	world = WorldView.new()
	add_child(world)
	world.touch_pad = TOUCH_PAD if touch else 0.0
	hud = Hud.new()
	add_child(hud)
	hud.tool_selected.connect(_on_tool_selected)
	hud.undo_pressed.connect(_undo)
	hud.speed_selected.connect(_on_speed_selected)
	hud.mode_chosen.connect(start_game)
	hud.upgrade_chosen.connect(func(i, j): sim.choose_upgrade(i, j))
	hud.confirm_answered.connect(_on_confirm)
	audio = Audio.new()
	add_child(audio)
	menu = Menu.new()
	menu.main = self
	menu.hud = hud
	menu.audio = audio
	add_child(menu)
	stats = StatsPanel.new()
	stats.main = self
	stats.hud = hud
	stats.world = world
	add_child(stats)
	rotate_hint = Hud.RotateHint.new()
	hud.add_child(rotate_hint)
	if not _run_scenario_from_args():
		menu.open_start()

func start_game(mode: int, seed_value := -1) -> void:
	var s := Sim.new()
	s.start(mode, seed_value if seed_value >= 0 else randi())
	use_sim(s, "Pausiert: schau dir die Karte an, dann Leertaste oder 1×")

## Puts a new or loaded sim on the board, paused.
func use_sim(s: Sim, message: String) -> void:
	sim = s
	world.sim = sim
	background.sim = sim
	hud.sim = sim
	hud.close_overlay()
	_reopen_state_overlay()
	pending_coal = -1
	_cancel_drag()
	# Start paused so the player can look at the map first.
	hud.select_speed(0)
	speed = 0
	selection = Selection.new()
	_on_tool_selected("select")
	stats.set_open(stats.open) # drops a highlight of the old game
	hud.toast(message)

## The menu is up: time stands still, a pending question is dropped.
func pause_for_menu() -> void:
	_menu_speed = speed
	pending_coal = -1
	_cancel_drag()
	hud.select_speed(0)
	speed = 0

func resume_from_menu() -> void:
	hud.select_speed(_menu_speed)
	_on_speed_selected(_menu_speed)
	_reopen_state_overlay()

## After a load or the menu: the next frame shows the upgrade or end card
## again if the game is in that state ("running" needs none).
func _reopen_state_overlay() -> void:
	_last_state = sim.state if sim.state == "running" else ""

# --- Time ---------------------------------------------------------------------

func _process(delta: float) -> void:
	_tick_screenshot()
	var win := get_window().size
	rotate_hint.visible = touch and win.y > win.x
	if sim == null:
		return
	menu.tick(delta)
	stats.tick(delta)
	if speed > 0 and sim.state == "running" and pending_coal == -1:
		# A long frame (slow machine, or the browser tab was in the background
		# and the page got no frames) must not turn into hours of game time in
		# one frame: that ran hundreds of flow solves at once and skipped whole
		# days. The game just runs slower for that frame.
		sim.advance(sim_hours_for_frame(delta, speed))
	for e in sim.events:
		hud.toast(e.text)
		if e.pos != null:
			world.add_pulse(e.pos)
	sim.events.clear()
	if sim.state != _last_state:
		_on_state_changed()
	hud.refresh(delta)
	_update_info()

## Game hours one frame of `delta` real seconds advances at speed index i.
static func sim_hours_for_frame(delta: float, i: int) -> float:
	return minf(delta, MAX_SIM_FRAME_SECONDS) * 24.0 / Config.REAL_SECONDS_PER_DAY * Config.SPEEDS[i]

func _on_state_changed() -> void:
	_last_state = sim.state
	_cancel_drag()
	match sim.state:
		"upgrade":
			hud.show_upgrades(sim.upgrade_choices, sim.supply_choices, sim.day() - 1, sim.eco_share, sim.eco_tier, sim.eco_co2)
		"running":
			hud.close_overlay()
		"lost", "won":
			var v: VBoxContainer = hud.show_end(sim.state == "won", sim.end_reason, _stats_text())
			var fb: Button = hud._card("Wie war's?", "Feedback an das Team schicken", 56)
			fb.pressed.connect(menu.show_feedback_from_game)
			v.add_child(fb)

func _stats_text() -> String:
	var t := "Erreicht: Tag %d\nÖkostrom-Anteil: %d %%\nCO₂-Budget verbraucht: %d %%\nAbgeregelter Ökostrom: %d GWh\nNicht gelieferter Strom: %d GWh" % [
		mini(sim.day(), Config.DAYS_TO_WIN), roundi(sim.green_share() * 100), roundi(sim.co2_share() * 100),
		roundi(sim.total_curtailed), roundi(sim.total_unserved)]
	t += "\nErfolge: %d von %d" % [sim.achieved.size(), Config.ACHIEVEMENTS.size()]
	if sim.mode == Config.Mode.MONEY:
		t += "\nBudget am Ende: %.0f Mio €" % sim.money
	return t

func _on_speed_selected(i: int) -> void:
	speed = i
	if i > 0:
		_speed_before_pause = i

# --- Tools and input ----------------------------------------------------------------

func _on_tool_selected(t: String) -> void:
	tool = selection.choose_tool(t)
	hud.select_tool(tool) # keeps the buttons in step (e.g. same tool again -> select)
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
	if menu.is_open():
		if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
			menu.escape()
		return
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
	elif event.keycode >= KEY_1 and event.keycode <= KEY_9:
		_on_tool_selected(Hud.TOOLS[event.keycode - KEY_1 + 1][0])
	elif event.keycode == KEY_0:
		_on_tool_selected("select")
	elif event.keycode == KEY_Z:
		_undo()
	elif event.keycode == KEY_S:
		stats.toggle()
	elif event.keycode == KEY_TAB:
		world.show_all_numbers = not world.show_all_numbers
		hud.toast("Zahlen-Ansicht an" if world.show_all_numbers else "Zahlen-Ansicht aus")
	elif event.keycode == KEY_ESCAPE:
		if drag_from != -1:
			_cancel_drag()
		else:
			selection.escape()
			_on_tool_selected("select")

func _on_move(pos: Vector2) -> void:
	var n: int = world.node_at(pos)
	world.hover_node = n
	hover_line = world.line_at(pos) if n == -1 else -1
	var upgradable: bool = tool == "line_big" and hover_line != -1 and sim.upgrade_preview(hover_line).ok
	world.hover_line = hover_line if tool == "demolish" or upgradable else -1
	world.hover_upgrade = upgradable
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
	match tool:
		"select":
			selection.click(n, world.line_at(pos) if n == -1 else -1)
		"line_small", "line_big":
			if n == -1 and tool == "line_big":
				var l: int = world.line_at(pos)
				if l != -1:
					var ru: Dictionary = sim.upgrade_line(l)
					hud.toast("Trasse aufgewertet: die kleine ist zurück im Vorrat" if ru.ok else ru.reason, not ru.ok)
			if n != -1:
				drag_from = n
				world.drag_from = n
				world.drag_pos = pos
				world.drag_preview = { "reason": "Ziel wählen", "ok": false }
		"wind", "solar", "battery", "hub", "coal":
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
		if node.kind == K.COAL and not node.built:
			pending_coal = n
			var reward := "+2 kleine Trassen und +1 Windpark"
			if sim.mode == Config.Mode.MONEY:
				reward += " und %.0f Mio €" % Config.COAL_SHUTDOWN_MONEY
			hud.show_confirm("%s abschalten?" % node.name,
				"Das Kraftwerk geht für immer vom Netz, seine Trassen kommen zurück in den Vorrat. Als Strukturhilfe bekommst du %s.\n\nReicht die Versorgung ohne die Kohle?" % reward)
		elif sim.can_remove_node(n):
			sim.remove_node(n)
		elif node.kind == K.HOUSING and node.rooftop_pv > 0.001:
			sim.remove_buerger_pv(n)
		elif node.is_consumer():
			hud.toast("Städte und Industrie kann man nicht abreißen", true)
		return
	var l: int = world.line_at(pos)
	if l != -1:
		if sim.lines[l].auto:
			hud.toast("Parkverbindung: verschwindet mit dem Park", true)
		sim.remove_line(l)

func _on_confirm(yes: bool) -> void:
	if yes and pending_coal != -1:
		sim.shutdown_coal(pending_coal)
	pending_coal = -1
	hud.close_overlay()

func _undo() -> void:
	if sim == null or sim.state != "running" or pending_coal != -1:
		return
	_cancel_drag()
	var r: Dictionary = sim.undo()
	hud.toast("Zurückgenommen: " + r.label if r.ok else r.reason, not r.ok)

# --- Info panel ---------------------------------------------------------------------

## The card shows the last explicit choice (picked node/line or tool), never
## what the mouse happens to hover: that was confusing in play-testing.
## A row in the statistics window was clicked: select it like on the map.
func select_from_stats(node_id: int, line_id: int) -> void:
	_on_tool_selected("select")
	selection.click(node_id, line_id)

func _update_info() -> void:
	selection.forget_missing(sim.nodes.has(selection.node), sim.lines.has(selection.line))
	world.selected_node = selection.node
	world.info_line = hover_line if hover_line != -1 else selection.line
	var src := selection.info_source()
	var info: Array
	match src[0]:
		"node": info = _node_info(sim.nodes[src[1]])
		"line": info = _line_info(sim.lines[src[1]])
		_: info = _tool_help()
	hud.set_info(info[0], info[1], info[2] if info.size() > 2 else {})

func _node_info(n) -> Array:
	var title: String = n.name
	var body := ""
	var mix := {}
	match n.kind:
		K.INDUSTRY, K.HOUSING:
			body = "Industrie: braucht rund um die Uhr gleich viel Strom." if n.kind == K.INDUSTRY else "Wohngebiet: braucht abends am meisten, nachts weniger."
			if n.rooftop_pv > 0.0:
				# Play-test 2: it was not visible how much came from the roofs.
				var gross: float = sim.gross_demand(n)
				var roof: float = sim.rooftop_now(n)
				body += "\n\nBedarf: %.1f GW\n· vom eigenen Dach (Bürger-PV): %.1f GW\n· aus dem Netz: %.1f GW, geliefert %d %%" % [gross, minf(roof, gross), n.demand, roundi(n.served_ratio() * 100)]
				if roof > gross + 0.05:
					body += "\nÜberschuss vom Dach ins Netz: %.1f GW" % (roof - gross)
				body += "\nBürger-PV: %.2f GW Spitze (Abreißen nimmt sie wieder ab)" % n.rooftop_pv
			else:
				body += "\n\nBedarf: %.1f GW\nGeliefert: %.1f GW (%d %%)" % [n.demand, n.delivered, roundi(n.served_ratio() * 100)]
			if n.pressure > 0.01:
				body += "\nBlackout-Gefahr: %d %%" % roundi(n.pressure * 100)
			if n.demand > 0.05 or (n.rooftop_pv > 0.0 and sim.rooftop_now(n) > 0.05):
				body += "\n\nWoher der Strom kommt:"
				mix = _consumer_mix(n)
		K.COAL:
			body = "Zuverlässig, aber jede GWh verbraucht CO₂-Budget. Läuft nur, wenn Ökostrom nicht reicht.\n\nLiefert %.1f von %.1f GW" % [n.produced, n.available]
			body += "\n\nSelbst gebaut. Rechtsklick: abreißen (ohne Strukturhilfe)" if n.built else "\n\nRechtsklick: abschalten (Strukturhilfe)"
		K.WIND, K.SOLAR:
			body = "Standort-Ertrag: %d %%\nVerfügbar: %.1f GW\nEingespeist: %.1f GW\nAbgeregelt: %.1f GW" % [roundi(n.site_factor * 100), n.available, n.produced, n.curtailed]
			if n.curtailed > 0.2:
				body += "\n\nDer Strom kommt nicht weg: mehr Trassen oder ein Speicher helfen."
		K.BATTERY:
			var state := "lädt" if n.battery_flow > 0.05 else ("entlädt" if n.battery_flow < -0.05 else "wartet")
			body = "Füllstand: %.0f / %.0f GWh\n%s mit %.1f GW\n\nLädt nur mit Ökostrom-Überschuss." % [n.stored, Config.BATTERY_CAPACITY, state.capitalize(), absf(n.battery_flow)]
		K.IMPORT:
			body = "Ökostrom aus den Nachbarländern (Wind und Wasser). Liefert bis %.1f GW, Tag und Nacht, aber nur %.0f GWh pro Tag. Läuft nach Wind, Sonne und Speicher, vor der Kohle.\n\nGerade: %.1f GW\nHeute noch: %.0f GWh (um Mitternacht wieder voll)\n\nBraucht eine Trasse zu deinem Netz." % [Config.RATED[K.IMPORT], Config.IMPORT_DAY_GWH, n.produced, n.stored]
		K.HUB:
			body = "Verteilt kostenlos: Städte in der Nähe und Parks direkt daneben hängen ohne eigene Trasse daran. Auch neue Gebiete, die hier auftauchen.\n\nAußerdem Knotenpunkt für Abzweige und Umwege um Gebirge."
	if n.kind in [K.WIND, K.SOLAR, K.COAL, K.BATTERY, K.IMPORT]:
		var dest: Array = sim.destinations(n.id)
		if not dest.is_empty():
			body += "\n\nWohin der Strom geht:"
			for d in dest.slice(0, 5):
				body += "\n· %s: %.1f GW" % [_where(sim.nodes[d[0]]), d[1]]
	return [title, body, mix]

## Names of the power sources, in the order of PowerLine.Source.
const MIX_NAMES := ["Ökostrom (Wind, Sonne, Import)", "Speicher", "Kohle"]
const MIX_COLORS := [Config.C_GREEN, Config.C_STORAGE, Config.C_COAL]

## The power mix of a place as parts of its demand (they add up to 100 %).
func _consumer_mix(n) -> Dictionary:
	var parts := []
	# Shares of the whole demand, roofs included, so the parts add up to 100 %.
	var total: float = n.demand
	if n.rooftop_pv > 0.0:
		var roof: float = minf(sim.rooftop_now(n), sim.gross_demand(n))
		total = n.demand + roof
		parts.append(["Bürger-PV (eigenes Dach)", "%.1f GW · %d %%" % [roof, roundi(roof / maxf(total, 0.001) * 100)], roof, Config.C_SOLAR])
	for i in 3:
		parts.append([MIX_NAMES[i], "%.1f GW · %d %%" % [n.delivered_by[i], roundi(n.delivered_by[i] / maxf(total, 0.001) * 100)], n.delivered_by[i], MIX_COLORS[i]])
	var missing: float = maxf(0.0, n.demand - n.delivered)
	if missing > 0.05:
		parts.append(["fehlt", "%.1f GW · %d %%" % [missing, roundi(missing / maxf(total, 0.001) * 100)], missing, Config.C_DANGER])
	return { "parts": parts, "total": total }

## A node's name for the line card. Parks the player built all share a
## generic name, so they get the nearest named place: "Windpark bei Hamburg".
func _where(n) -> String:
	if n.name != Config.KIND_NAMES.get(n.kind, ""):
		return n.name
	var best := ""
	var best_d := INF
	for o in sim.nodes.values():
		if o.name == Config.KIND_NAMES.get(o.kind, "") or o.name == "":
			continue
		var d: float = o.pos.distance_squared_to(n.pos)
		if d < best_d:
			best_d = d
			best = o.name
	return n.name + (" bei " + best if best != "" else "")

func _line_info(l) -> Array:
	var title: String = Config.LINE_NAMES[l.size]
	var km: float = l.length_px * Config.KM_PER_PX
	var flow := absf(l.flow)
	var from = sim.nodes[l.a]
	var to = sim.nodes[l.b]
	if l.flow < 0.0:
		var t = from
		from = to
		to = t
	var body := ""
	var mix := {}
	if flow < 0.05:
		body = "Gerade fließt kein Strom.\nZwischen %s und %s" % [_where(from), _where(to)]
	else:
		body = "Von: %s\nNach: %s\nFließt gerade: %.1f von %.1f GW möglich" % [_where(from), _where(to), flow, l.capacity]
	body += "\nAuslastung: %d %%" % roundi(l.load_ratio() * 100)
	body += "\nLänge: %d km (−%d %% Verlust)" % [roundi(km), roundi((1.0 - l.capacity / l.base_capacity) * 100)]
	if l.load_ratio() >= 0.97:
		body += "\n\nEngpass! Eine zweite Trasse oder eine große Trasse hilft."
	if flow >= 0.05:
		body += "\n\nWas die Trasse transportiert:"
		var by: Array = FlowSolver.line_mix(l)
		var parts := []
		for i in 3:
			if by[i] > 0.05:
				parts.append([MIX_NAMES[i], "%.1f GW · %d %%" % [by[i], roundi(by[i] / flow * 100)], by[i], MIX_COLORS[i]])
		var free: float = maxf(0.0, l.capacity - flow)
		if free > 0.05:
			parts.append(["noch frei", "%.1f GW" % free, free, Color("e2d3b0")])
		mix = { "parts": parts, "total": l.capacity }
	return [title, body, mix]

func _tool_help() -> Array:
	return Hud.tool_help(tool)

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
	menu.autosave = false
	if scenario == "start":
		hud.show_start()
		return true
	if scenario == "menu":
		menu.open_start()
		return true
	if scenario == "credits":
		menu.show_credits()
		return true
	start_game(int(args.get("mode", "0")), 5)
	if scenario == "play" or scenario == "upgrade" or scenario == "build":
		_demo_build()
	var hours := float(args.get("hours", "0"))
	var guard := 0
	while sim.hour_total < Config.START_HOUR + hours and sim.state != "lost" and sim.state != "won" and guard < 5000:
		if sim.state == "upgrade":
			# --endday=N: skip the evening picks before day N ends.
			if scenario == "upgrade" and sim.day() - 1 >= int(args.get("endday", "1")):
				break
			sim.choose_upgrade(0)
		# --eco=0.8: every day ends with this green share (day-end dialog shots).
		if args.has("eco"):
			sim.day_green = sim.day_delivered * float(args.eco)
		sim.advance(0.25)
		_demo_autoconnect()
		guard += 1
	# --offer=cables,wind,solar: these upgrade cards in the evening dialog.
	if args.has("offer") and sim.state == "upgrade":
		var ids: PackedStringArray = args.offer.split(",")
		sim.upgrade_choices = Config.UPGRADES.filter(func(u): return u.id in ids)
	if scenario == "bundle":
		_demo_bundle()
	if scenario == "build":
		var kind: int = PLACE_KINDS[args.get("tool", "wind")]
		_on_tool_selected(args.get("tool", "wind"))
		var p := Geo.project(float(args.get("lon", "8.6")), float(args.get("lat", "53.6")))
		# --parks=N: N parks already standing left of the cursor (cluster shot).
		sim.inventory[Sim.BUILD_KEYS[kind]] = sim.inventory.get(Sim.BUILD_KEYS[kind], 0) + int(args.get("parks", "0")) + 1
		for i in int(args.get("parks", "0")):
			sim.place(kind, p + Vector2(-36 - 34 * i, 10 * (i % 2)))
		# --place: build it there too (e.g. a hub put into a line).
		if args.has("place"):
			sim.inventory[Sim.BUILD_KEYS[kind]] += 1
			sim.place(kind, p)
		world.place_kind = kind
		world.place_pos = p
		world.place_preview = {} if args.has("place") else sim.place_preview(kind, p)
	if args.has("drag"):
		var from := _find("Rhein-Ruhr")
		var to := _find(args.drag)
		if from != -1 and to != -1:
			_on_tool_selected("line_big")
			drag_from = from
			world.drag_from = from
			world.drag_pos = sim.nodes[to].pos
			world.drag_preview = sim.line_preview(from, to, Config.LineSize.BIG)
	if args.has("numbers"):
		world.show_all_numbers = true
	if args.has("barhelp"):
		hud.balance_bar.help_open = true
	# --roofpv=Berlin: one Bürger-PV package on that area (for the info card).
	if args.has("roofpv") and _find(args.roofpv) != -1:
		sim.inventory.buerger_pv = sim.inventory.get("buerger_pv", 0) + 1
		sim.apply_buerger_pv(_find(args.roofpv))
	# --pick=Hamburg: info card of a place. --pickline=A,B: of the line A-B.
	if args.has("pick") and _find(args.pick) != -1:
		selection.click(_find(args.pick), -1)
	if args.has("pickline"):
		var ends: PackedStringArray = args.pickline.split(",")
		var ia := _find(ends[0])
		var ib := _find(ends[1]) if ends.size() > 1 else -1
		for l in sim.lines.values():
			if (l.a == ia and (ib == -1 or l.b == ib)) or (l.b == ia and (ib == -1 or l.a == ib)):
				selection.click(-1, l.id)
				break
	if args.has("menu"):
		menu.open_game_menu()
	# --stats=0|1|2: statistics window open on that tab, first row lit up.
	if args.has("stats"):
		stats.set_open(true)
		stats._show_tab(int(args.stats))
		stats._rebuild()
		var rows: Array = [StatsPanel.busiest_lines(sim), StatsPanel.curtailed_parks(sim), []][int(args.stats)]
		if not rows.is_empty():
			world.focus_line = rows[0].get("line", -1)
			world.focus_node = rows[0].get("node", -1)
	if args.has("feedback"):
		menu.show_feedback_from_game()
	if args.has("erfolge"):
		menu.open_game_menu()
		menu.show_achievements()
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

## Screenshot helper only: the play-test case of two lines that merge toward
## Hannover from opposite sides (park in the north-west, Rhein-Ruhr in the
## south-west), and Hannover on to Berlin.
func _demo_bundle() -> void:
	sim.inventory.line_big += 2
	sim.inventory.line_small += 2
	sim.inventory.wind += 1
	var w: Dictionary = sim.place(K.WIND, Geo.project(7.6, 53.25))
	if w.ok:
		sim.build_line(w.node_id, _find("Hannover"), Config.LineSize.BIG)
	sim.build_line(_find("Rhein-Ruhr"), _find("Hannover"), Config.LineSize.SMALL)
	sim.build_line(_find("Hannover"), _find("Berlin"), Config.LineSize.BIG)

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
			# A small line that cannot carry the evening peak would end the demo in a blackout.
			var size := Config.LineSize.SMALL
			if sim.line_preview(n.id, best, size).capacity < n.base_demand * sim.growth() * 1.4:
				size = Config.LineSize.BIG
			sim.inventory[Sim.line_key(size)] += 1
			sim.build_line(n.id, best, size)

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
