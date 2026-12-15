## Draws the map, the grid and the animated power flow. Reads the sim only.
extends Node2D

const Config := preload("res://scripts/config.gd")
const Fonts := preload("res://scripts/ui/fonts.gd")
const Geo := preload("res://scripts/geo.gd")
const K := Config.Kind

var sim
var time := 0.0
var font: Font

# Set by main.gd for previews and highlights.
var hover_node := -1
var hover_line := -1
var selected_node := -1
var drag_from := -1
var drag_pos := Vector2.ZERO
var drag_preview := {}
var place_kind := -1
var place_pos := Vector2.ZERO
var place_preview := {}
var show_zone_kind := -1
## Line whose numbers are shown because the mouse is over it.
var info_line := -1
## Tab toggles numbers on every line.
var show_all_numbers := false

var pulses: Array = [] # { pos, t }
## line id -> path with the parallel offset applied (also used for hit tests)
var drawn_paths := {}

var _outline: PackedVector2Array
var _seas: Array
var _mountains: Array
var _rivers: Array
var _zones: Array

func _ready() -> void:
	font = Fonts.body(700)
	_outline = Geo.outline()
	_seas = Geo.seas()
	_mountains = Geo.mountains()
	_rivers = Geo.rivers()
	_zones = Geo.zones()

func _process(delta: float) -> void:
	time += delta
	for p in pulses:
		p.t += delta
	pulses = pulses.filter(func(p): return p.t < 2.4)
	queue_redraw()

func add_pulse(pos: Vector2) -> void:
	pulses.append({ "pos": pos, "t": 0.0 })

func node_radius(n) -> float:
	match n.kind:
		K.INDUSTRY: return 9.0 + n.base_demand * 1.1
		K.HOUSING: return 8.0 + n.base_demand * 1.3
		K.COAL: return 12.0
		K.HUB: return 6.0
		K.BATTERY: return 9.0
	return 10.0

# --- Drawing ------------------------------------------------------------------

func _draw() -> void:
	_draw_map()
	if sim == null:
		return
	var dark: float = sim.darkness()
	if dark > 0.0:
		draw_rect(Rect2(Vector2(-50, -50), Vector2(1400, 820)), Color(Config.C_NIGHT, dark * 0.22))
	_draw_lines()
	for n in sim.nodes.values():
		_draw_node(n)
	_draw_line_pills()
	for n in sim.nodes.values():
		_draw_label(n)
	_draw_upcoming()
	_draw_previews()
	_draw_pulses()

