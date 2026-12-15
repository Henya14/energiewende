## All 2D UI: side panels, toasts and overlays. Talks to main.gd via signals.
extends CanvasLayer

const Config := preload("res://scripts/config.gd")
const BalanceBar := preload("res://scripts/ui/balance_bar.gd")
const Fonts := preload("res://scripts/ui/fonts.gd")
const K := Config.Kind

signal tool_selected(tool: String)
signal speed_selected(speed: int)
signal mode_chosen(mode: int)
signal upgrade_chosen(index: int)
signal confirm_answered(yes: bool)

## Tools: [id, label, inventory key, shortcut]
const TOOLS := [
	["line_small", "Kleine Trasse", "line_small", "1"],
	["line_big", "HGÜ-Trasse (groß)", "line_big", "2"],
	["wind", "Windpark", "wind", "3"],
	["solar", "Solarpark", "solar", "4"],
	["battery", "Speicher", "battery", "5"],
	["hub", "Umspannwerk", "hub", "6"],
	["buerger_pv", "Bürger-PV", "buerger_pv", "7"],
	["demolish", "Abreißen", "", "8"],
]

var sim
var theme_res: Theme
var tool_buttons := {}
var tool_counts := {}
var speed_buttons: Array = []

var mode_label: Label
var day_label: Label
var clock_label: Label
var co2_bar: ProgressBar
var co2_label: Label
var green_bar: ProgressBar
var green_label: Label
var money_box: VBoxContainer
var money_label: Label
var money_rate_label: Label
var balance_bar
var weather_label: Label
var info_title: Label
var info_body: Label
var toast_box: VBoxContainer
var overlay: Control

func _ready() -> void:
	theme_res = _make_theme()
	_build_left()
	_build_right()
	toast_box = VBoxContainer.new()
	balance_bar = BalanceBar.new()
	balance_bar.position = Vector2(356, 8)
	balance_bar.size = Vector2(568, 68)
	add_child(balance_bar)
	toast_box.position = Vector2(400, 604)
	toast_box.size = Vector2(480, 0)
	toast_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	toast_box.add_theme_constant_override("separation", 6)
	add_child(toast_box)

# --- Theme ---------------------------------------------------------------------

func _box(bg: Color, border: Color, radius := 8, border_w := 0, pad := 8) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.border_color = border
	s.set_border_width_all(border_w)
	s.set_corner_radius_all(radius)
	s.content_margin_left = pad
	s.content_margin_right = pad
	s.content_margin_top = pad * 0.6
	s.content_margin_bottom = pad * 0.6
	s.anti_aliasing = true
	return s

func _make_theme() -> Theme:
	var t := Theme.new()
	t.default_font_size = 14
	t.default_font = Fonts.body(600)
	t.set_color("font_color", "Label", Config.C_INK)
	t.set_stylebox("panel", "PanelContainer", _box(Color("fbf9f4f2"), Color("d9d2c3"), 12, 1, 14))
	t.set_stylebox("normal", "Button", _box(Color.WHITE, Color("d9d2c3"), 8, 1))
	t.set_stylebox("hover", "Button", _box(Color("f1ede4"), Color("b9b09d"), 8, 1))
	t.set_stylebox("pressed", "Button", _box(Config.C_INK, Config.C_INK, 8, 1))
	t.set_stylebox("hover_pressed", "Button", _box(Color("3d434c"), Config.C_INK, 8, 1))
	t.set_stylebox("focus", "Button", StyleBoxEmpty.new())
	t.set_stylebox("disabled", "Button", _box(Color("f3f0ea"), Color("e3ddd1"), 8, 1))
	for c in ["font_color", "font_hover_color", "font_focus_color"]:
		t.set_color(c, "Button", Config.C_INK)
	t.set_color("font_pressed_color", "Button", Color.WHITE)
	t.set_color("font_hover_pressed_color", "Button", Color.WHITE)
	t.set_color("font_disabled_color", "Button", Color("b0aaa0"))
	t.set_stylebox("background", "ProgressBar", _box(Color("ece7dc"), Color.TRANSPARENT, 4, 0, 0))
	t.set_stylebox("fill", "ProgressBar", _box(Config.C_COAL, Color.TRANSPARENT, 4, 0, 0))
	t.set_constant("separation", "VBoxContainer", 6)
	return t

