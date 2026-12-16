## Top bar: supply vs demand for the whole country right now, plus what is
## left unused. Tells the player whether the grid or the plants are short.
##
## Play-testing: testers did not understand the old bar ("Öko", "Reserve",
## a bare wedge). Now it reads at a glance without tooltips:
##   row 1  title, status, "?" (click: short explanation below the bar)
##   row 2  labelled zones: "Bedarf 14.3 GW" up to the wedge, "ungenutzt" after
##   row 3  the bar
##   row 4  legend in words with GW, under the zone it belongs to
extends Control

const Config := preload("res://scripts/config.gd")
const Fonts := preload("res://scripts/ui/fonts.gd")

var green := 0.0
var wind := 0.0
var solar := 0.0
var imported := 0.0
var storage := 0.0
var coal := 0.0
var missing := 0.0
var demand := 0.0
var coal_reserve := 0.0
var curtailed := 0.0

## The explanation box under the bar, toggled with the "?".
var help_open := false

var _font: Font
var _bold: Font
var _title_font: Font
var _bg: StyleBoxFlat
## [Rect2, tooltip] of the legend entries, filled in _draw.
var _legend_hits: Array = []

const BG := Color("f6ecd3")
const TRACK := Color("e2d3b0")
const PAD := 14.0
const TITLE := "Strom in Deutschland, jetzt"
const HELP_LINES := [
	"So liest du die Leiste (alle Werte in GW, Gigawatt):",
	"Bedarf, bis zum Dreieck: was alle Städte und die Industrie gerade brauchen,",
	"aufgeteilt nach Herkunft: Ökostrom (Wind, Sonne), Speicher und Kohle.",
	"Rot = fehlt: dieser Strom kommt nicht an. Bleibt das so, droht ein Blackout.",
	"Ungenutzt, rechts vom Dreieck: Kohle-Reserve, die gerade nicht gebraucht wird,",
	"und abgeregelter Ökostrom, der nicht wegkommt. Der Balken muss nicht voll sein:",
	"Ziel ist, dass links nichts Rotes fehlt.",
]

# Tooltips per part (same order as _parts()).
const TIP_GREEN := "Ökostrom: Strom aus Wind und Sonne, der gerade\nbei Städten und Industrie ankommt."
const TIP_WIND := "Wind: Ökostrom aus Windparks, der gerade\nbei Städten und Industrie ankommt."
const TIP_SOLAR := "Sonne: Ökostrom aus Solarparks, der gerade\nbei Städten und Industrie ankommt. Nachts nichts."
const TIP_IMPORT := "Import: Ökostrom aus den Nachbarländern (Wind und Wasser),\nbegrenzt pro Tag. Läuft nach Wind, Sonne und Speicher, vor der Kohle."
const TIP_STORAGE := "Speicher: gibt gespeicherten Ökostrom ab."
const TIP_COAL := "Kohle: läuft, weil Ökostrom nicht reicht.\nJede GWh kostet CO₂-Budget."
const TIP_MISSING := "Fehlt: Bedarf, der nicht gedeckt ist.\nBleibt das so, droht ein Blackout."
const TIP_RESERVE := "Kohle-Reserve: Kohle-Leistung, die gerade nicht\ngebraucht wird. Dein Puffer, kostet nichts."
const TIP_CURTAILED := "Abgeregelter Ökostrom: kommt nicht weg,\nweil Trassen fehlen oder gerade zu viel da ist.\nMehr Trassen oder ein Speicher helfen."
const TIP_DEMAND := "Bedarf: was alle Städte und die Industrie gerade\nbrauchen. Der Teil bis zum Dreieck zeigt, woher\nder Strom kommt."
const TIP_UNUSED := "Ungenutzt: Strom, der da wäre, aber gerade nicht\ngebraucht wird oder nicht wegkommt."
const TIP_HELP := "Klick: kurze Erklärung der Leiste ein/aus"

