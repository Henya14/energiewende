## Small stacked bar with a legend row per part, for the info card:
## where a place gets its power from, or what a line carries.
## parts: Array of [name, right_text, value, color]. The bar is `total` wide;
## what the parts leave free stays as empty track.
extends Control

const Config := preload("res://scripts/config.gd")
const Fonts := preload("res://scripts/ui/fonts.gd")

const BAR_H := 10.0
const ROW_H := 17.0
const TRACK := Color("e2d3b0")

var parts: Array = []
var total := 0.0

func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func set_parts(p_parts: Array, p_total: float) -> void:
	parts = p_parts
	total = p_total
	visible = not parts.is_empty()
	custom_minimum_size.y = BAR_H + 6.0 + ROW_H * parts.size() if visible else 0.0
	queue_redraw()

func _draw() -> void:
	if parts.is_empty():
		return
	var w := size.x
	var bar := Rect2(0, 0, w, BAR_H)
	draw_rect(bar, TRACK)
	var sum := 0.0
	for p in parts:
		sum += p[2]
	var full := maxf(maxf(total, sum), 0.001)
	var x := 0.0
	for p in parts:
		var pw: float = w * p[2] / full
		if pw > 0.3:
			var seg := Rect2(x, 0, pw, BAR_H)
			draw_rect(seg, p[3])
			if p[3] == Config.C_DANGER:
				_hatch(seg)
		x += pw
	# Thin divider lines between parts, so neighbours stay apart.
	x = 0.0
	for i in parts.size() - 1:
		x += w * parts[i][2] / full
		if x > 1.0 and x < w - 1.0:
			draw_line(Vector2(x, 0), Vector2(x, BAR_H), Color(1, 1, 1, 0.7), 1.0)
	draw_rect(bar, Color(0.48, 0.35, 0.23, 0.35), false, 1.0)

	var font := Fonts.body(700)
	var y := BAR_H + 6.0
	for p in parts:
		var sq := Rect2(0, y + 3, 9, 9)
		draw_rect(sq, p[3])
		if p[3] == Config.C_DANGER:
			_hatch(sq)
		var col: Color = Config.C_DANGER if p[3] == Config.C_DANGER else (Config.C_INK if p[2] > 0.05 else Config.C_INK_SOFT)
		# "Ökostrom (Wind, Sonne)": the part in brackets is a small soft hint,
		# drawn only when it does not touch the number on the right.
		var label: String = p[0].get_slice(" (", 0)
		draw_string(font, Vector2(15, y + 12), label, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, col)
		if p[0].contains(" ("):
			var hint: String = "(" + p[0].get_slice(" (", 1)
			var hx := 15.0 + font.get_string_size(label + " ", HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x
			var room := w - font.get_string_size(p[1], HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x - 8.0
			if hx + font.get_string_size(hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 10).x <= room:
				draw_string(font, Vector2(hx, y + 12), hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 10, Config.C_INK_SOFT)
		draw_string(font, Vector2(0, y + 12), p[1], HORIZONTAL_ALIGNMENT_RIGHT, w, 12, col)
		y += ROW_H

func _hatch(r: Rect2) -> void:
	var hx := r.position.x - r.size.y
	while hx < r.end.x:
		var x0 := maxf(hx, r.position.x)
		var x1 := minf(hx + r.size.y, r.end.x)
		draw_line(Vector2(x0, r.end.y - (x0 - hx)), Vector2(x1, r.end.y - (x1 - hx)), Color("fff6ea"), 1.0, true)
		hx += 4.0