func _draw_map() -> void:
	draw_rect(Rect2(Vector2(-50, -50), Vector2(1400, 820)), Color("e7e2d7"))
	for sea in _seas:
		draw_colored_polygon(sea, Config.C_SEA)
	for z in _zones:
		var strong: bool = show_zone_kind == z.kind
		var col: Color = Config.C_WIND if z.kind == K.WIND else Config.C_SOLAR
		var a := 0.07 if not strong else 0.16
		for i in 3:
			draw_circle(z.center, z.radius * (1.0 - i * 0.22), Color(col, a))
	draw_colored_polygon(_outline, Config.C_LAND)
	# Re-tint zones on land (the land polygon covers them).
	for z in _zones:
		if z.get("offshore", false):
			continue
		var strong2: bool = show_zone_kind == z.kind
		var col2: Color = Config.C_WIND if z.kind == K.WIND else Config.C_SOLAR
		var a2 := 0.06 if not strong2 else 0.15
		for i in 3:
			draw_circle(z.center, z.radius * (1.0 - i * 0.22), Color(col2, a2))
	for r in _rivers:
		draw_polyline(r, Color("a9c7d6"), 2.0, true)
	for m in _mountains:
		draw_colored_polygon(m.poly, Config.C_MOUNTAIN)
		var c := _centroid(m.poly)
		for dx in [-10.0, 0.0, 10.0]:
			var base := c + Vector2(dx, 3)
			draw_polyline(PackedVector2Array([base + Vector2(-4, 0), base + Vector2(0, -6), base + Vector2(4, 0)]), Color("b4a993"), 1.5, true)
	var closed := _outline.duplicate()
	closed.append(_outline[0])
	draw_polyline(closed, Config.C_BORDER, 2.0, true)
	if show_zone_kind != -1:
		for z in _zones:
			if z.kind == show_zone_kind:
				var label := "%s · %d %%" % [z.name, roundi(z.factor * 100)]
				var lw := font.get_string_size(label, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x
				var lp: Vector2 = z.center + Vector2(-lw / 2.0, -z.radius - 4)
				draw_string_outline(font, lp, label, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, 4, Color(Config.C_LAND, 0.9))
				draw_string(font, lp, label, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, Config.C_INK_SOFT)

func _centroid(poly: PackedVector2Array) -> Vector2:
	var c := Vector2.ZERO
	for p in poly:
		c += p
	return c / max(1, poly.size())

func _offset_path(path: PackedVector2Array, offset: float) -> PackedVector2Array:
	if absf(offset) < 0.01 or path.size() < 2:
		return path
	var out := PackedVector2Array()
	for i in path.size():
		var n := Vector2.ZERO
		if i > 0:
			n += (path[i] - path[i - 1]).normalized().orthogonal()
		if i < path.size() - 1:
			n += (path[i + 1] - path[i]).normalized().orthogonal()
		n = n.normalized()
		var scale := 1.0
		if i > 0 and i < path.size() - 1:
			var seg := (path[i] - path[i - 1]).normalized().orthogonal()
			scale = 1.0 / maxf(0.5, n.dot(seg))
		out.append(path[i] + n * offset * scale)
	return out

func _draw_lines() -> void:
	drawn_paths.clear()
	var groups := {}
	for line in sim.lines.values():
		var key := "%d-%d" % [mini(line.a, line.b), maxi(line.a, line.b)]
		if not groups.has(key):
			groups[key] = []
		groups[key].append(line)
	for key in groups:
		var group: Array = groups[key]
		for i in group.size():
			var line = group[i]
			var sign := 1.0 if line.a < line.b else -1.0
			var offset := (i - (group.size() - 1) / 2.0) * 9.0 * sign
			drawn_paths[line.id] = _offset_path(line.path, offset)
	for line in sim.lines.values():
		var path: PackedVector2Array = drawn_paths[line.id]
		var big: bool = line.size == Config.LineSize.BIG
		var width := 8.0 if big else 4.0
		var col: Color = Config.C_LINE_BIG if big else Config.C_LINE_SMALL
		if line.id == hover_line:
			draw_polyline(path, Color(Config.C_DANGER, 0.35) if drag_from == -1 else col, width + 6.0, true)
		draw_polyline(path, col, width, true)
		if line.load_ratio() >= 0.97:
			var pulse := 0.5 + 0.5 * sin(time * 5.0)
			draw_polyline(path, Color(Config.C_DANGER, 0.45 + 0.35 * pulse), width * 0.6, true)
		_draw_flow_dots(line, path, width)

func _draw_flow_dots(line, path: PackedVector2Array, width: float) -> void:
	var f: float = line.flow
	if absf(f) < 0.05:
		return
	var dir := signf(f)
	var load: float = clampf(line.load_ratio(), 0.0, 1.0)
	var total_len := 0.0
	var seg_lens: Array = []
	for i in path.size() - 1:
		var l := path[i].distance_to(path[i + 1])
		seg_lens.append(l)
		total_len += l
	var spacing := lerpf(46.0, 15.0, load)
	var speed := 38.0
	var travelled := time * speed
	var offset := fmod(travelled, spacing)
	var comps := []
	var comp_total := 0.0
	for s in 3:
		var v := maxf(0.0, line.flow_by_source[s] * dir)
		comps.append(v)
		comp_total += v
	var colors := [Config.C_GREEN, Config.C_STORAGE, Config.C_COAL]
	var k := 0
	var d := offset
	var radius := width * 0.42 + 0.6
	while d < total_len:
		var along := d if dir > 0 else total_len - d
		var pos := _point_along(path, seg_lens, along)
		var dot_id := k - int(floor(travelled / spacing))
		var pick := fposmod(dot_id * 0.618034, 1.0) * comp_total
		var col: Color = colors[2]
		var acc := 0.0
		for s in 3:
			acc += comps[s]
			if pick <= acc:
				col = colors[s]
				break
		draw_circle(pos, radius, Color.WHITE)
		draw_circle(pos, radius - 0.8, col)
		d += spacing
		k += 1

func _point_along(path: PackedVector2Array, seg_lens: Array, dist: float) -> Vector2:
	for i in seg_lens.size():
		if dist <= seg_lens[i] or i == seg_lens.size() - 1:
			var t: float = clampf(dist / maxf(seg_lens[i], 0.001), 0.0, 1.0)
			return path[i].lerp(path[i + 1], t)
		dist -= seg_lens[i]
	return path[path.size() - 1]

func _draw_node(n) -> void:
	var p: Vector2 = n.pos
	var r := node_radius(n)
	var ink := Config.C_INK
	if n.id == selected_node or n.id == hover_node:
		draw_circle(p, r + 9.0, Color(Config.C_INK, 0.08))
	match n.kind:
		K.INDUSTRY:
			var rect := Rect2(p - Vector2(r, r), Vector2(r, r) * 2)
			draw_rect(rect, ink)
			# Sawtooth factory roof.
			var x0 := p.x - r * 0.6
			var w := r * 1.2
			var yb := p.y + r * 0.5
			var ym := p.y
			var yt := p.y - r * 0.45
			var roof := PackedVector2Array([Vector2(x0, yb), Vector2(x0, ym)])
			for i in 3:
				var xi := x0 + w * (i + 1) / 3.0
				roof.append(Vector2(xi, yt))
				if i < 2:
					roof.append(Vector2(xi, ym))
			roof.append(Vector2(x0 + w, yb))
			draw_colored_polygon(roof, Config.C_LAND)
		K.HOUSING:
			draw_circle(p, r, Color.WHITE)
			draw_arc(p, r - 1.5, 0, TAU, 32, ink, 3.0, true)
			var hs := r * 0.45
			var house := PackedVector2Array([p + Vector2(-hs, hs * 0.9), p + Vector2(-hs, 0), p + Vector2(0, -hs), p + Vector2(hs, 0), p + Vector2(hs, hs * 0.9)])
			draw_colored_polygon(house, ink)
			if n.rooftop_pv > 0.0:
				draw_rect(Rect2(p + Vector2(-hs * 0.7, -hs * 0.15), Vector2(hs * 1.4, hs * 0.35)), Config.C_SOLAR)
		K.COAL:
			var body := Rect2(p - Vector2(r, r * 0.7), Vector2(r * 2, r * 1.5))
			draw_rect(body, Color("5b4a40"))
			draw_rect(Rect2(p + Vector2(r * 0.25, -r * 1.35), Vector2(r * 0.45, r * 0.75)), Color("5b4a40"))
			var share: float = n.produced / maxf(0.01, n.available)
			for i in 3:
				var t := fposmod(time * 0.5 + i / 3.0, 1.0)
				var sp := p + Vector2(r * 0.48 + t * 9.0, -r * 1.5 - t * 18.0)
				draw_circle(sp, 3.0 + t * 4.0, Color(0.45, 0.42, 0.4, (1.0 - t) * 0.55 * share))
		K.WIND:
			draw_line(p, p + Vector2(0, r + 2), ink, 2.0)
			draw_circle(p, 3.0, ink)
			var spin: float = time * (0.6 + 7.0 * sim.wind() * sim.wind_mult)
			for i in 3:
				var a: float = spin + i * TAU / 3.0
				draw_line(p, p + Vector2(cos(a), sin(a)) * (r + 3), Config.C_WIND, 3.0, true)
			draw_circle(p, 2.0, Color.WHITE)
		K.SOLAR:
			var sun: float = sim.sun()
			var col := Color("9aa0a6").lerp(Config.C_SOLAR, clampf(sun * 1.5, 0.0, 1.0))
			var dia := PackedVector2Array([p + Vector2(0, -r), p + Vector2(r, 0), p + Vector2(0, r), p + Vector2(-r, 0)])
			draw_colored_polygon(dia, col)
			draw_line(p + Vector2(-r * 0.5, -r * 0.5), p + Vector2(r * 0.5, r * 0.5), Color(1, 1, 1, 0.7), 1.2)
			draw_line(p + Vector2(-r * 0.5, r * 0.5), p + Vector2(r * 0.5, -r * 0.5), Color(1, 1, 1, 0.7), 1.2)
		K.BATTERY:
			var box := Rect2(p - Vector2(r * 0.7, r), Vector2(r * 1.4, r * 2))
			draw_rect(box, Color.WHITE)
			var level: float = n.stored / Config.BATTERY_CAPACITY
			draw_rect(Rect2(box.position + Vector2(0, box.size.y * (1.0 - level)), Vector2(box.size.x, box.size.y * level)), Config.C_STORAGE)
			draw_rect(box, Config.C_STORAGE, false, 2.0)
			draw_rect(Rect2(p + Vector2(-r * 0.3, -r - 3), Vector2(r * 0.6, 3)), Config.C_STORAGE)
		K.HUB:
			draw_circle(p, r, Color.WHITE)
			draw_arc(p, r - 1, 0, TAU, 24, ink, 2.0, true)
			draw_circle(p, 2.0, ink)

	# Curtailed renewables: grey dashed ring.
	if n.curtailed > 0.2 and n.curtailed > n.available * 0.2:
		for i in 8:
			var a0 := i * TAU / 8.0 + time * 0.4
			draw_arc(p, r + 6, a0, a0 + TAU / 16.0, 4, Color(Config.C_INK_SOFT, 0.7), 2.0, true)

	# Supply ring: inner arc = share of demand delivered (or plant output),
	# outer red arc = blackout timer that fills while the area is short.
	if n.is_consumer():
		var ratio: float = n.served_ratio()
		var ok := ratio >= Config.SERVED_RATIO
		var col := Config.C_GREEN if ok else Config.C_SOLAR.lerp(Config.C_DANGER, clampf((1.0 - ratio) * 2.0, 0.0, 1.0))
		draw_arc(p, r + 6, 0, TAU, 40, Color(Config.C_INK_SOFT if ok else Config.C_DANGER, 0.15), 4.0, true)
		draw_arc(p, r + 6, -PI / 2, -PI / 2 + TAU * ratio, 40, col, 4.0, true)
		if n.pressure > 0.005:
			var blink := 0.75 + 0.25 * sin(time * 6.0)
			draw_arc(p, r + 11, -PI / 2, -PI / 2 + TAU * n.pressure, 40, Color(Config.C_DANGER, blink), 2.5, true)
	elif n.kind == K.COAL and n.available > 0.0:
		var share: float = clampf(n.produced / n.available, 0.0, 1.0)
		draw_arc(p, r + 7, 0, TAU, 40, Color(Config.C_COAL, 0.2), 4.0, true)
		draw_arc(p, r + 7, -PI / 2, -PI / 2 + TAU * share, 40, Config.C_COAL, 4.0, true)

## [number text, number color, second line, second line color]
func _label_lines(n) -> Array:
	match n.kind:
		K.INDUSTRY, K.HOUSING:
			var ok: bool = n.served_ratio() >= Config.SERVED_RATIO
			return ["%.1f / %.1f GW" % [n.delivered, n.demand], Color("1f8a5f") if ok else Config.C_DANGER, n.name, Config.C_INK_SOFT]
		K.COAL:
			return ["%.1f / %.0f GW" % [n.produced, n.available], Color("6e5545"), n.name, Config.C_INK_SOFT]
		K.WIND, K.SOLAR:
			var sub := ""
			if n.curtailed > 0.1:
				sub = "+%.1f abgeregelt" % n.curtailed
			elif n.kind == K.SOLAR and sim.sun() <= 0.0:
				sub = "Nacht"
			return ["%.1f GW" % n.produced, Color("1f8a5f"), sub, Config.C_INK_SOFT]
		K.BATTERY:
			return ["%.0f / %.0f GWh" % [n.stored, Config.BATTERY_CAPACITY], Color("6a52b3"), "", Config.C_INK_SOFT]
	return []

func _draw_label(n) -> void:
	# Calm by default: names and rings only. Numbers appear where there is a
	# problem (area short, power curtailed), on hover, or in the Tab view.
	var detail: bool = show_all_numbers or n.id == hover_node
	var lines := _label_lines(n)
	if lines.is_empty():
		return
	var number: String = lines[0]
	match n.kind:
		K.WIND, K.SOLAR, K.BATTERY:
			if not (detail or n.curtailed > 0.1):
				return
		K.INDUSTRY, K.HOUSING:
			if not detail and n.served_ratio() >= Config.SERVED_RATIO:
				number = ""
		K.COAL:
			if not detail:
				number = ""
	var rows := []
	if number != "":
		rows.append([number, 12, lines[1]])
	if lines[2] != "":
		rows.append([lines[2], 11, lines[3]])
	var r := node_radius(n) + 6.0
	for k in rows.size():
		var text: String = rows[k][0]
		var w := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, rows[k][1]).x
		var pos: Vector2
		match n.label_side:
			"left":
				pos = n.pos + Vector2(-w - r - 8, 4 + (k - (rows.size() - 1) * 0.5) * 14)
			"right":
				pos = n.pos + Vector2(r + 8, 4 + (k - (rows.size() - 1) * 0.5) * 14)
			_:
				pos = n.pos + Vector2(-w / 2.0, r + 15 + k * 13)
		_text(pos, text, rows[k][1], rows[k][2])