func _ready() -> void:
	_font = Fonts.body(700)
	_bold = Fonts.body(800)
	_title_font = Fonts.heading(650, 14)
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
	var split: Array = sim.green_split()
	wind = split[0]
	solar = split[1]
	imported = split[2]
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

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		if _help_rect().grow(4).has_point(event.position) or help_open:
			help_open = not help_open
			queue_redraw()
			accept_event()

# --- Layout -------------------------------------------------------------------

func _bar_rect() -> Rect2:
	return Rect2(Vector2(PAD, 37), Vector2(size.x - 2 * PAD, 12))

func _help_rect() -> Rect2:
	return Rect2(Vector2(size.x - PAD - 16, 6), Vector2(16, 16))

func _total() -> float:
	return maxf(0.01, demand + coal_reserve + curtailed)

## x of the demand wedge.
func _demand_x() -> float:
	var bar := _bar_rect()
	return bar.position.x + bar.size.x * demand / _total()

## [value, colour, tooltip] in bar order: demand part first, then unused.
func _parts() -> Array:
	return [
		[wind, Config.C_WIND, TIP_WIND], [solar, Config.C_SOLAR, TIP_SOLAR], [imported, Config.C_IMPORT, TIP_IMPORT], [storage, Config.C_STORAGE, TIP_STORAGE],
		[coal, Config.C_COAL, TIP_COAL], [missing, Config.C_DANGER, TIP_MISSING],
		[coal_reserve, Color(Config.C_COAL, 0.28), TIP_RESERVE], [curtailed, Color(Config.C_GREEN, 0.3), TIP_CURTAILED],
	]

## Legend entries: [long name, short name, value, colour, tooltip, unused?].
## Ökostrom and Kohle always show, the rest only when there is some.
func _legend() -> Array:
	# Play-test 2: Ökostrom split into wind and sun.
	var out := [["Wind", "Wind", wind, Config.C_WIND, TIP_WIND, false], ["Sonne", "Sonne", solar, Config.C_SOLAR, TIP_SOLAR, false]]
	if imported > 0.05:
		out.append(["Import", "Import", imported, Config.C_IMPORT, TIP_IMPORT, false])
	if storage > 0.05:
		out.append(["Speicher", "Speicher", storage, Config.C_STORAGE, TIP_STORAGE, false])
	out.append(["Kohle", "Kohle", coal, Config.C_COAL, TIP_COAL, false])
	if missing > 0.05:
		out.append(["fehlt", "fehlt", missing, Config.C_DANGER, TIP_MISSING, false])
	if coal_reserve > 0.05:
		out.append(["Kohle-Reserve", "Reserve", coal_reserve, Color(Config.C_COAL, 0.28), TIP_RESERVE, true])
	if curtailed > 0.05:
		out.append(["abgeregelter Ökostrom", "abgeregelt", curtailed, Color(Config.C_GREEN, 0.3), TIP_CURTAILED, true])
	return out

# --- Drawing ------------------------------------------------------------------

func _draw() -> void:
	draw_style_box(_bg, Rect2(Vector2.ZERO, size))
	_rounded_outline(Rect2(Vector2(4.5, 4.5), size - Vector2(9, 9)), 7.0, Color(0.48, 0.35, 0.23, 0.45))
	_draw_title_row()
	var bar := _bar_rect()
	var dx := _demand_x()
	_draw_zones(bar, dx)
	_draw_bar(bar, dx)
	_draw_legend(bar, dx)
	if help_open:
		_draw_help()

