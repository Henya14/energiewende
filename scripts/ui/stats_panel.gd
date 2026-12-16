## Statistics window at the top right, opened with its button or the S key.
## Tabs: busiest lines, curtailed parks, the week so far. Hovering a row lights
## the line or park up on the map, a click selects it (info card).
## Play-testing asked for it: with a big grid nobody found the bottleneck.
extends Node

const Config := preload("res://scripts/config.gd")
const K := Config.Kind

const TABS := ["Trassen", "Abgeregelt", "Woche"]
## Play-test: the window was too big. The top five are enough to find the
## bottleneck; the window stays small next to the map.
const ROWS := 5
## Rebuilt this often (real seconds), not every frame.
const REFRESH_SECONDS := 0.5
## Below the Feedback / Credits / Menü row (the button sits under it, the
## top row has no room for a fourth button next to the map).
const BUTTON := Rect2(1172, 46, 94, 28)
const PANEL := Rect2(1026, 80, 240, 0)

var main
var hud
var world

var open := false
var tab := 0
var _button: Button
var _panel: PanelContainer
var _list: VBoxContainer
var _scroll: ScrollContainer
var _shown_keys := []
var _tab_buttons: Array = []
var _since := 99.0
## What the mouse is over in the list: [node id, line id].
var _hover := [-1, -1]

func _ready() -> void:
	_button = Button.new()
	_button.theme = hud.theme_res
	_button.text = "Statistik"
	_button.focus_mode = Control.FOCUS_NONE
	_button.toggle_mode = true
	_button.position = BUTTON.position
	_button.size = BUTTON.size
	_button.add_theme_font_size_override("font_size", 12)
	_button.tooltip_text = "Statistik (Taste S): volle Trassen, abgeregelte Parks, die Woche bisher"
	_button.toggled.connect(func(on): set_open(on))
	hud.add_child(_button)
	_button.visible = false # until a game runs (use_sim calls set_open)

	_panel = PanelContainer.new()
	_panel.theme = hud.theme_res
	_panel.position = PANEL.position
	_panel.size = Vector2(PANEL.size.x, 0)
	_panel.add_theme_stylebox_override("panel", hud._card_box(12, 12))
	_panel.visible = false
	hud.add_child(_panel)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 8)
	_panel.add_child(v)
	var tabs := HBoxContainer.new()
	tabs.add_theme_constant_override("separation", 4)
	var group := ButtonGroup.new()
	for i in TABS.size():
		var b := Button.new()
		b.text = TABS[i]
		b.toggle_mode = true
		b.button_group = group
		b.focus_mode = Control.FOCUS_NONE
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.add_theme_font_size_override("font_size", 12)
		b.pressed.connect(func(): _show_tab(i))
		tabs.add_child(b)
		_tab_buttons.append(b)
	_tab_buttons[0].button_pressed = true
	v.add_child(tabs)
	# The list scrolls instead of growing over the info card below.
	_scroll = ScrollContainer.new()
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	v.add_child(_scroll)
	_list = VBoxContainer.new()
	_list.add_theme_constant_override("separation", 2)
	_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_scroll.add_child(_list)

func set_open(on: bool) -> void:
	_button.visible = main.sim != null
	open = on and main.sim != null
	_button.set_pressed_no_signal(open)
	_panel.visible = open
	_set_hover(-1, -1)
	_since = 99.0

func toggle() -> void:
	set_open(not open)

func _show_tab(i: int) -> void:
	tab = i
	_tab_buttons[i].button_pressed = true # the group releases the others
	_set_hover(-1, -1)
	_since = 99.0

## Called every frame by main while a game exists.
func tick(delta: float) -> void:
	if not open or main.sim == null:
		return
	# Shrink to content every frame: a container only grows by itself, and
	# wrapped labels are measured tall before they know their width.
	var bottom: float = hud.info_card.position.y - 10.0 if hud.info_card.visible else 712.0
	var room := bottom - PANEL.position.y - 24.0 - 44.0 # panel margins, tab row
	var want := _list.get_combined_minimum_size().y
	var h := roundf(clampf(want, 30.0, maxf(30.0, room)))
	# Only touch the size when it really changes: resizing every frame made
	# the wrapped rows re-measure and the window twitch.
	if absf(h - _scroll.custom_minimum_size.y) >= 1.0:
		_scroll.custom_minimum_size.y = h
	# The panel takes the new minimum one frame later; follow it then, and
	# only when it differs, so a steady list never re-lays itself out.
	if absf(_panel.size.y - _panel.get_combined_minimum_size().y) >= 1.0:
		_panel.size = Vector2(PANEL.size.x, 0)
	_since += delta
	if _since < REFRESH_SECONDS:
		return
	_since = 0.0
	_rebuild()