func _heading(text: String, size: int) -> Label:
	var l := _label(text, size)
	l.add_theme_font_override("font", Fonts.heading())
	return l

func _label(text: String, size := 14, color := Config.C_INK) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	return l

func _bar(fill: Color) -> ProgressBar:
	var b := ProgressBar.new()
	b.show_percentage = false
	b.custom_minimum_size = Vector2(0, 10)
	b.max_value = 1.0
	b.step = 0.001
	b.add_theme_stylebox_override("fill", _box(fill, Color.TRANSPARENT, 4, 0, 0))
	return b

func _panel(pos: Vector2, size: Vector2) -> VBoxContainer:
	var p := PanelContainer.new()
	p.theme = theme_res
	p.position = pos
	p.size = size
	add_child(p)
	var v := VBoxContainer.new()
	p.add_child(v)
	return v

# --- Left panel ------------------------------------------------------------------

func _build_left() -> void:
	var v := _panel(Vector2(12, 12), Vector2(236, 696))
	v.add_child(_heading("Energiewende", 24))
	mode_label = _label("", 12, Config.C_INK_SOFT)
	v.add_child(mode_label)

	var time_row := HBoxContainer.new()
	day_label = _heading("Tag 1 / 7", 20)
	clock_label = _label("07:00", 18, Config.C_INK_SOFT)
	clock_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	clock_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	time_row.add_child(day_label)
	time_row.add_child(clock_label)
	v.add_child(time_row)

	var speed_row := HBoxContainer.new()
	var group := ButtonGroup.new()
	for i in 4:
		var b := Button.new()
		b.text = ["Pause", "0,5×", "1×", "2×"][i]
		b.toggle_mode = true
		b.button_group = group
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.focus_mode = Control.FOCUS_NONE
		b.pressed.connect(func(): speed_selected.emit(i))
		speed_row.add_child(b)
		speed_buttons.append(b)
	speed_buttons[0].button_pressed = true
	v.add_child(speed_row)

	v.add_child(_spacer(4))
	co2_label = _label("CO₂-Budget", 13)
	v.add_child(co2_label)
	co2_bar = _bar(Config.C_COAL)
	v.add_child(co2_bar)
	green_label = _label("Ökostrom-Anteil", 13)
	v.add_child(green_label)
	green_bar = _bar(Config.C_GREEN)
	v.add_child(green_bar)

	money_box = VBoxContainer.new()
	money_label = _label("", 18)
	money_rate_label = _label("", 12, Config.C_INK_SOFT)
	money_box.add_child(money_label)
	money_box.add_child(money_rate_label)
	v.add_child(money_box)

	v.add_child(_spacer(4))
	v.add_child(_label("Bauen", 13, Config.C_INK_SOFT))
	var tgroup := ButtonGroup.new()
	for t in TOOLS:
		var b := Button.new()
		b.toggle_mode = true
		b.button_group = tgroup
		b.focus_mode = Control.FOCUS_NONE
		b.custom_minimum_size = Vector2(0, 32)
		var row := HBoxContainer.new()
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		row.offset_left = 10
		row.offset_right = -10
		var name_l := _label("%s  %s" % [t[3], t[1]], 13)
		name_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
		name_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		name_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var count_l := _label("", 13, Config.C_INK_SOFT)
		count_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
		count_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		row.add_child(name_l)
		row.add_child(count_l)
		b.add_child(row)
		b.toggled.connect(func(on: bool):
			name_l.add_theme_color_override("font_color", Color.WHITE if on else Config.C_INK)
			count_l.add_theme_color_override("font_color", Color("d5d9de") if on else Config.C_INK_SOFT)
			if on:
				tool_selected.emit(t[0]))
		v.add_child(b)
		tool_buttons[t[0]] = b
		tool_counts[t[0]] = count_l

	var hint := _label("Ziehen: Trasse zwischen zwei Punkten\nRechtsklick: abreißen\nLeertaste: Pause · Tab: alle Zahlen", 11, Config.C_INK_SOFT)
	v.add_child(hint)

func _spacer(h: float) -> Control:
	var c := Control.new()
	c.custom_minimum_size = Vector2(0, h)
	return c

func select_tool(tool: String) -> void:
	if tool_buttons.has(tool):
		tool_buttons[tool].button_pressed = true