func _draw_title_row() -> void:
	draw_string(_title_font, Vector2(PAD, 20), TITLE, HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Config.C_INK)
	var tx := PAD + _title_font.get_string_size(TITLE, HORIZONTAL_ALIGNMENT_LEFT, -1, 14).x
	var st := status()
	draw_string(_font, Vector2(tx + 8, 20), "·", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Config.C_INK_SOFT)
	draw_string(_bold, Vector2(tx + 20, 20), st[0], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, st[1])
	# "?" button: a small wooden disc.
	var r := _help_rect()
	var c := r.get_center()
	draw_circle(c, 8.0, Config.C_INK if help_open else Color("e2d3b0"))
	draw_circle(c, 8.0, Color(0.48, 0.35, 0.23, 0.6), false, 1.0, true)
	var q := "×" if help_open else "?"
	var qw := _bold.get_string_size(q, HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x
	draw_string(_bold, Vector2(c.x - qw / 2.0, c.y + 4.5), q, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, BG if help_open else Config.C_INK)

## Dimension lines above the bar: |—— Bedarf 14.3 GW ——|—— ungenutzt 9.0 GW ——|
func _draw_zones(bar: Rect2, dx: float) -> void:
	var y := 29.0
	var col := Config.C_INK_SOFT
	var demand_text := "Bedarf %.1f GW" % demand
	var dw := _bold.get_string_size(demand_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x
	var dl := clampf((bar.position.x + dx) / 2.0 - dw / 2.0, bar.position.x, maxf(bar.position.x, dx - dw - 6))
	var used_end := dl + dw
	_bracket(bar.position.x, dx, y, dl, used_end, col)
	draw_string(_bold, Vector2(dl, y + 4), demand_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, Config.C_INK)
	var unused := coal_reserve + curtailed
	if unused <= 0.05 or bar.end.x - dx < 4.0:
		return
	var unused_text := "ungenutzt %.1f GW" % unused
	var uw := _font.get_string_size(unused_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x
	var ul := clampf((dx + bar.end.x) / 2.0 - uw / 2.0, used_end + 10, bar.end.x - uw)
	if ul < used_end + 10:
		return # no room: the legend still names it
	_bracket(dx, bar.end.x, y, ul, ul + uw, col)
	draw_string(_font, Vector2(ul, y + 4), unused_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, col)

## A horizontal line from x0 to x1 with end ticks, leaving a gap for the label.
func _bracket(x0: float, x1: float, y: float, gap0: float, gap1: float, col: Color) -> void:
	var c := Color(col, 0.7)
	if gap0 - 4 > x0 + 1:
		draw_line(Vector2(x0 + 1, y), Vector2(gap0 - 4, y), c, 1.0)
	if x1 - 1 > gap1 + 4:
		draw_line(Vector2(gap1 + 4, y), Vector2(x1 - 1, y), c, 1.0)
	draw_line(Vector2(x0 + 0.5, y - 3), Vector2(x0 + 0.5, y + 5), c, 1.0)
	draw_line(Vector2(x1 - 0.5, y - 3), Vector2(x1 - 0.5, y + 5), c, 1.0)

func _draw_bar(bar: Rect2, dx: float) -> void:
	draw_rect(bar, TRACK)
	var total := _total()
	var x := bar.position.x
	for part in _parts():
		var w: float = bar.size.x * part[0] / total
		if w > 0.3:
			var seg := Rect2(Vector2(x, bar.position.y), Vector2(w, bar.size.y))
			draw_rect(seg, part[1])
			if part[1] == Config.C_DANGER:
				_hatch(seg)
		x += w
	_round_corners(bar, bar.size.y / 2.0)
	# Demand marker: a small dark wooden wedge where the demand ends.
	var by := bar.position.y
	draw_colored_polygon(PackedVector2Array([Vector2(dx + 1.5, by + 13), Vector2(dx - 4, by - 4), Vector2(dx + 7, by - 4)]), Color(0.08, 0.05, 0.03, 0.3))
	draw_colored_polygon(PackedVector2Array([Vector2(dx, by + 11), Vector2(dx - 5, by - 5), Vector2(dx + 5, by - 5)]), Color("2d2620"))
	draw_colored_polygon(PackedVector2Array([Vector2(dx, by + 8), Vector2(dx - 3, by - 4), Vector2(dx + 1, by - 4)]), Color("54483c"))

## Legend in words. The demand entries start at the left, the unused ones
## under the unused zone when there is room. Long names get shorter (and
## the unit is dropped) only when everything would not fit otherwise.
func _draw_legend(bar: Rect2, dx: float) -> void:
	_legend_hits.clear()
	var items := _legend()
	var size_px := 11
	var gap := 12.0
	var level := 0
	var widths: Array = []
	while level < 3:
		widths = []
		var sum := 0.0
		for it in items:
			var w := 13.0 + _font.get_string_size(_legend_text(it, level), HORIZONTAL_ALIGNMENT_LEFT, -1, size_px).x
			widths.append(w)
			sum += w + gap
		if sum - gap <= bar.size.x:
			break
		level += 1
	var y := 62.0
	var x := bar.position.x
	var unused_started := false
	for i in items.size():
		var it: Array = items[i]
		if it[5] and not unused_started:
			unused_started = true
			var rest := 0.0
			for j in range(i, items.size()):
				rest += widths[j] + gap
			# Under its zone if it fits there, else right after the others.
			x = clampf(maxf(x, dx + 6), x, bar.end.x - (rest - gap))
		var sw := Rect2(x, y - 8.5, 9, 9)
		draw_rect(sw, it[3])
		if it[3] == Config.C_DANGER:
			_hatch(sw)
		draw_rect(sw, Color(0.48, 0.35, 0.23, 0.35), false, 1.0)
		var text_col: Color = Config.C_DANGER if it[3] == Config.C_DANGER else (Config.C_INK_SOFT if it[5] else Config.C_INK)
		draw_string(_font, Vector2(x + 13, y), _legend_text(it, level), HORIZONTAL_ALIGNMENT_LEFT, -1, size_px, text_col)
		_legend_hits.append([Rect2(x, y - 11, widths[i], 14), it[4]])
		x += widths[i] + gap

func _legend_text(it: Array, level: int) -> String:
	var label: String = it[1] if level >= 2 else it[0]
	return "%s %.1f%s" % [label, it[2], " GW" if level == 0 else ""]

func _draw_help() -> void:
	var line_h := 16.0
	var box := Rect2(Vector2(0, size.y + 6), Vector2(size.x, 14 + line_h * HELP_LINES.size()))
	draw_style_box(_bg, box)
	_rounded_outline(box.grow(-4.5), 7.0, Color(0.48, 0.35, 0.23, 0.45))
	var y := box.position.y + 20
	for i in HELP_LINES.size():
		var f := _bold if i == 0 else _font
		draw_string(f, Vector2(PAD, y), HELP_LINES[i], HORIZONTAL_ALIGNMENT_LEFT, size.x - 2 * PAD, 12, Config.C_INK)
		y += line_h

# --- Tooltips -----------------------------------------------------------------

## Explains the part under the mouse: bar segments, zone labels, legend.
func _get_tooltip(at: Vector2) -> String:
	if _help_rect().grow(4).has_point(at):
		return "" if help_open else TIP_HELP
	for hit in _legend_hits:
		if hit[0].has_point(at):
			return hit[1]
	var general := "Der Strom in ganz Deutschland, jetzt gerade.\nBis zum Dreieck: der Bedarf und woher er kommt.\nRechts davon: was ungenutzt bleibt.\nDer Balken muss nicht voll sein: Ziel ist,\ndass links nichts Rotes fehlt."
	var bar := _bar_rect()
	if at.y >= 23 and at.y < bar.position.y - 2:
		return TIP_DEMAND if at.x < _demand_x() else TIP_UNUSED
	if at.y < bar.position.y - 2 or at.y > bar.end.y + 3:
		return general
	var x := bar.position.x
	for part in _parts():
		var w: float = bar.size.x * part[0] / _total()
		if at.x >= x and at.x < x + w:
			return part[2]
		x += w
	return general

# --- Helpers ------------------------------------------------------------------

func _hatch(seg: Rect2) -> void:
	var hx := seg.position.x - seg.size.y
	while hx < seg.end.x:
		var a := Vector2(maxf(hx, seg.position.x), seg.end.y - (maxf(hx, seg.position.x) - hx))
		var b := Vector2(minf(hx + seg.size.y, seg.end.x), seg.position.y + (hx + seg.size.y - minf(hx + seg.size.y, seg.end.x)))
		draw_line(a, b, Color("fff6ea"), 1.0, true)
		hx += 4.0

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
