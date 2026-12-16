## All 2D UI: side panels, toasts and overlays. Talks to main.gd via signals.
extends CanvasLayer

const Config := preload("res://scripts/config.gd")
const BalanceBar := preload("res://scripts/ui/balance_bar.gd")
const MixBar := preload("res://scripts/ui/mix_bar.gd")
const Fonts := preload("res://scripts/ui/fonts.gd")
const Background := preload("res://scripts/background.gd")
const K := Config.Kind

signal tool_selected(tool: String)
signal speed_selected(speed: int)
signal mode_chosen(mode: int)
signal upgrade_chosen(index: int, supply_index: int)
signal confirm_answered(yes: bool)
signal undo_pressed

## Tools: [id, label, inventory key, shortcut]
const TOOLS := [
	["select", "Auswählen", "", "0"],
	["line_small", "Kleine Trasse", "line_small", "1"],
	["line_big", "HGÜ-Trasse", "line_big", "2"],
	["wind", "Windpark", "wind", "3"],
	["solar", "Solarpark", "solar", "4"],
	["battery", "Speicher", "battery", "5"],
	["hub", "Umspannwerk", "hub", "6"],
	["buerger_pv", "Bürger-PV", "buerger_pv", "7"],
	["coal", "Kohlekraftwerk", "coal", "8"],
	["demolish", "Abreißen", "", "9"],
]

var sim
var theme_res: Theme
var tool_buttons := {}
var tool_names := {}
var tool_chips := {}
var tool_keys := {}
var speed_buttons: Array = []
var undo_button: Button
## True while main.gd sets a tool button from code: the button must not report
## that back, or main would read it as "same tool again" and deselect it.
var _syncing := false

var mode_label: Label
var dial
var day_label: Label
var clock_label: Label
var weather_label: Label
var forecast_label: Label
var wind_strip: Control
var co2_bar: ProgressBar
var co2_value: Label
var green_bar: ProgressBar
var green_value: Label
var money_box: VBoxContainer
var money_label: Label
var money_rate_label: Label
var balance_bar
var info_card: PanelContainer
var info_title: Label
var info_body: Label
## Stacked bar + legend under the text (power mix of a place or a line).
var info_mix
var toast_box: VBoxContainer
var overlay: Control

func _ready() -> void:
	theme_res = _make_theme()
	_build_left()
	_build_info()
	balance_bar = BalanceBar.new()
	balance_bar.position = Config.BALANCE.position
	balance_bar.size = Config.BALANCE.size
	add_child(balance_bar)
	toast_box = VBoxContainer.new()
	toast_box.position = Vector2(Config.BOARD.get_center().x - 240, 604)
	toast_box.size = Vector2(480, 0)
	toast_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	toast_box.add_theme_constant_override("separation", 6)
	add_child(toast_box)

# --- Small drawn widgets -----------------------------------------------------------

## Day/night dial next to the day counter.
## Play-test 2: the wind number alone was easy to miss. A coloured word
## (stark, mittel, schwach) and twelve small bars for the next 12 hours.
class WindStrip extends Control:
	var now := 0.5
	var hours: Array = []
	## ["stark", colour] for a wind share 0..1.
	static func level(w: float) -> Array:
		if w >= 0.65:
			return ["stark", Config.C_WIND]
		if w >= 0.35:
			return ["mittel", Config.C_AMBER]
		return ["schwach", Config.C_DANGER]
	func _draw() -> void:
		var lv: Array = level(now)
		var font: Font = Fonts.body(800)
		var text := "Wind %s · %d %%" % [lv[0], roundi(now * 100)]
		draw_string(font, Vector2(0, 15), text, HORIZONTAL_ALIGNMENT_LEFT, -1, 13, lv[1])
		var x0 := size.x - hours.size() * 7.0
		for i in hours.size():
			var w: float = hours[i]
			var h := maxf(2.0, w * 18.0)
			var r := Rect2(x0 + i * 7.0, 19.0 - h, 5.0, h)
			draw_rect(r, Color(level(w)[1], 1.0 if i == 0 else 0.6))
		if not hours.is_empty():
			draw_line(Vector2(x0 - 1, 20.5), Vector2(size.x, 20.5), Color(Config.C_INK_SOFT, 0.5), 1.0)

## Play-test 2: the icon jumped from sun to moon. Now it follows the light:
## the sky turns orange at dawn and dusk, the sun sinks below the edge and
## the moon rises in its place.
class Dial extends Control:
	var night := false
	var light := 1.0 # 1 day, 0 night (Background.game_daylight)
	var evening := false # dusk: the sun goes down, dawn: it comes up
	func _draw() -> void:
		var c := size / 2
		var r := minf(size.x, size.y) / 2 - 2
		var dusk := 1.0 - absf(light * 2.0 - 1.0)
		var sky := Color("26305a").lerp(Color("6fa8d6"), light).lerp(Color("e8915a"), dusk * 0.7)
		var deep := Color("10162a").lerp(Color("3f79a8"), light)
		draw_circle(c + Vector2(0, 3), r, deep)
		draw_circle(c, r, sky)
		draw_circle(c + Vector2(-r * 0.25, -r * 0.3), r * 0.6, Color(1, 1, 1, 0.06))
		# Sun: high by day, low at dusk, gone at night. Clipped to the disc.
		if light > 0.02:
			var sun := c + Vector2(0, (1.0 - light) * r * 0.6)
			var alpha := clampf(light * 1.5, 0.0, 1.0)
			if light > 0.6:
				for i in 8:
					var a := i * TAU / 8
					draw_line(sun + Vector2(cos(a), sin(a)) * r * 0.5, sun + Vector2(cos(a), sin(a)) * r * 0.72, Color("ffe08a", (light - 0.6) * 2.5), 2.0, true)
			draw_circle(sun, r * 0.36, Color(Color("ffd76a").lerp(Color("ff9a4a"), dusk), alpha))
		if light < 0.6:
			var moon := c + Vector2(0, light * r * 0.6)
			var a2 := clampf((0.6 - light) * 2.0, 0.0, 1.0)
			draw_circle(moon, r * 0.45, Color("f6dc8c", a2))
			draw_circle(moon + Vector2(r * 0.25, -r * 0.2), r * 0.4, Color(sky, a2))