func select_speed(i: int) -> void:
	speed_buttons[i].button_pressed = true

# --- Right panel ------------------------------------------------------------------

func _build_right() -> void:
	var v := _panel(Vector2(1032, 12), Vector2(236, 696))
	v.add_child(_label("Wetter", 16))
	weather_label = _label("", 12, Config.C_INK_SOFT)
	v.add_child(weather_label)
	v.add_child(_spacer(8))
	info_title = _label("", 16)
	v.add_child(info_title)
	info_body = _label("", 12)
	info_body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	info_body.custom_minimum_size = Vector2(206, 0)
	v.add_child(info_body)

func set_info(title: String, body: String) -> void:
	info_title.text = title
	info_body.text = body

# --- Per frame ------------------------------------------------------------------

func refresh(delta: float) -> void:
	if sim == null:
		return
	var money_mode: bool = sim.mode == Config.Mode.MONEY
	mode_label.text = "Modus B: Budget in Mio €" if money_mode else "Modus A: Trassen-Kontingent"
	day_label.text = "Tag %d / %d" % [mini(sim.day(), Config.DAYS_TO_WIN), Config.DAYS_TO_WIN]
	var h: float = sim.hour_of_day()
	clock_label.text = "%02d:%02d %s" % [int(h), int(fmod(h, 1.0) * 60.0) / 15 * 15, "Tag" if sim.sun() > 0.0 else "Nacht"]
	co2_bar.value = clampf(sim.co2_share(), 0.0, 1.0)
	co2_label.text = "CO₂-Budget: %d %% verbraucht" % roundi(sim.co2_share() * 100.0)
	green_bar.value = sim.green_share()
	green_label.text = "Ökostrom-Anteil (bisher): %d %%" % roundi(sim.green_share() * 100.0)

	money_box.visible = money_mode
	if money_mode:
		var delivered: float = sim.now_demand - sim.now_unserved
		var rate: float = delivered * Config.REVENUE_PER_GWH - sim.now_coal * Config.COAL_FUEL_PER_GWH
		money_label.text = "%.0f Mio €" % sim.money
		money_rate_label.text = "Bilanz: %+.2f Mio € pro Stunde" % rate

	for t in TOOLS:
		var key: String = t[2]
		var lbl: Label = tool_counts[t[0]]
		if key == "":
			lbl.text = ""
			continue
		var count: int = sim.inventory.get(key, 0)
		if money_mode and count == 0 and Config.PRICE.has(key):
			lbl.text = "%.0f Mio" % Config.PRICE[key] + (" +km" if key.begins_with("line") else "")
		else:
			lbl.text = "×%d" % count

	balance_bar.set_values(sim)
	weather_label.text = "Wind %d %%  ·  Sonne %d %%" % [roundi(sim.wind() * 100), roundi(sim.sun() * 100)]

# --- Toasts --------------------------------------------------------------------

func toast(text: String, danger := false) -> void:
	var p := PanelContainer.new()
	p.theme = theme_res
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	p.add_theme_stylebox_override("panel", _box(Color(1, 1, 1, 0.96), Config.C_DANGER if danger else Color("d9d2c3"), 10, 1, 10))
	var l := _label(text, 13, Config.C_DANGER if danger else Config.C_INK)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	p.add_child(l)
	toast_box.add_child(p)
	while toast_box.get_child_count() > 3:
		toast_box.get_child(0).free()
	var tw := p.create_tween()
	tw.tween_interval(3.2)
	tw.tween_property(p, "modulate:a", 0.0, 0.6)
	tw.tween_callback(p.queue_free)

# --- Overlays -------------------------------------------------------------------

func close_overlay() -> void:
	if overlay:
		overlay.queue_free()
		overlay = null

func _open_overlay(title: String, body: String, width := 560) -> VBoxContainer:
	close_overlay()
	overlay = Control.new()
	overlay.theme = theme_res
	overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(overlay)
	var dim := ColorRect.new()
	dim.color = Color(0.1, 0.11, 0.14, 0.45)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	overlay.add_child(dim)
	var center := CenterContainer.new()
	center.size = Vector2(1280, 720)
	overlay.add_child(center)
	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(width, 0)
	panel.add_theme_stylebox_override("panel", _box(Color("fbf9f4"), Color("d9d2c3"), 16, 1, 26))
	center.add_child(panel)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	panel.add_child(v)
	v.add_child(_heading(title, 26))
	if body != "":
		var b := _label(body, 14, Config.C_INK_SOFT)
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.custom_minimum_size = Vector2(width - 60, 0)
		v.add_child(b)
	return v