## Play-test: the window twitched every half second, because every row was
## thrown away and rebuilt (new wrapped labels measure tall for one frame).
## Now the rows stay and only their numbers change; the list is rebuilt only
## when other rows appear (a new line in the top list, another tab).
func _rebuild() -> void:
	var sim = main.sim
	var rows: Array = [busiest_lines(sim), curtailed_parks(sim), week_rows(sim)][tab]
	if tab != 2: # the week tab is a fixed short list, the others a top five
		rows = rows.slice(0, ROWS)
	var keys := [tab]
	for r in rows:
		keys.append([r.title, r.get("node", -1), r.get("line", -1), r.get("sub", "") != ""])
	if keys == _shown_keys and _list.get_child_count() == rows.size():
		for i in rows.size():
			var row: Control = _list.get_child(i)
			row.get_meta("value").text = rows[i].value
			row.get_meta("value").add_theme_color_override("font_color", Config.C_DANGER if rows[i].get("alert", false) else Config.C_INK)
			if row.has_meta("sub"):
				row.get_meta("sub").text = rows[i].sub
		return
	_shown_keys = keys
	for c in _list.get_children():
		_list.remove_child(c) # now, not at frame end: no doubled list for a frame
		c.queue_free()
	if rows.is_empty():
		var l: Label = hud._label(["Noch keine Trasse in Betrieb.", "Gerade wird kein Ökostrom abgeregelt.", ""][tab], 12, Config.C_INK_SOFT)
		hud._wrap_words(l)
		_list.add_child(l)
	for r in rows:
		_list.add_child(_row(r))
	_panel.size = Vector2(PANEL.size.x, 0) # shrink to content

## One list row. Rows of lines and parks react to the mouse.
func _row(r: Dictionary) -> Control:
	var box := PanelContainer.new()
	var plain := StyleBoxEmpty.new()
	plain.content_margin_left = 6
	plain.content_margin_right = 6
	plain.content_margin_top = 3
	plain.content_margin_bottom = 3
	box.add_theme_stylebox_override("panel", plain)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 0)
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var top := HBoxContainer.new()
	top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var title: Label = hud._label(r.title, 12, Config.C_INK)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud._wrap_words(title, 10)
	var value: Label = hud._label(r.value, 12, Config.C_DANGER if r.get("alert", false) else Config.C_INK)
	value.add_theme_font_override("font", hud.Fonts.body(800))
	value.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top.add_child(title)
	top.add_child(value)
	box.set_meta("value", value)
	v.add_child(top)
	if r.get("sub", "") != "":
		var sub: Label = hud._label(r.sub, 11, Config.C_INK_SOFT)
		sub.mouse_filter = Control.MOUSE_FILTER_IGNORE
		hud._wrap_words(sub, 10)
		v.add_child(sub)
		box.set_meta("sub", sub)
	box.add_child(v)
	var node: int = r.get("node", -1)
	var line: int = r.get("line", -1)
	if r.get("action", "") == "achievements":
		box.mouse_filter = Control.MOUSE_FILTER_STOP
		box.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		box.tooltip_text = "Klick: alle Erfolge mit Belohnung"
		box.gui_input.connect(func(e):
			if e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
				main.menu.show_achievements())
		return box
	if node == -1 and line == -1:
		box.mouse_filter = Control.MOUSE_FILTER_IGNORE
		return box
	var lit: StyleBoxFlat = hud._box(Color(Config.C_AMBER, 0.16), Color.TRANSPARENT, 6, 0, 0)
	lit.content_margin_left = 6
	lit.content_margin_right = 6
	lit.content_margin_top = 3
	lit.content_margin_bottom = 3
	box.mouse_filter = Control.MOUSE_FILTER_STOP
	box.tooltip_text = "Zeigt es auf der Karte. Klick: Details im Info-Fenster."
	box.mouse_entered.connect(func():
		box.add_theme_stylebox_override("panel", lit)
		_set_hover(node, line))
	box.mouse_exited.connect(func():
		box.add_theme_stylebox_override("panel", plain)
		if _hover == [node, line]:
			_set_hover(-1, -1))
	box.gui_input.connect(func(e):
		if e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
			main.select_from_stats(node, line))
	return box