## Play-test 2: "the upgrade options need icons". A small drawn picture per
## card (the fonts have no symbols): turbine, panel, storage, cable, ...
## Phones held upright: the 16:9 game shrinks to a third. A drawn phone
## turning sideways and a short line ask to rotate it. Covers everything.
class RotateHint extends Control:
	func _init() -> void:
		position = Vector2.ZERO
		size = Vector2(1280, 720)
		mouse_filter = Control.MOUSE_FILTER_STOP
		visible = false

	func _process(_d: float) -> void:
		if visible:
			queue_redraw()

	func _draw() -> void:
		draw_rect(Rect2(Vector2.ZERO, size), Color(Config.C_INK, 0.94))
		var c := Vector2(640, 300)
		var t := fposmod(Time.get_ticks_msec() / 1000.0, 2.4)
		var turn := clampf((t - 0.6) / 0.8, 0.0, 1.0)
		var angle := -PI / 2 * (1.0 - cos(turn * PI)) / 2.0
		var xf := Transform2D(angle, c)
		var body := PackedVector2Array([Vector2(-70, -130), Vector2(70, -130), Vector2(70, 130), Vector2(-70, 130), Vector2(-70, -130)])
		draw_colored_polygon(xf * body.slice(0, 4), Config.C_PLATE)
		draw_polyline(xf * body, Config.C_AMBER, 8.0, true)
		draw_circle(xf * Vector2(0, 110), 9, Config.C_INK)
		var f: Font = Fonts.heading(700, 56)
		var text := "Bitte das Handy quer halten"
		var w := f.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, 56).x
		draw_string(f, Vector2(640 - w / 2, 560), text, HORIZONTAL_ALIGNMENT_LEFT, -1, 56, Config.C_PLATE)
		var f2: Font = Fonts.body(700)
		var t2 := "Die Karte braucht die Breite."
		var w2 := f2.get_string_size(t2, HORIZONTAL_ALIGNMENT_LEFT, -1, 36).x
		draw_string(f2, Vector2(640 - w2 / 2, 620), t2, HORIZONTAL_ALIGNMENT_LEFT, -1, 36, Color(Config.C_PLATE, 0.75))

class CardIcon extends Control:
	var kind := ""
	var plus := false # research: the thing gets better
	func _draw() -> void:
		var c := size / 2
		var ink := Config.C_INK
		draw_circle(c, 15, Color(Config.C_CARD_EDGE, 0.35))
		match kind:
			"wind":
				draw_line(c + Vector2(0, 0), c + Vector2(0, 12), ink, 2.0, true)
				for k in 3:
					var a := -PI / 2 + k * TAU / 3
					draw_line(c, c + Vector2(cos(a), sin(a)) * 10, Config.C_WIND, 3.0, true)
				draw_circle(c, 2.5, ink)
			"solar":
				var pts := PackedVector2Array([c + Vector2(-10, 6), c + Vector2(6, 6), c + Vector2(10, -6), c + Vector2(-6, -6)])
				draw_colored_polygon(pts, Color("3d5a8a"))
				draw_line(c + Vector2(-8, 0), c + Vector2(8, 0), Color(1, 1, 1, 0.6), 1.0)
				draw_line(c + Vector2(-2, -6), c + Vector2(-2, 6), Color(1, 1, 1, 0.6), 1.0)
				draw_circle(c + Vector2(8, -10), 3, Config.C_SOLAR)
			"battery":
				draw_rect(Rect2(c + Vector2(-6, -9), Vector2(12, 19)), ink)
				draw_rect(Rect2(c + Vector2(-3, -11), Vector2(6, 2)), ink)
				draw_rect(Rect2(c + Vector2(-4, -1), Vector2(8, 9)), Config.C_STORAGE)
			"line", "big_line", "cable":
				var w := 5.0 if kind == "big_line" else 3.0
				draw_line(c + Vector2(-10, 6), c + Vector2(10, -6), Config.C_CABLE[0] if kind == "big_line" else Config.C_STICK[1], w, true)
				draw_circle(c + Vector2(-10, 6), 3.5, ink)
				draw_circle(c + Vector2(10, -6), 3.5, ink)
				if kind == "cable":
					draw_line(c + Vector2(-10, 6), c + Vector2(10, -6), Config.C_DANGER, 1.2, true)
			"hub":
				draw_circle(c, 7, ink)
				draw_circle(c, 4, Config.C_AMBER)
				for k in 3:
					var a := k * TAU / 3 + 0.4
					draw_line(c + Vector2(cos(a), sin(a)) * 7, c + Vector2(cos(a), sin(a)) * 13, ink, 2.0, true)
			"roof":
				draw_colored_polygon(PackedVector2Array([c + Vector2(-11, 0), c + Vector2(0, -10), c + Vector2(11, 0)]), Color("3d5a8a"))
				draw_rect(Rect2(c + Vector2(-8, 0), Vector2(16, 10)), Color("d9b07a"))
				draw_rect(Rect2(c + Vector2(-2, 4), Vector2(4, 6)), ink)
			"coin":
				draw_circle(c, 10, Color("c99a3c"))
				draw_circle(c, 7.5, Color("e0b75a"))
				draw_line(c + Vector2(-3, -4), c + Vector2(-3, 4), ink, 2.0)
				draw_line(c + Vector2(-5, -1), c + Vector2(2, -1), ink, 1.5)
				draw_line(c + Vector2(-5, 1.5), c + Vector2(2, 1.5), ink, 1.5)
		if plus:
			draw_circle(c + Vector2(11, 11), 6, Config.C_GREEN)
			draw_line(c + Vector2(8, 11), c + Vector2(14, 11), Color.WHITE, 2.0)
			draw_line(c + Vector2(11, 8), c + Vector2(11, 14), Color.WHITE, 2.0)