func _card(title: String, text: String, height := 120, width := 0) -> Button:
	var b := Button.new()
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(width, height)
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.add_theme_stylebox_override("normal", _box(Color.WHITE, Color("d9d2c3"), 12, 1, 14))
	b.add_theme_stylebox_override("hover", _box(Color("f4f1ea"), Config.C_INK, 12, 2, 14))
	b.add_theme_stylebox_override("pressed", _box(Color("ece7dc"), Config.C_INK, 12, 2, 14))
	var v := VBoxContainer.new()
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	v.offset_left = 14
	v.offset_right = -14
	v.offset_top = 12
	v.offset_bottom = -12
	var t := _heading(title, 17)
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	t.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var d := _label(text, 12, Config.C_INK_SOFT)
	d.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	d.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.add_child(t)
	v.add_child(d)
	b.add_child(v)
	return b

func show_start() -> void:
	var v := _open_overlay("Energiewende: Prototyp",
		"Versorge Deutschland eine Woche lang mit Strom. Neue Städte und Industrie tauchen auf, " +
		"Trassen haben begrenzte Kapazität. Kohle ist zuverlässig, verbraucht aber das CO₂-Budget. " +
		"Wind weht vor allem im Norden, die Sonne scheint vor allem im Süden – und nachts gar nicht.\n\n" +
		"Wähle, wie das Bauen bezahlt wird:", 640)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 14)
	var a := _card("A: Trassen-Kontingent", "Wie bei Metro-Spielen: Du hast einen Vorrat an Trassen und Kraftwerken. Nach jedem Tag wählst du Nachschub.", 140)
	var b := _card("B: Budget in Mio €", "Städte zahlen für Strom, Kohle kostet Brennstoff. Du kaufst Trassen (nach Länge) und Kraftwerke selbst.", 140)
	a.pressed.connect(func(): mode_chosen.emit(Config.Mode.TOKENS))
	b.pressed.connect(func(): mode_chosen.emit(Config.Mode.MONEY))
	row.add_child(a)
	row.add_child(b)
	v.add_child(row)
	v.add_child(_label("Ziehen von Punkt zu Punkt baut eine Trasse. Rechtsklick reißt ab. Rechtsklick auf ein Kohlekraftwerk schaltet es ab.", 12, Config.C_INK_SOFT))

func show_upgrades(choices: Array, finished_day: int) -> void:
	var v := _open_overlay("Tag %d geschafft" % finished_day, "Wähle eine Verbesserung für morgen:", 680)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	for i in choices.size():
		var u: Dictionary = choices[i]
		var c := _card(u.title, u.text, 130)
		c.pressed.connect(func(): upgrade_chosen.emit(i))
		row.add_child(c)
	v.add_child(row)

func show_confirm(title: String, body: String) -> void:
	var v := _open_overlay(title, body, 460)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	var yes := Button.new()
	yes.text = "Ja, abschalten"
	yes.custom_minimum_size = Vector2(0, 38)
	yes.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var no := Button.new()
	no.text = "Abbrechen"
	no.custom_minimum_size = Vector2(0, 38)
	no.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	yes.pressed.connect(func(): confirm_answered.emit(true))
	no.pressed.connect(func(): confirm_answered.emit(false))
	row.add_child(no)
	row.add_child(yes)
	v.add_child(row)

func show_end(won: bool, reason: String, stats: String) -> void:
	var v := _open_overlay("Woche geschafft!" if won else "Spiel vorbei", reason + "\n\n" + stats, 520)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	var a := _card("Nochmal: A", "Trassen-Kontingent", 64)
	var b := _card("Nochmal: B", "Budget in Mio €", 64)
	a.pressed.connect(func(): mode_chosen.emit(Config.Mode.TOKENS))
	b.pressed.connect(func(): mode_chosen.emit(Config.Mode.MONEY))
	row.add_child(a)
	row.add_child(b)
	v.add_child(row)