func _text(pos: Vector2, text: String, size: int, col: Color) -> void:
	draw_string_outline(font, pos, text, HORIZONTAL_ALIGNMENT_LEFT, -1, size, 5, Color(Config.C_LAND, 0.92))
	draw_string(font, pos, text, HORIZONTAL_ALIGNMENT_LEFT, -1, size, col)

func _draw_pill(center: Vector2, text: String, border: Color, text_col: Color) -> void:
	var size := 11
	var w := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x
	var rect := Rect2(center - Vector2(w / 2.0 + 7, 9), Vector2(w + 14, 18))
	draw_style_box(_pill_box(border), rect)
	draw_string(font, Vector2(rect.position.x + 7, center.y + 4), text, HORIZONTAL_ALIGNMENT_LEFT, -1, size, text_col)

var _pill_cache := {}
func _pill_box(border: Color) -> StyleBoxFlat:
	var key := border.to_html()
	if not _pill_cache.has(key):
		var sb := StyleBoxFlat.new()
		sb.bg_color = Color.WHITE
		sb.border_color = border
		sb.set_border_width_all(1)
		sb.set_corner_radius_all(9)
		sb.anti_aliasing = true
		_pill_cache[key] = sb
	return _pill_cache[key]

func _draw_line_pills() -> void:
	for line in sim.lines.values():
		var full: bool = line.load_ratio() >= 0.97
		if not (show_all_numbers or full or line.id == info_line):
			continue
		var path: PackedVector2Array = drawn_paths[line.id]
		var seg_lens: Array = []
		var total := 0.0
		for i in path.size() - 1:
			var l := path[i].distance_to(path[i + 1])
			seg_lens.append(l)
			total += l
		# Short lines in dense areas would cover their own nodes.
		if total < 60.0 and not (full or line.id == info_line):
			continue
		var mid := _point_along(path, seg_lens, total * 0.5)
		var text := "%.1f / %.1f GW" % [absf(line.flow), line.capacity]
		_draw_pill(mid, text, Config.C_DANGER if full else Config.C_INK, Config.C_DANGER if full else Config.C_INK)

