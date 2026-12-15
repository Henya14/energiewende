## Top bar: supply vs demand for the whole country right now, plus what is
## left unused. Tells the player whether the grid or the plants are short.
extends Control

const Config := preload("res://scripts/config.gd")
const Fonts := preload("res://scripts/ui/fonts.gd")

var green := 0.0
var storage := 0.0
var coal := 0.0
var missing := 0.0
var demand := 0.0
var coal_reserve := 0.0
var curtailed := 0.0

var _font: Font
var _bg: StyleBoxFlat

func _ready() -> void:
	_font = Fonts.body(700)
	_bg = StyleBoxFlat.new()
	_bg.bg_color = Color("fbf9f4f2")
	_bg.border_color = Color("d9d2c3")
	_bg.set_border_width_all(1)
	_bg.set_corner_radius_all(12)
	_bg.anti_aliasing = true
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func set_values(sim) -> void:
	green = sim.now_green
	storage = sim.now_storage
	coal = sim.now_coal
	missing = sim.now_unserved
	demand = sim.now_demand
	coal_reserve = sim.now_coal_reserve
	curtailed = sim.now_curtailed
	queue_redraw()

## Short diagnosis: is the grid or the generation the problem?
func status() -> Array:
	var unused := coal_reserve + curtailed
	if missing <= 0.05:
		return ["Alles versorgt", Color("1f8a5f")]
	if unused > 0.3:
		return ["−%.1f GW: Strom wäre da, Trassen fehlen" % missing, Config.C_DANGER]
	return ["−%.1f GW: zu wenig Kraftwerke" % missing, Config.C_DANGER]

func _draw() -> void:
	draw_style_box(_bg, Rect2(Vector2.ZERO, size))
	var pad := 14.0
	_str(Vector2(pad, 20), "Deutschland jetzt", 12, Config.C_INK_SOFT)
	var st := status()
	var sw := _font.get_string_size(st[0], HORIZONTAL_ALIGNMENT_LEFT, -1, 13).x
	_str(Vector2(size.x - pad - sw, 20), st[0], 13, st[1])

	var bar := Rect2(Vector2(pad, 28), Vector2(size.x - pad * 2, 14))
	draw_rect(bar, Color("ece7dc"))
	var total := maxf(0.01, demand + coal_reserve + curtailed)
	var x := bar.position.x
	var parts := [
		[green, Config.C_GREEN], [storage, Config.C_STORAGE], [coal, Config.C_COAL], [missing, Config.C_DANGER],
		[coal_reserve, Color(Config.C_COAL, 0.3)], [curtailed, Color(Config.C_GREEN, 0.3)],
	]
	var demand_x := bar.position.x + bar.size.x * demand / total
	for part in parts:
		var w: float = bar.size.x * part[0] / total
		if w > 0.3:
			draw_rect(Rect2(Vector2(x, bar.position.y), Vector2(w, bar.size.y)), part[1])
		x += w
	draw_line(Vector2(demand_x, bar.position.y - 4), Vector2(demand_x, bar.end.y + 4), Config.C_INK, 2.0)

	# Legend with numbers under the bar.
	var legend := [
		["Ökostrom %.1f" % green, Color("1f8a5f")],
		["Kohle %.1f" % coal, Color("6e5545")],
	]
	if storage > 0.05:
		legend.insert(1, ["Speicher %.1f" % storage, Color("6a52b3")])
	if missing > 0.05:
		legend.append(["fehlt %.1f" % missing, Config.C_DANGER])
	legend.append(["| Bedarf %.1f GW |" % demand, Config.C_INK])
	legend.append(["Kohle-Reserve %.1f" % coal_reserve, Color(Config.C_INK_SOFT)])
	legend.append(["abgeregelt %.1f" % curtailed, Color(Config.C_INK_SOFT)])
	var lx := pad
	for item in legend:
		_str(Vector2(lx, 58), item[0], 11, item[1])
		lx += _font.get_string_size(item[0], HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x + 12

func _str(pos: Vector2, text: String, font_size: int, col: Color) -> void:
	draw_string(_font, pos, text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, col)
