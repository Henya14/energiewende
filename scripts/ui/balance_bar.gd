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
var _title_font: Font
var _bg: StyleBoxFlat

const BG := Color("f6ecd3")

func _ready() -> void:
	_font = Fonts.body(700)
	_title_font = Fonts.heading(600, 14)
	_bg = StyleBoxFlat.new()
	_bg.bg_color = BG
	_bg.set_corner_radius_all(10)
	_bg.shadow_color = Color(0.05, 0.04, 0.03, 0.35)
	_bg.shadow_size = 6
	_bg.shadow_offset = Vector2(2, 4)
	_bg.anti_aliasing = true
	# PASS so the bar can show tooltips (see _get_tooltip).
	mouse_filter = Control.MOUSE_FILTER_PASS
	tooltip_text = " "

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
		return ["Bedarf gedeckt", Config.C_GREEN]
	if unused > 0.3:
		return ["−%.1f GW: Strom wäre da, Trassen fehlen" % missing, Config.C_DANGER]
	return ["−%.1f GW: zu wenig Kraftwerke" % missing, Config.C_DANGER]

func _draw() -> void:
	draw_style_box(_bg, Rect2(Vector2.ZERO, size))
	_rounded_outline(Rect2(Vector2(4.5, 4.5), size - Vector2(9, 9)), 7.0, Color(0.48, 0.35, 0.23, 0.45))
	var pad := 14.0
	var title := "Deutschland jetzt"
	draw_string(_title_font, Vector2(pad, 22), title, HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Config.C_INK_SOFT)
	var title_end := pad + _title_font.get_string_size(title, HORIZONTAL_ALIGNMENT_LEFT, -1, 13).x

	var bar := _bar_rect()
	draw_rect(bar, Color("e2d3b0"))
	var total := _total()
	# Play-testing: a status at the far right read like "fill the whole bar".
	# The status now sits at the demand wedge (the goal), and the part right of
	# it is labelled as unused.
	var dx := bar.position.x + bar.size.x * demand / total
	var st := status()
	var f800 := Fonts.body(800)
	var sw := f800.get_string_size(st[0], HORIZONTAL_ALIGNMENT_LEFT, -1, 13).x
	var sx := clampf(dx - 10 - sw, title_end + 14, size.x - pad - sw)
	draw_string(f800, Vector2(sx, 22), st[0], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, st[1])
	var unused_text := "ungenutzt"
	var uw := _font.get_string_size(unused_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x
	var ux := maxf(dx + 10, sx + sw + 12)
	if bar.end.x - ux > uw + 6:
		draw_string(_font, Vector2(ux, 22), unused_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Config.C_INK_SOFT)
	var x := bar.position.x
	var parts := [
		[green, Config.C_GREEN], [storage, Config.C_STORAGE], [coal, Config.C_COAL], [missing, Config.C_DANGER],
		[coal_reserve, Color(Config.C_COAL, 0.28)], [curtailed, Color(Config.C_GREEN, 0.3)],
	]
	for part in parts:
		var w: float = bar.size.x * part[0] / total
		if w > 0.3:
			var seg := Rect2(Vector2(x, bar.position.y), Vector2(w, bar.size.y))
			draw_rect(seg, part[1])
			if part[1] == Config.C_DANGER:
				var hx := seg.position.x - bar.size.y
				while hx < seg.end.x:
					var a := Vector2(maxf(hx, seg.position.x), seg.end.y - (maxf(hx, seg.position.x) - hx))
					var b := Vector2(minf(hx + bar.size.y, seg.end.x), seg.position.y + (hx + bar.size.y - minf(hx + bar.size.y, seg.end.x)))
					draw_line(a, b, Color("fff6ea"), 1.0, true)
					hx += 4.0
		x += w
	_round_corners(bar, bar.size.y / 2.0)

	# Demand marker: a small dark wooden wedge.
	var by := bar.position.y
	draw_colored_polygon(PackedVector2Array([Vector2(dx + 2, by + 17), Vector2(dx - 4, by - 4), Vector2(dx + 8, by - 4)]), Color(0.08, 0.05, 0.03, 0.3))
	draw_colored_polygon(PackedVector2Array([Vector2(dx, by + 15), Vector2(dx - 6, by - 7), Vector2(dx + 6, by - 7)]), Color("2d2620"))
	draw_colored_polygon(PackedVector2Array([Vector2(dx, by + 12), Vector2(dx - 4, by - 5), Vector2(dx + 1, by - 5)]), Color("54483c"))

	# Legend with numbers under the bar.
	var legend := [["Öko %.1f" % green, Config.C_GREEN]]
	if storage > 0.05:
		legend.append(["Speicher %.1f" % storage, Config.C_STORAGE])
	legend.append(["Kohle %.1f" % coal, Config.C_COAL])
	if missing > 0.05:
		legend.append(["fehlt %.1f" % missing, Config.C_DANGER])
	legend.append(["Bedarf %.1f GW" % demand, Config.C_INK, "wedge"])
	legend.append(["Reserve %.1f" % coal_reserve, Config.C_INK_SOFT])
	if curtailed > 0.05:
		legend.append(["abgeregelt %.1f" % curtailed, Config.C_INK_SOFT])
	var lx := pad
	for item in legend:
		if item.size() > 2:
			# Small drawn wedge like the demand marker (the font has no ▼ glyph on the web).
			draw_colored_polygon(PackedVector2Array([Vector2(lx, 52), Vector2(lx + 8, 52), Vector2(lx + 4, 59)]), Color("2d2620"))
			lx += 12
		draw_string(_font, Vector2(lx, 60), item[0], HORIZONTAL_ALIGNMENT_LEFT, -1, 12, item[1])
		lx += _font.get_string_size(item[0], HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x + 14

func _bar_rect() -> Rect2:
	return Rect2(Vector2(14, 30), Vector2(size.x - 28, 14))

func _total() -> float:
	return maxf(0.01, demand + coal_reserve + curtailed)

## Explains the part of the bar under the mouse.
func _get_tooltip(at: Vector2) -> String:
	var general := "Der Strom in ganz Deutschland, jetzt gerade.\nLinks vom Dreieck: der Bedarf und woher er kommt.\nRechts davon: was ungenutzt bleibt.\nDer Balken muss nicht voll sein: Ziel ist,\ndass links nichts Rotes fehlt."
	var bar := _bar_rect()
	if at.y < bar.position.y - 8 or at.y > bar.end.y + 4:
		return general
	var x := bar.position.x
	var parts := [
		[green, "Öko: Strom aus Wind und Sonne, der gerade\nbei Städten und Industrie ankommt."],
		[storage, "Speicher: gibt gespeicherten Ökostrom ab."],
		[coal, "Kohle: läuft, weil Ökostrom nicht reicht.\nJede GWh kostet CO₂-Budget."],
		[missing, "Fehlt: Bedarf, der nicht gedeckt ist.\nBleibt das so, droht ein Blackout."],
		[coal_reserve, "Reserve: Kohle-Leistung, die gerade nicht\ngebraucht wird. Dein Puffer, kostet nichts."],
		[curtailed, "Abgeregelt: Ökostrom, der nicht wegkommt,\nweil Trassen fehlen oder gerade zu viel da ist.\nMehr Trassen oder ein Speicher helfen."],
	]
	for part in parts:
		var w: float = bar.size.x * part[0] / _total()
		if at.x >= x and at.x < x + w:
			return part[1]
		x += w
	return general

## Paint the panel colour over the bar's square corners, so it looks rounded.
func _round_corners(r: Rect2, radius: float) -> void:
	var corners := [[r.position, Vector2(radius, radius), PI], [Vector2(r.end.x, r.position.y), Vector2(-radius, radius), -PI / 2],
		[r.end, Vector2(-radius, -radius), 0.0], [Vector2(r.position.x, r.end.y), Vector2(radius, -radius), PI / 2]]
	for c in corners:
		var corner: Vector2 = c[0]
		var center: Vector2 = corner + c[1]
		var poly := PackedVector2Array([corner])
		for k in 7:
			var a: float = c[2] + k * (PI / 2) / 6.0
			poly.append(center + Vector2(cos(a), sin(a)) * radius)
		draw_colored_polygon(poly, BG)

func _rounded_outline(r: Rect2, radius: float, col: Color) -> void:
	var pts := PackedVector2Array()
	var cs := [[r.position + Vector2(r.size.x - radius, radius), -PI / 2], [r.end - Vector2(radius, radius), 0.0],
		[Vector2(r.position.x + radius, r.end.y - radius), PI / 2], [r.position + Vector2(radius, radius), PI]]
	for c in cs:
		for k in 7:
			var a: float = c[1] + k * (PI / 2) / 6.0
			pts.append(c[0] + Vector2(cos(a), sin(a)) * radius)
	pts.append(pts[0])
	draw_polyline(pts, col, 1.0, true)