func _set_hover(node: int, line: int) -> void:
	_hover = [node, line]
	world.focus_node = node
	world.focus_line = line

# --- Content (static, for the tests) ---------------------------------------------------

## "Rhein-Ruhr" for named places, "Windpark bei Hamburg" for parks and the like.
static func place_name(sim, n) -> String:
	if n.name != "" and n.name != Config.KIND_NAMES.get(n.kind, ""):
		return n.name
	# A park in a named zone: "Windpark Nordsee offshore", "Solarpark Oberrhein".
	var zone: String = sim.zone_slots(n.kind, n.pos).name
	if zone != "":
		return "%s %s" % [Config.KIND_NAMES[n.kind], zone]
	var best = null
	for m in sim.nodes.values():
		if m.is_consumer() and (best == null or m.pos.distance_to(n.pos) < best.pos.distance_to(n.pos)):
			best = m
	return Config.KIND_NAMES[n.kind] if best == null else "%s bei %s" % [Config.KIND_NAMES[n.kind], best.name]

static func line_name(sim, line) -> String:
	return "%s – %s" % [place_name(sim, sim.nodes[line.a]), place_name(sim, sim.nodes[line.b])]

## Lines by load, fullest first (only those that carry something).
static func busiest_lines(sim) -> Array:
	var lines: Array = sim.lines.values().filter(func(l): return l.capacity > 0.0 and absf(l.flow) > 0.05)
	lines.sort_custom(func(a, b): return a.load_ratio() > b.load_ratio())
	var out := []
	for l in lines:
		var full: bool = l.load_ratio() >= 0.97
		out.append({ "line": l.id, "title": line_name(sim, l), "value": "%d %%" % roundi(l.load_ratio() * 100.0),
			"sub": "%.1f von %.1f GW%s" % [absf(l.flow), l.capacity, " · voll" if full else ""], "alert": full })
	return out

## Wind and solar parks that lose power right now, most first.
static func curtailed_parks(sim) -> Array:
	var parks: Array = sim.nodes.values().filter(func(n): return (n.kind == K.WIND or n.kind == K.SOLAR) and n.curtailed > 0.05)
	parks.sort_custom(func(a, b): return a.curtailed > b.curtailed)
	var out := []
	for n in parks:
		out.append({ "node": n.id, "title": place_name(sim, n), "value": "-%.1f GW" % n.curtailed,
			"sub": "liefert %.1f von %.1f GW" % [n.produced, n.available], "alert": true })
	return out

## The week so far, in words.
static func week_rows(sim) -> Array:
	var served := 0
	var consumers := 0
	var counts := {}
	for n in sim.nodes.values():
		counts[n.kind] = counts.get(n.kind, 0) + 1
		if n.is_consumer():
			consumers += 1
			if n.served_ratio() >= Config.SERVED_RATIO:
				served += 1
	var delivered: float = maxf(sim.total_delivered, 0.001)
	# Play-test: the achievements were not found. Each one gets a short line
	# here, and a click opens the full list (also in Menü, Erfolge).
	var goals := []
	for a in Config.ACHIEVEMENTS:
		goals.append("%s: %s" % [a.title, "geschafft" if sim.achievement(a.id) else a.text])
	return [
		{ "title": "Ökostrom bisher", "value": "%d %%" % roundi(sim.green_share() * 100.0) },
		{ "title": "Kohlestrom bisher", "value": "%d %%" % roundi(100.0 * sim.total_coal / delivered) },
		{ "title": "CO₂-Budget verbraucht", "value": "%d %%" % roundi(sim.co2_share() * 100.0), "alert": sim.co2_share() > 0.75 },
		{ "title": "Abgeregelt", "value": "%d GWh" % roundi(sim.total_curtailed) },
		{ "title": "Nicht geliefert", "value": "%d GWh" % roundi(sim.total_unserved), "alert": sim.now_unserved > 0.05 },
		{ "title": "Gebiete versorgt", "value": "%d von %d" % [served, consumers], "alert": served < consumers },
		{ "title": "Gebaut", "value": "", "sub": "Wind %d · Sonne %d · Speicher %d · Trassen %d" % [counts.get(K.WIND, 0), counts.get(K.SOLAR, 0), counts.get(K.BATTERY, 0), sim.lines.size()] },
		{ "title": "Erfolge", "value": "%d von %d" % [sim.achieved.size(), Config.ACHIEVEMENTS.size()], "sub": "\n".join(goals), "action": "achievements" },
	]