const CARD_ICONS := {
	"s_wind": "wind", "wind": "wind", "wind_research": "wind+",
	"s_solar": "solar", "solar": "solar", "solar_research": "solar+",
	"s_lines": "line", "big_line": "big_line", "cables": "cable",
	"s_battery": "battery", "battery": "battery", "hubs": "hub",
	"buerger_pv": "roof", "grant": "coin",
}

## Round key cap with the shortcut number; red when the tool is active.
class KeyDot extends Control:
	var key := ""
	var on := false
	var font: Font
	func _draw() -> void:
		var c := size / 2
		if on:
			draw_circle(c + Vector2(0, 2), 10, Color("7d2219"))
			draw_circle(c, 10, Config.C_DANGER)
		else:
			draw_circle(c, 10, Config.C_KEYBG)
			draw_arc(c, 9.5, PI * 1.1, PI * 1.9, 12, Color(0, 0, 0, 0.12), 1.5, true)
		var w := font.get_string_size(key, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x
		draw_string(font, Vector2(c.x - w / 2, c.y + 4), key, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, Color.WHITE if on else Config.C_INK_SOFT)

## Stock of a tool: a wooden coin and "×n", or a price in money mode.
class Chips extends Control:
	var count := -1
	var price := ""
	var font: Font
	func _ellipse(c: Vector2, rx: float, ry: float) -> PackedVector2Array:
		var pts := PackedVector2Array()
		for k in 20:
			var a := k * TAU / 20
			pts.append(c + Vector2(cos(a) * rx, sin(a) * ry))
		return pts
	func _draw() -> void:
		var right := size.x
		var y := size.y / 2
		if price != "":
			var pw := font.get_string_size(price, HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x
			draw_string(font, Vector2(right - pw, y + 4.5), price, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Config.C_INK_SOFT)
			return
		if count < 0:
			return
		var text := "×%d" % count
		var tw := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, 13).x
		draw_string(font, Vector2(right - tw, y + 4.5), text, HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Config.C_INK if count > 0 else Color("ad9d82"))
		var cc := Vector2(right - tw - 15, y - 1)
		if count > 0:
			draw_colored_polygon(_ellipse(cc + Vector2(0, 4), 9, 6), Color(0, 0, 0, 0.25))
			draw_colored_polygon(_ellipse(cc + Vector2(0, 3), 9, 6), Config.C_CHIP_SIDE)
			draw_colored_polygon(_ellipse(cc, 9, 6), Config.C_CHIP)
			draw_polyline(_ellipse(cc, 6, 3.8), Color(1, 1, 1, 0.25), 1.0, true)
		else:
			var e := _ellipse(cc, 8.5, 5.5)
			e.append(e[0])
			draw_polyline(e, Color("c4b391"), 1.5, true)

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

## Cardboard card: light top edge, thicker darker bottom edge, deep shadow.
func _card_box(radius := 12, pad := 14) -> StyleBoxFlat:
	var s := _box(Config.C_CARD, Config.C_CARD_EDGE, radius, 0, pad)
	s.border_width_bottom = 3
	s.content_margin_top = pad
	s.content_margin_bottom = pad
	s.shadow_color = Color(0.03, 0.03, 0.05, 0.45)
	s.shadow_size = 14
	s.shadow_offset = Vector2(4, 8)
	return s

func _make_theme() -> Theme:
	var t := Theme.new()
	t.default_font_size = 14
	t.default_font = Fonts.body(700)
	t.set_color("font_color", "Label", Config.C_INK)
	t.set_stylebox("panel", "PanelContainer", _card_box())
	t.set_stylebox("normal", "Button", _box(Config.C_CARD_IN, Config.C_CARD_EDGE, 8, 1))
	t.set_stylebox("hover", "Button", _box(Color("fff3d6"), Color("b89f72"), 8, 1))
	t.set_stylebox("pressed", "Button", _box(Config.C_INK, Config.C_INK, 8, 1))
	t.set_stylebox("hover_pressed", "Button", _box(Color("4a3d30"), Config.C_INK, 8, 1))
	t.set_stylebox("focus", "Button", StyleBoxEmpty.new())
	t.set_stylebox("disabled", "Button", _box(Color("efe5cc"), Color("e0d2b2"), 8, 1))
	for c in ["font_color", "font_hover_color", "font_focus_color"]:
		t.set_color(c, "Button", Config.C_INK)
	t.set_color("font_pressed_color", "Button", Color.WHITE)
	t.set_color("font_hover_pressed_color", "Button", Color.WHITE)
	t.set_color("font_disabled_color", "Button", Color("b0a58e"))
	t.set_stylebox("background", "ProgressBar", _box(Config.C_TRACK, Color.TRANSPARENT, 4, 0, 0))
	t.set_stylebox("fill", "ProgressBar", _box(Config.C_COAL, Color.TRANSPARENT, 4, 0, 0))
	t.set_constant("separation", "VBoxContainer", 6)
	var tip := _box(Color("2f261d"), Color("5a4a39"), 7, 1, 10)
	tip.shadow_color = Color(0, 0, 0, 0.35)
	tip.shadow_size = 6
	t.set_stylebox("panel", "TooltipPanel", tip)
	t.set_color("font_color", "TooltipLabel", Color("f6ecd3"))
	t.set_font("font", "TooltipLabel", Fonts.body(600))
	t.set_font_size("font_size", "TooltipLabel", 13)
	return t

func _heading(text: String, size: int, weight := 750) -> Label:
	var l := _label(text, size)
	l.add_theme_font_override("font", Fonts.heading(weight, 36 if size >= 18 else 14))
	return l

func _label(text: String, size := 14, color := Config.C_INK) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	return l

## Play-testing: "Hochtemperaturseile" broke as "Hochtemperaturseil" / "e".
## Word wrap only breaks between words; a single word wider than the label was
## cut anywhere. Such a label now gets a smaller font until its widest word fits.
func _wrap_words(l: Label, min_size := 11) -> void:
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var base := l.get_theme_font_size("font_size")
	var fit := func():
		var size := fit_font_size(l.get_theme_font("font"), l.text, l.size.x, base, min_size)
		if size != l.get_theme_font_size("font_size"):
			l.add_theme_font_size_override("font_size", size)
	l.resized.connect(fit)
	# Text set later (info card) is checked again at the next layout.
	l.draw.connect(fit)

## Largest font size from base down to min_size at which every word fits width.
static func fit_font_size(font: Font, text: String, width: float, base: int, min_size: int) -> int:
	if font == null or width <= 1.0:
		return base
	var words := text.replace("\n", " ").split(" ", false)
	var size := base
	while size > min_size:
		var widest := 0.0
		for w in words:
			widest = maxf(widest, font.get_string_size(w, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x)
		if widest <= width:
			break
		size -= 1
	return size

func _bar(fill: Color) -> ProgressBar:
	var b := ProgressBar.new()
	b.show_percentage = false
	b.custom_minimum_size = Vector2(0, 8)
	b.max_value = 1.0
	b.step = 0.001
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	b.add_theme_stylebox_override("fill", _box(fill, Color.TRANSPARENT, 4, 0, 0))
	return b

## ["stark", colour] for a wind share 0..1.
static func wind_level(w: float) -> Array:
	return WindStrip.level(w)

## "Wind in 6 h: 40 % · flaut ab" (no arrows: the fonts have none).
static func wind_forecast(now: float, later: float) -> String:
	var trend := "bleibt"
	if later > now + 0.1:
		trend = "frischt auf"
	elif later < now - 0.1:
		trend = "flaut ab" if later < 0.35 else "lässt nach"
	return "Wind in %d h: %d %% · %s" % [int(Config.WIND_FORECAST_HOURS), roundi(later * 100), trend]

## Two marks and a light band on a 0-1 bar: the Öko-Korridor.
func _add_corridor(bar: ProgressBar) -> void:
	var marks := Control.new()
	marks.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	marks.mouse_filter = Control.MOUSE_FILTER_IGNORE
	marks.draw.connect(func():
		var w := marks.size.x
		var h := marks.size.y
		marks.draw_rect(Rect2(w * Config.ECO_LOW, 0, w * (Config.ECO_HIGH - Config.ECO_LOW), h), Color(Config.C_GREEN, 0.18))
		for x in [Config.ECO_LOW, Config.ECO_HIGH]:
			marks.draw_line(Vector2(w * x, -3), Vector2(w * x, h + 3), Config.C_INK_SOFT, 1.5))
	bar.add_child(marks)

## The line under "Tag N geschafft": how green the day was and what it means.
static func eco_summary(finished_day: int, share: float, tier: int, co2_day := 0.0) -> String:
	var pct := roundi(share * 100.0)
	var low := roundi(Config.ECO_LOW * 100.0)
	var high := roundi(Config.ECO_HIGH * 100.0)
	var co2 := "CO₂ heute: %d %% vom Tagesbudget" % roundi(co2_day * 100.0)
	if finished_day < Config.ECO_FROM_DAY:
		return "Ökostrom heute: %d %%, %s. Ab Tag %d zählt beides: unter %d %% Ökostrom gibt es weniger Auswahl, über %d %% mehr. Mehr CO₂ als das Tagesbudget kostet eine Stufe." % [pct, co2, Config.ECO_FROM_DAY, low, high]
	var over := ""
	if co2_day > Config.ECO_CO2_DAY_LIMIT:
		over = " Zu viel CO₂ (%s): eine Stufe weniger." % co2.trim_prefix("CO₂ heute: ")
	match tier:
		Config.EcoTier.LOW:
			return "Ökostrom heute: %d %%: nur %d Verbesserungen zur Auswahl.%s" % [pct, Config.ECO_CHOICES[tier], over]
		Config.EcoTier.HIGH:
			return "Ökostrom heute: %d %%, %s: %d Verbesserungen zur Auswahl und doppelter Nachschub." % [pct, co2, Config.ECO_CHOICES[tier]]
	return "Ökostrom heute: %d %% (Korridor %d–%d %%): %d Verbesserungen zur Auswahl.%s" % [pct, low, high, Config.ECO_CHOICES[tier], over]

func _panel(pos: Vector2, size: Vector2) -> VBoxContainer:
	var p := PanelContainer.new()
	p.theme = theme_res
	p.position = pos
	p.size = size
	add_child(p)
	var v := VBoxContainer.new()
	p.add_child(v)
	return v

## [title, text] for a tool: the info card and the tooltip use the same words.
static func tool_help(tool: String) -> Array:
	match tool:
		"select":
			return ["Auswählen", "Klicke auf ein Gebiet, ein Kraftwerk oder eine Trasse, um Details zu sehen. Ein Klick ins Leere hebt die Auswahl auf.\n\nZum Bauen links ein Werkzeug wählen (1–9). Nochmal klicken oder Esc: zurück zum Auswählen."]
		"line_small":
			return ["Kleine Trasse", "Von einem Punkt zum anderen ziehen. Günstig, aber wenig Kapazität und mehr Verlust auf langen Strecken. Bis zu 3 Trassen nebeneinander."]
		"line_big":
			return ["Große Trasse (HGÜ)", "Viel Kapazität und halber Verlust: gut für den langen Weg von Nord nach Süd.\n\nAuf eine kleine Trasse klicken: zur großen aufwerten. Die kleine kommt zurück in den Vorrat."]
		"wind":
			return ["Windpark", "Auf die Karte klicken. Türkise Zonen: viel Wind, je 4 Plätze. Parks nah beieinander verbinden sich selbst. Auf See nur in den Offshore-Zonen."]
		"solar":
			return ["Solarpark", "Auf die Karte klicken. Gelbe Zonen: viel Sonne, je 4 Plätze. Parks nah beieinander verbinden sich selbst. Nachts kein Strom."]
		"battery":
			return ["Speicher", "Lädt mit Ökostrom, der sonst abgeregelt würde, und hilft abends und nachts."]
		"hub":
			return ["Umspannwerk", "Verteilt kostenlos: verbindet sich ohne Trasse mit Städten in der Nähe und mit Parks direkt daneben. Auf eine Trasse gesetzt, teilt es sie und versorgt die Orte daneben mit.\n\nAuch zum Verzweigen und um Gebirge herum."]
		"buerger_pv":
			return ["Bürger-PV", "Auf ein Wohngebiet klicken: Solar auf den Dächern senkt den Bedarf am Tag."]
		"coal":
			return ["Kohlekraftwerk", "Auf die Karte klicken. Liefert %.0f GW, Tag und Nacht, egal wie das Wetter ist. Jede GWh Kohlestrom verbraucht CO₂-Budget.\n\nGut, um eine große Stadt zu überbrücken, bis genug Wind, Sonne und Speicher da sind. Danach abreißen." % Config.NEW_COAL_RATED]
		"demolish":
			return ["Abreißen", "Trasse oder Kraftwerk anklicken. Der Vorrat (oder die Hälfte des Preises) kommt zurück.\n\nAuf einem Wohngebiet mit Bürger-PV: nimmt ein Paket wieder ab, es kommt zurück in den Vorrat."]
	return ["", ""]

## Tooltip on a control and its children (labels ignore the mouse by default).
## Godot tooltips do not wrap, so the text is wrapped here.
func _tip(c: Control, text: String) -> void:
	c.tooltip_text = _wrap(text, 46)
	if c.mouse_filter == Control.MOUSE_FILTER_IGNORE:
		c.mouse_filter = Control.MOUSE_FILTER_PASS
	for child in c.get_children():
		if child is Control and child.mouse_filter != Control.MOUSE_FILTER_IGNORE:
			_tip(child, text)

static func _wrap(text: String, width: int) -> String:
	var out: PackedStringArray = []
	for para in text.split("\n"):
		var line := ""
		for word in para.split(" ", false):
			if line != "" and line.length() + 1 + word.length() > width:
				out.append(line)
				line = word
			else:
				line = word if line == "" else line + " " + word
		out.append(line)
	return "\n".join(out)

# --- Left panel ------------------------------------------------------------------

func _meter(v: VBoxContainer, name: String, fill: Color) -> Array:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	var l := _label(name, 13, Config.C_INK_SOFT)
	l.custom_minimum_size = Vector2(36, 0)
	var bar := _bar(fill)
	var value := _label("", 13)
	value.custom_minimum_size = Vector2(42, 0)
	value.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	row.add_child(l)
	row.add_child(bar)
	row.add_child(value)
	v.add_child(row)
	return [bar, value]

func _build_left() -> void:
	var r := Config.LEFT_PANEL
	var v := _panel(r.position, r.size)
	v.add_child(_heading("Energiewende", 22, 800))
	mode_label = _label("", 12, Config.C_INK_SOFT)
	v.add_child(mode_label)
	_tip(mode_label, "Modus A: Du baust aus einem Vorrat (Münzen neben den Werkzeugen). Nach jedem Tag gibt es Nachschub.\n\nModus B: Du bezahlst mit Geld, Trassen kosten pro km.")

	var day_row := HBoxContainer.new()
	day_row.add_theme_constant_override("separation", 10)
	dial = Dial.new()
	dial.custom_minimum_size = Vector2(46, 46)
	day_row.add_child(dial)
	var day_col := VBoxContainer.new()
	day_col.add_theme_constant_override("separation", 0)
	day_col.alignment = BoxContainer.ALIGNMENT_CENTER
	day_label = _heading("Tag 1 / 7", 22, 800)
	clock_label = _label("07:00 · Tag", 13, Config.C_INK_SOFT)
	day_col.add_child(day_label)
	day_col.add_child(clock_label)
	day_row.add_child(day_col)
	v.add_child(day_row)
	_tip(day_row, "Ziel: Halte 7 Tage durch, ohne Blackout und unter dem CO₂-Budget. Nach jedem Tag wählst du ein Upgrade.\n\nDie Uhr zählt die Spielzeit: Abends brauchen Wohngebiete am meisten Strom, nachts liefert Solar nichts.")
	wind_strip = WindStrip.new()
	wind_strip.custom_minimum_size = Vector2(0, 22)
	wind_strip.mouse_filter = Control.MOUSE_FILTER_PASS
	v.add_child(wind_strip)
	weather_label = _label("", 12, Config.C_INK_SOFT)
	v.add_child(weather_label)
	forecast_label = weather_label # one line: sun and the wind trend
	for l in [weather_label, wind_strip]:
		_tip(l, "Wetter jetzt, in Prozent der vollen Leistung. Der Wind ändert sich langsam, die Sonne folgt der Uhrzeit.\n\nDie Vorschau zeigt den Wind in %d Stunden: Kommt eine Flaute, rechtzeitig Speicher füllen." % int(Config.WIND_FORECAST_HOURS))

	var speed_row := HBoxContainer.new()
	speed_row.add_theme_constant_override("separation", 4)
	var group := ButtonGroup.new()
	for i in 4:
		var b := Button.new()
		b.text = ["Pause", "0,5×", "1×", "2×"][i]
		b.toggle_mode = true
		b.button_group = group
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.focus_mode = Control.FOCUS_NONE
		b.add_theme_font_size_override("font_size", 13)
		b.pressed.connect(func(): speed_selected.emit(i))
		_tip(b, ["Pause (Leertaste): In Ruhe planen und bauen, die Zeit steht.", "Halbes Tempo.", "Normales Tempo: ein Tag dauert 2,5 Minuten.", "Doppeltes Tempo."][i])
		speed_row.add_child(b)
		speed_buttons.append(b)
	speed_buttons[0].button_pressed = true
	v.add_child(speed_row)

	v.add_child(_spacer(2))
	var co2 := _meter(v, "CO₂", Config.C_COAL)
	_tip(co2[0].get_parent(), "CO₂-Budget der Woche: so viel ist schon verbraucht. Jede GWh Kohlestrom kostet Budget. Bei 100 % ist das Spiel verloren.\n\nZiel: Kohle nur laufen lassen, wenn Wind, Sonne und Speicher nicht reichen. Ein neues Kohlekraftwerk kann einen Engpass überbrücken, kostet aber Budget.")
	co2_bar = co2[0]
	co2_value = co2[1]
	var green := _meter(v, "Öko", Config.C_GREEN)
	_tip(green[0].get_parent(), "Ökostrom-Anteil heute: so viel des heute gelieferten Stroms kam aus Wind, Sonne und Speichern.\n\nDie hellen Striche zeigen den Korridor (40–70 %). Wie der Tag endet, bestimmt die Wahl am Abend:\n· unter 40 %: nur 2 Verbesserungen\n· 40–70 %: 3 Verbesserungen\n· über 70 %: 4 Verbesserungen und doppelter Nachschub\n\nTag 1 zählt noch nicht.")
	green_bar = green[0]
	_add_corridor(green_bar)
	green_value = green[1]

	money_box = VBoxContainer.new()
	money_box.add_theme_constant_override("separation", 0)
	money_label = _heading("", 20, 750)
	money_rate_label = _label("", 12, Config.C_INK_SOFT)
	money_box.add_child(money_label)
	money_box.add_child(money_rate_label)
	v.add_child(money_box)
	_tip(money_box, "Budget in Mio €. Städte zahlen für gelieferten Strom, Kohle kostet Brennstoff.\n\nBilanz: so viel kommt pro Spielstunde dazu oder geht weg.")

	v.add_child(_spacer(2))
	var build_row := HBoxContainer.new()
	var build_l := _heading("BAUEN", 13, 600)
	build_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	build_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	build_row.add_child(build_l)
	undo_button = Button.new()
	undo_button.text = "Zurück (Z)"
	undo_button.disabled = true # until a game runs and has something to undo
	undo_button.focus_mode = Control.FOCUS_NONE
	undo_button.add_theme_font_size_override("font_size", 12)
	undo_button.custom_minimum_size = Vector2(0, 24)
	undo_button.pressed.connect(func(): undo_pressed.emit())
	build_row.add_child(undo_button)
	v.add_child(build_row)
	var tgroup := ButtonGroup.new()
	# Clicking the active tool again releases it: back to select mode.
	tgroup.allow_unpress = true
	var slot_on := _box(Config.C_SLOT, Color("c9b68d"), 9, 0, 0)
	slot_on.border_width_top = 2
	for t in TOOLS:
		var b := Button.new()
		b.toggle_mode = true
		b.button_group = tgroup
		b.focus_mode = Control.FOCUS_NONE
		b.custom_minimum_size = Vector2(0, 30)
		b.add_theme_stylebox_override("normal", _box(Color(0, 0, 0, 0), Color.TRANSPARENT, 9))
		b.add_theme_stylebox_override("hover", _box(Color(Config.C_SLOT, 0.45), Color.TRANSPARENT, 9))
		b.add_theme_stylebox_override("pressed", slot_on)
		b.add_theme_stylebox_override("hover_pressed", slot_on)
		var row := HBoxContainer.new()
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		row.offset_left = 6
		row.offset_right = -6
		row.add_theme_constant_override("separation", 8)
		var key := KeyDot.new()
		key.key = t[3]
		key.font = Fonts.body(800)
		key.custom_minimum_size = Vector2(22, 0)
		key.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var name_l := _label(t[1], 14)
		name_l.add_theme_font_override("font", Fonts.body(800))
		name_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
		name_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		name_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var chips := Chips.new()
		chips.font = Fonts.body(700)
		chips.custom_minimum_size = Vector2(56, 0)
		chips.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(key)
		row.add_child(name_l)
		row.add_child(chips)
		b.add_child(row)
		b.toggled.connect(func(on: bool):
			key.on = on
			key.queue_redraw()
			if _syncing:
				return
			if on:
				tool_selected.emit(t[0])
			else:
				_check_released.call_deferred(tgroup))
		v.add_child(b)
		tool_buttons[t[0]] = b
		tool_names[t[0]] = name_l
		tool_chips[t[0]] = chips
		tool_keys[t[0]] = key
		var help := tool_help(t[0])
		_tip(b, "%s (Taste %s)\n%s" % [help[0], t[3], help[1]])

	var fill := Control.new()
	fill.size_flags_vertical = Control.SIZE_EXPAND_FILL
	v.add_child(fill)
	var hint := _label("Esc: zurück zum Auswählen · Z: zurück\nRechtsklick: abreißen\nLeertaste: Pause · Tab: Zahlen", 11, Config.C_INK_SOFT)
	hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(hint)

func _spacer(h: float) -> Control:
	var c := Control.new()
	c.custom_minimum_size = Vector2(0, h)
	return c

func select_tool(tool: String) -> void:
	if tool_buttons.has(tool) and not tool_buttons[tool].button_pressed:
		_syncing = true
		tool_buttons[tool].button_pressed = true
		_syncing = false

func _check_released(group: ButtonGroup) -> void:
	if group.get_pressed_button() == null:
		tool_selected.emit("select")

func select_speed(i: int) -> void:
	speed_buttons[i].button_pressed = true

# --- Info card (bottom right) ----------------------------------------------------------

func _build_info() -> void:
	info_card = PanelContainer.new()
	info_card.theme = theme_res
	info_card.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(info_card)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 4)
	info_card.add_child(v)
	info_title = _heading("", 17, 750)
	v.add_child(info_title)
	info_body = _label("", 12)
	_wrap_words(info_body, 10)
	info_body.custom_minimum_size = Vector2(Config.INFO_CARD.size.x - 28, 0)
	v.add_child(info_body)
	info_mix = MixBar.new()
	info_mix.custom_minimum_size.x = Config.INFO_CARD.size.x - 28
	v.add_child(info_mix)
	info_mix.set_parts([], 0.0)
	info_card.visible = false

## mix: optional { "parts": [[name, right_text, GW, color], ...], "total": GW }.
func set_info(title: String, body: String, mix := {}) -> void:
	info_title.text = title
	info_body.text = body
	info_mix.set_parts(mix.get("parts", []), mix.get("total", 0.0))

func _place_info() -> void:
	info_card.visible = info_title.text != ""
	if not info_card.visible:
		return
	info_card.size = Vector2(Config.INFO_CARD.size.x, 0) # shrink to content
	info_card.position = Vector2(Config.INFO_CARD.position.x, 708 - info_card.size.y)

# --- Per frame ------------------------------------------------------------------

func refresh(delta: float) -> void:
	_place_info()
	if sim == null:
		return
	var money_mode: bool = sim.mode == Config.Mode.MONEY
	mode_label.text = "Modus B: Budget in Mio €" if money_mode else "Modus A: Trassen-Kontingent"
	day_label.text = "Tag %d / %d" % [mini(sim.day(), Config.DAYS_TO_WIN), Config.DAYS_TO_WIN]
	var h: float = sim.hour_of_day()
	var night: bool = sim.sun() <= 0.0
	var light: float = Background.game_daylight(h)
	var phase := "Nacht" if night else "Tag"
	if light > 0.02 and light < 0.98:
		phase = "Sonnenaufgang" if h < 12.0 else "Sonnenuntergang"
	clock_label.text = "%02d:%02d · %s" % [int(h), int(fmod(h, 1.0) * 60.0) / 15 * 15, phase]
	if absf(dial.light - light) > 0.01 or dial.night != night:
		dial.night = night
		dial.light = light
		dial.queue_redraw()
	weather_label.text = "Sonne %d %%  ·  %s" % [roundi(sim.sun() * 100), wind_forecast(sim.wind(), sim.wind_at(sim.hour_total + Config.WIND_FORECAST_HOURS))]
	wind_strip.now = sim.wind()
	wind_strip.hours = []
	for i in 12:
		wind_strip.hours.append(sim.wind_at(sim.hour_total + i))
	wind_strip.queue_redraw()
	co2_bar.value = clampf(sim.co2_share(), 0.0, 1.0)
	co2_value.text = "%d %%" % roundi(sim.co2_share() * 100.0)
	green_bar.value = sim.day_green_share()
	green_value.text = "%d %%" % roundi(sim.day_green_share() * 100.0)

	money_box.visible = money_mode
	if money_mode:
		var delivered: float = sim.now_demand - sim.now_unserved
		var rate: float = delivered * Config.REVENUE_PER_GWH - sim.now_coal * Config.COAL_FUEL_PER_GWH
		money_label.text = "%.0f Mio €" % sim.money
		money_rate_label.text = "Bilanz: %+.2f Mio € pro Stunde" % rate

	for t in TOOLS:
		var key: String = t[2]
		var chips = tool_chips[t[0]]
		var name_l: Label = tool_names[t[0]]
		var count := -1
		var price := ""
		if key != "":
			count = sim.inventory.get(key, 0)
			if money_mode and count == 0 and Config.PRICE.has(key):
				price = "%.0f Mio" % Config.PRICE[key] + (" +km" if key.begins_with("line") else "")
		var empty := count == 0 and price == ""
		name_l.add_theme_color_override("font_color", Color("ad9d82") if empty else Config.C_INK)
		if chips.count != count or chips.price != price:
			chips.count = count
			chips.price = price
			chips.queue_redraw()

	balance_bar.set_values(sim)
	var undo_label: String = sim.undo_label()
	undo_button.disabled = undo_label == ""
	var undo_tip := _wrap("Nimmt zurück: %s.\nGeht für Aktionen der letzten %d Spielstunden. In der Pause vergeht keine Zeit." % [undo_label, int(Config.UNDO_HOURS)], 46) if undo_label != "" else "Nichts zum Zurücknehmen"
	if undo_button.tooltip_text != undo_tip:
		undo_button.tooltip_text = undo_tip

# --- Toasts --------------------------------------------------------------------

func toast(text: String, danger := false) -> void:
	var p := PanelContainer.new()
	p.theme = theme_res
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var box := _box(Config.C_PLATE, Config.C_DANGER if danger else Color(0.48, 0.35, 0.23, 0.6), 8, 1, 10)
	box.shadow_color = Color(0.05, 0.04, 0.03, 0.3)
	box.shadow_size = 5
	box.shadow_offset = Vector2(1, 3)
	p.add_theme_stylebox_override("panel", box)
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
	panel.add_theme_stylebox_override("panel", _card_box(16, 26))
	center.add_child(panel)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	panel.add_child(v)
	v.add_child(_heading(title, 26))
	if body != "":
		var b := _label(body, 14, Config.C_INK_SOFT)
		_wrap_words(b)
		b.custom_minimum_size = Vector2(width - 60, 0)
		v.add_child(b)
	return v

func _card(title: String, text: String, height := 120, width := 0, icon := "") -> Button:
	var b := Button.new()
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(width, height)
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.add_theme_stylebox_override("normal", _box(Config.C_CARD_IN, Config.C_CARD_EDGE, 12, 1, 14))
	b.add_theme_stylebox_override("hover", _box(Color("fff3d6"), Config.C_INK, 12, 2, 14))
	b.add_theme_stylebox_override("pressed", _box(Config.C_SLOT, Config.C_INK, 12, 2, 14))
	var v := VBoxContainer.new()
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	v.offset_left = 14
	v.offset_right = -14
	v.offset_top = 12
	v.offset_bottom = -12
	var t := _heading(title, 17)
	_wrap_words(t, 12)
	t.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var d := _label(text, 12, Config.C_INK_SOFT)
	_wrap_words(d, 10)
	d.mouse_filter = Control.MOUSE_FILTER_IGNORE
	# The icon sits beside the description, so the title keeps the full width
	# (narrow supply cards broke "+1 Windpark" into two lines).
	v.add_child(t)
	if icon != "":
		var row := HBoxContainer.new()
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_theme_constant_override("separation", 6)
		d.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(d)
		var ic := CardIcon.new()
		ic.kind = icon.trim_suffix("+")
		ic.plus = icon.ends_with("+")
		ic.custom_minimum_size = Vector2(32, 32)
		ic.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
		ic.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(ic)
		v.add_child(row)
	else:
		v.add_child(d)
	b.add_child(v)
	# The text box is pinned inside the button, so the button does not grow
	# by itself: when a title wraps to two lines (four narrow supply cards),
	# grow the card instead of letting the text run over its edge.
	# Measured from the lines the labels really show at their current width,
	# so a first narrow layout pass does not leave the card too tall.
	var grow := func() -> void:
		if t.size.x < 40.0:
			return
		var need := 24.0 + v.get_theme_constant("separation")
		need += t.get_line_count() * t.get_line_height() + 2.0
		need += maxf(d.get_line_count() * d.get_line_height() + 2.0, 32.0 if icon != "" else 0.0)
		b.custom_minimum_size.y = maxf(height, ceilf(need))
	t.resized.connect(grow)
	d.resized.connect(grow)
	return b

func show_start() -> VBoxContainer:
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
	return v

## Two picks per day: one small supply item and one upgrade, then "Weiter".
func show_upgrades(choices: Array, supply: Array, finished_day: int, eco_share := 0.0, eco_tier: int = Config.EcoTier.NORMAL, eco_co2 := 0.0) -> void:
	var v := _open_overlay("Tag %d geschafft" % finished_day, "Wähle Nachschub und eine Verbesserung für morgen.", 720)
	var eco := _label(eco_summary(finished_day, eco_share, eco_tier, eco_co2), 14, {Config.EcoTier.LOW: Config.C_DANGER, Config.EcoTier.HIGH: Config.C_GREEN}.get(eco_tier, Config.C_INK) if finished_day >= Config.ECO_FROM_DAY else Config.C_INK)
	_wrap_words(eco)
	eco.custom_minimum_size = Vector2(660, 0)
	v.add_child(eco)
	var picked := [-1, -1] # [supply, upgrade]
	var go := Button.new()
	go.text = "Weiter"
	go.disabled = true
	go.custom_minimum_size = Vector2(0, 40)
	go.pressed.connect(func(): upgrade_chosen.emit(picked[1], picked[0]))
	for section in 2:
		var items: Array = supply if section == 0 else choices
		var head: String = ["NACHSCHUB · wähle 1", "VERBESSERUNG · wähle 1"][section]
		if section == 0 and eco_tier == Config.EcoTier.HIGH and finished_day >= Config.ECO_FROM_DAY:
			head += " · Öko-Bonus: doppelt"
		v.add_child(_heading(head, 13, 600))
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 12)
		var group := ButtonGroup.new()
		for i in items.size():
			var c := _card(items[i].title, items[i].text, 96 if section == 0 else 132, 0, CARD_ICONS.get(items[i].id, ""))
			c.toggle_mode = true
			c.button_group = group
			c.add_theme_stylebox_override("hover_pressed", _box(Config.C_SLOT, Config.C_INK, 12, 2, 14))
			c.toggled.connect(func(on: bool):
				if on:
					picked[section] = i
					go.disabled = picked[0] == -1 or picked[1] == -1)
			row.add_child(c)
		v.add_child(row)
	v.add_child(go)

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

func show_end(won: bool, reason: String, stats: String) -> VBoxContainer:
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
	return v