func _draw_upcoming() -> void:
	var soon: Dictionary = sim.upcoming()
	if soon.is_empty():
		return
	var p: Vector2 = soon.pos
	var pulse := 0.5 + 0.5 * sin(time * 3.0)
	for i in 12:
		var a0 := i * TAU / 12.0 + time * 0.3
		draw_arc(p, 15, a0, a0 + TAU / 24.0, 4, Color(Config.C_INK_SOFT, 0.55 + 0.4 * pulse), 2.0, true)
	var kind_text := "Industrie" if soon.kind == K.INDUSTRY else "Wohnen"
	_text(p + Vector2(22, -2), soon.name, 12, Config.C_INK)
	_text(p + Vector2(22, 12), "%s %.1f GW · in %d h" % [kind_text, soon.demand * sim.growth(), ceili(soon.hours)], 11, Config.C_INK_SOFT)

func _draw_previews() -> void:
	if drag_from != -1 and sim.nodes.has(drag_from):
		var path: PackedVector2Array = drag_preview.get("path", PackedVector2Array([sim.nodes[drag_from].pos, drag_pos]))
		if drag_preview.get("reason", "") == "Ziel wählen":
			path = Geo.route(sim.nodes[drag_from].pos, drag_pos).path
		var ok: bool = drag_preview.get("ok", false)
		var col := Color(Config.C_INK, 0.55) if ok else Color(Config.C_DANGER, 0.6)
		draw_polyline(path, col, 6.0, true)
		var text := _line_preview_text(drag_preview)
		_draw_tag(drag_pos + Vector2(14, -10), text, ok)
	if place_kind != -1 and not place_preview.is_empty():
		var ok2: bool = place_preview.get("ok", false)
		draw_circle(place_pos, 12, Color(Config.C_INK if ok2 else Config.C_DANGER, 0.25))
		var text2: String
		if place_kind == K.WIND or place_kind == K.SOLAR:
			text2 = "Ertrag %d %%" % roundi(place_preview.get("factor", 1.0) * 100)
		else:
			text2 = Config.KIND_NAMES[place_kind]
		if place_preview.get("cost", 0.0) > 0.0:
			text2 += " · %.0f Mio €" % place_preview.cost
		if not ok2:
			text2 = place_preview.get("reason", "")
		_draw_tag(place_pos + Vector2(16, -12), text2, ok2)

func _line_preview_text(p: Dictionary) -> String:
	var reason: String = p.get("reason", "")
	if reason != "" and reason != "Ziel wählen":
		return reason
	var cap: float = p.get("capacity", 0.0)
	var t := "%d km · %.1f GW nutzbar" % [roundi(p.get("km", 0.0)), cap]
	var loss: float = 1.0 - p.get("efficiency", 1.0)
	if loss > 0.01:
		t += " (−%d %% Verlust)" % roundi(loss * 100)
	if p.get("cost", 0.0) > 0.0:
		t += " · %.0f Mio €" % p.cost
	if reason == "Ziel wählen":
		t = "Ziehen bis zu einem Punkt"
	return t

func _draw_tag(pos: Vector2, text: String, ok: bool) -> void:
	var size := 12
	var w := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x
	if pos.x + w + 12 > 1020:
		pos.x -= w + 44
	var rect := Rect2(pos - Vector2(6, 14), Vector2(w + 12, 20))
	draw_rect(rect, Color(1, 1, 1, 0.94))
	draw_rect(rect, Config.C_INK if ok else Config.C_DANGER, false, 1.0)
	draw_string(font, pos, text, HORIZONTAL_ALIGNMENT_LEFT, -1, size, Config.C_INK if ok else Config.C_DANGER)

func _draw_pulses() -> void:
	for p in pulses:
		var t: float = p.t / 2.4
		for i in 2:
			var tt := fposmod(t * 2.0 + i * 0.5, 1.0)
			draw_arc(p.pos, 10 + tt * 40, 0, TAU, 40, Color(Config.C_INK, (1.0 - tt) * 0.5 * (1.0 - t)), 2.0, true)

# --- Hit tests -------------------------------------------------------------------

func node_at(pos: Vector2) -> int:
	var best := -1
	var best_d := INF
	for n in sim.nodes.values():
		var d: float = n.pos.distance_to(pos)
		if d <= node_radius(n) + 7.0 and d < best_d:
			best_d = d
			best = n.id
	return best

func line_at(pos: Vector2) -> int:
	var best := -1
	var best_d := 7.0
	for id in drawn_paths:
		var path: PackedVector2Array = drawn_paths[id]
		for i in path.size() - 1:
			var c := Geometry2D.get_closest_point_to_segment(pos, path[i], path[i + 1])
			var d := c.distance_to(pos)
			if d < best_d:
				best_d = d
				best = id
	return best
