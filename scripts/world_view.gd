## Draws the map board, the grid and the animated power flow. Reads the sim only.
## Look: the flat game map on a rounded board, with wooden board-game pieces,
## sticks (small lines), black cables (HVDC) and glass beads for the flow.
extends Node2D

const Config := preload("res://scripts/config.gd")
const Fonts := preload("res://scripts/ui/fonts.gd")
const Geo := preload("res://scripts/geo.gd")
const Background := preload("res://scripts/background.gd")
const K := Config.Kind

const FULL_LOAD := 0.97
const W_SMALL := 5.5
const W_BIG := 9.0
const PLATE_H := 18.0
const BADGE_H := 20.0
const ROW_GAP := 3.0
## Labels are re-laid out a few times per second, not every frame: numbers
## change all the time, but labels should not jitter.
const LAYOUT_EVERY := 0.2
## Night tint over the board at full night (pieces and labels stay untinted).
const NIGHT_TINT := 0.36
## Wind park rotors: radians per second at an average breeze.
const ROTOR_SPEED := 4.5
const STREAKS := 16
## And at most every few frames: on a slow machine (web) a frame can take
## longer than LAYOUT_EVERY, and the layout must not then run every frame.
const LAYOUT_MIN_FRAMES := 6

var sim
var time := 0.0
## The layer being drawn into. Play-test 2 ("hangs about every 10 minutes"):
## the browser build created ~40 000 GL buffers a second because the whole
## map (sea, zones, mountains, every line and piece) was rebuilt each frame,
## until WebGL's object table overflowed ("Invalid array length" in
## glGenBuffers). The map is now split into layers: still ones redraw only
## when what they show changes, the per-frame ones use cheap primitives and
## pictures (no polygons).
var _c: CanvasItem
var _layers := {}
var _net_sig := ""
var _zone_sig := -2
var _dot_tex: Texture2D
var font: Font

# Set by main.gd for previews and highlights.
var hover_node := -1
var hover_line := -1
## The hovered line would be upgraded on click (green), not demolished (red).
var hover_upgrade := false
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
## Lit up from the statistics window (hover over a row).
var focus_line := -1
var focus_node := -1
## Tab toggles numbers on every line.
var show_all_numbers := false

var pulses: Array = [] # { pos, t }
## line id -> path with the parallel offset applied (also used for hit tests)
var drawn_paths := {}
## line id -> bounding box of its drawn path, so label placement can skip
## lines far away without testing every segment.
var _path_boxes := {}
## Which lines drawn_paths was built for. Grouping shared stretches compares
## every segment with every other one (O(n²)); it only runs when this changes,
## not every frame (play-testing: the game slowed to a crawl by day 2-3 in
## the browser as the grid grew).
var _paths_key := 0

var _f_plate: Font
var _f_num: Font
var _f_sub: Font

var _board_poly: PackedVector2Array
var _board_box: StyleBoxFlat
var _outline: PackedVector2Array
var _seas: Array # polygons clipped to the board
var _mountains: Array # { polys, center }
var _rivers: Array
var _zones: Array
var _zone_polys: Array # per zone: per ring: Array of clipped polygons
var _shape_cache := {}
var _boxes := {}

var _layout: Array = []
var _layout_age := 99.0
var _layout_frames := 99
var _layout_sig := ""
var _layout_side := {} # item key -> side used last time (keeps labels still)

# Weather, eased like the background (Background.EASE_SECONDS) so nothing jumps.
var _light := 1.0
var _wind := 0.5
var _eased_sim = null
var _rotor := 0.0
var _rng := RandomNumberGenerator.new()
# Wind streaks drifting over the board; fixed pool, no allocation per frame.
var _streak_pos := PackedVector2Array()
var _streak_age := PackedFloat32Array()
var _streak_life := PackedFloat32Array()

func _ready() -> void:
	texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	font = Fonts.body(700)
	_f_plate = Fonts.heading(600, 14)
	_f_num = Fonts.body(800)
	_f_sub = Fonts.body(700)
	_board_poly = _rounded_rect(Config.BOARD, Config.BOARD_RADIUS)
	_board_box = StyleBoxFlat.new()
	_board_box.bg_color = Config.C_BOARD
	_board_box.set_corner_radius_all(int(Config.BOARD_RADIUS))
	_board_box.shadow_color = Color(0.05, 0.04, 0.03, 0.5)
	_board_box.shadow_size = 22
	_board_box.shadow_offset = Vector2(0, 10)
	_board_box.anti_aliasing = true
	_outline = Geo.outline()
	_seas = []
	for sea in Geo.seas():
		_seas.append_array(_clip(sea))
	_mountains = []
	for m in Geo.mountains():
		_mountains.append({ "polys": _clip(m.poly), "center": _centroid(m.poly) })
	_rivers = Geo.rivers()
	_zones = Geo.zones()
	_zone_polys = []
	for z in _zones:
		var rings := []
		for i in 3:
			rings.append(_clip(_circle(z.center, z.radius * (1.0 - i * 0.22), 40)))
		_zone_polys.append(rings)
	_make_layers()
	_rng.seed = 11
	_streak_pos.resize(STREAKS)
	_streak_age.resize(STREAKS)
	_streak_life.resize(STREAKS)
	for i in STREAKS:
		_spawn_streak(i)
		_streak_age[i] = _rng.randf() * _streak_life[i]

func _process(delta: float) -> void:
	time += delta
	_bead_dt += delta
	_layout_age += delta
	_update_weather(delta)
	_layout_frames += 1
	for p in pulses:
		p.t += delta
	pulses = pulses.filter(func(p): return p.t < 2.4)
	_refresh_layers()

func _update_weather(delta: float) -> void:
	if sim == null:
		return
	var light := Background.game_daylight(sim.hour_of_day())
	var wind: float = sim.wind()
	if sim != _eased_sim:
		_eased_sim = sim
		_light = light
		_wind = wind
	else:
		var k := 1.0 - exp(-delta / Background.EASE_SECONDS)
		_light = lerpf(_light, light, k)
		_wind = lerpf(_wind, wind, k)
	_rotor = fposmod(_rotor + delta * ROTOR_SPEED * Background.rotor_speed(_wind), TAU * 100.0)
	if _streak_age.size() < STREAKS:
		return # not set up yet (_ready not run, e.g. in tests)
	var v := _streak_velocity()
	for i in STREAKS:
		_streak_age[i] += delta
		_streak_pos[i] += v * delta
		if _streak_age[i] >= _streak_life[i]:
			_spawn_streak(i)

## 1 = day, 0 = night, eased. Public for tests.
func daylight() -> float:
	return _light

func _streak_velocity() -> Vector2:
	# Westerly wind, a little downhill on the map.
	return Vector2(1.0, 0.12) * (20.0 + 120.0 * _wind)

func _spawn_streak(i: int) -> void:
	var area := Config.BOARD.grow(-60.0)
	_streak_pos[i] = area.position + Vector2(_rng.randf() * area.size.x * 0.8, _rng.randf() * area.size.y)
	_streak_age[i] = 0.0
	_streak_life[i] = _rng.randf_range(2.2, 4.2)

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

## Radius of the ring of supply pips around consumers and coal plants.
func ring_radius(n) -> float:
	return node_radius(n) + 7.0

## Light disc behind the pips. 0 for pieces without a ring.
func halo_radius(n) -> float:
	if n.is_consumer() or n.kind == K.COAL:
		return ring_radius(n) + 4.0
	return 0.0

## Everything a node draws (rings, timer, piece depth). Labels keep out of it.
func node_extent(n) -> float:
	if n.is_consumer():
		return halo_radius(n) + 1.0 + (9.0 if n.pressure > 0.005 else 0.0)
	match n.kind:
		K.COAL: return halo_radius(n) + 2.0
		K.HUB: return 9.0
	return node_radius(n) + 7.0

# --- Geometry helpers ------------------------------------------------------------

func _rounded_rect(r: Rect2, radius: float) -> PackedVector2Array:
	var out := PackedVector2Array()
	var corners := [
		[r.position + Vector2(r.size.x - radius, radius), -PI / 2],
		[r.end - Vector2(radius, radius), 0.0],
		[Vector2(r.position.x + radius, r.end.y - radius), PI / 2],
		[r.position + Vector2(radius, radius), PI],
	]
	for c in corners:
		for k in 7:
			var a: float = c[1] + k * (PI / 2) / 6.0
			out.append(c[0] + Vector2(cos(a), sin(a)) * radius)
	return out

func _circle(c: Vector2, r: float, n := 28) -> PackedVector2Array:
	var out := PackedVector2Array()
	for k in n:
		var a := k * TAU / n
		out.append(c + Vector2(cos(a), sin(a)) * r)
	return out

## Parts of a polygon that lie on the board (seas and zones reach past it).
func _clip(poly: PackedVector2Array) -> Array:
	return Geometry2D.intersect_polygons(poly, _board_poly)

func _centroid(poly: PackedVector2Array) -> Vector2:
	var c := Vector2.ZERO
	for p in poly:
		c += p
	return c / max(1, poly.size())

func _closed(poly: PackedVector2Array) -> PackedVector2Array:
	var c := poly.duplicate()
	c.append(poly[0])
	return c

func _seg_lens(path: PackedVector2Array) -> Array:
	var out := []
	for i in path.size() - 1:
		out.append(path[i].distance_to(path[i + 1]))
	return out

func _point_along(path: PackedVector2Array, seg_lens: Array, dist: float) -> Vector2:
	for i in seg_lens.size():
		if dist <= seg_lens[i] or i == seg_lens.size() - 1:
			var t: float = clampf(dist / maxf(seg_lens[i], 0.001), 0.0, 1.0)
			return path[i].lerp(path[i + 1], t)
		dist -= seg_lens[i]
	return path[path.size() - 1]

# --- Drawing ------------------------------------------------------------------

func _init() -> void:
	_c = self

## Bottom to top. "pulse" holds the red rims of full lines; it is drawn with
## the grid but blinks through its opacity, so blinking costs no redraw.
const LAYERS := ["board", "night", "dusk", "streaks", "pulse", "under", "beads", "over", "anim"]

func _make_layers() -> void:
	for key in LAYERS:
		var layer := Node2D.new()
		layer.name = key.capitalize()
		add_child(layer)
		layer.draw.connect(_draw_layer.bind(key, layer))
		_layers[key] = layer

func _draw_layer(key: String, layer: CanvasItem) -> void:
	_c = layer
	match key:
		"board":
			_draw_board()
		"night", "dusk":
			# White; the colour and strength come from the layer's modulate.
			_c.draw_colored_polygon(_board_poly, Color.WHITE)
		"streaks":
			if sim != null:
				_draw_streaks()
		"pulse":
			if sim != null:
				_draw_full_rims()
		"under":
			if sim != null:
				for n in sim.nodes.values():
					_draw_ring(n)
				_draw_lines()
		"beads":
			if sim != null:
				_ensure_paths()
				for line in sim.lines.values():
					_draw_flow_beads(line, drawn_paths[line.id])
				# Beads advance by the time since the last draw, once per frame.
				_bead_dt = 0.0
				if _bead_tracks.size() > sim.lines.size():
					for id in _bead_tracks.keys():
						if not sim.lines.has(id):
							_bead_tracks.erase(id)
		"over":
			if sim != null:
				for n in sim.nodes.values():
					_draw_node(n)
				var sig := _signature()
				if layout_due(sig):
					_layout = _make_layout()
					_layout_age = 0.0
					_layout_frames = 0
					_layout_sig = sig
				_draw_layout()
			_c.draw_polyline(_closed(_board_poly), Color(1, 1, 1, 0.18), 1.0, true)
		"anim":
			if sim != null:
				_draw_animated()
	_c = self

## Per frame: only the moving layers; the grid when the sim or the
## selection changed; the board when the zone highlight changed.
func _refresh_layers() -> void:
	if _layers.is_empty():
		return
	var night := 1.0 - _light if sim != null else 0.0
	_layers.night.modulate = Color(Config.C_NIGHT, night * NIGHT_TINT)
	var dusk := 1.0 - absf(_light * 2.0 - 1.0) if sim != null else 0.0
	_layers.dusk.modulate = Color(0.95, 0.55, 0.25, dusk * 0.08 if dusk > 0.02 else 0.0)
	_layers.pulse.modulate.a = 0.7 + 0.3 * sin(time * 5.0)
	if show_zone_kind != _zone_sig:
		_zone_sig = show_zone_kind
		_layers.board.queue_redraw()
	var sig := net_signature()
	# Labels also follow the numbers a few times a second while time runs.
	if sig != _net_sig:
		_net_sig = sig
		_layers.pulse.queue_redraw()
		_layers.under.queue_redraw()
		_layers.over.queue_redraw()
	_layers.streaks.queue_redraw()
	_layers.beads.queue_redraw()
	_layers.anim.queue_redraw()

## Everything the grid layers show. Public for tests.
func net_signature() -> String:
	if sim == null:
		return "none"
	# str() of an array, not a format string: a bool under "%d" fails, and
	# a failed format gives the same text every time, so the grid never
	# redrew (lines built after the start were missing, only beads showed).
	return str([sim.get_instance_id(), sim.revision, sim.lines.size(), sim.nodes.size(), sim._next_id,
		hover_node, hover_line, hover_upgrade, selected_node, info_line, focus_node, focus_line,
		show_all_numbers, drag_from, place_kind, show_zone_kind, sim.upcoming().get("name", "")])

## Moving parts, every frame: rotors, smoke, glints, highlights, previews.
## Only lines without antialiasing and pictures here: both are cheap
## primitives, while circles, arcs and antialiased lines are polygons that
## cost GL buffers each frame.
func _draw_animated() -> void:
	for n in sim.nodes.values():
		match n.kind:
			K.WIND:
				var r := node_radius(n)
				var spin: float = _rotor * (0.85 + 0.3 * fposmod(n.id * 0.618, 1.0)) + n.id * 1.3
				var c: Vector2 = n.pos + Vector2(0, -2)
				for i in 3:
					var a: float = spin + i * TAU / 3.0
					_c.draw_line(c, c + Vector2(cos(a), sin(a)) * r * 0.72, Config.C_BLADE, 2.0)
				_dot(c, 1.9, Config.C_BLADE)
			K.COAL:
				var r2 := node_radius(n)
				var share: float = clampf(n.produced / n.available, 0.0, 1.0) if n.available > 0.0 else 0.0
				if share > 0.0:
					for i in 3:
						var t := fposmod(time * 0.5 + i / 3.0, 1.0)
						var sp: Vector2 = n.pos + Vector2(r2 * 0.4 + t * 9.0, -r2 * 1.3 - t * 18.0)
						_dot(sp, 3.0 + t * 4.0, Color(0.45, 0.42, 0.4, (1.0 - t) * 0.5 * share))
			K.SOLAR:
				var sun: float = clampf(sim.sun() * 1.5, 0.0, 1.0)
				var ph := fposmod(time * 0.3 + n.id * 0.37, 1.0)
				if sun > 0.05 and ph < 0.3:
					var rr := node_radius(n) * 1.05
					var c3: Vector2 = n.pos + Vector2(0, -2)
					var x := lerpf(-rr * 0.75, rr * 0.75, ph / 0.3)
					var a3 := sin(PI * ph / 0.3) * 0.8 * sun
					_c.draw_line(c3 + Vector2(x - rr * 0.22, rr * 0.6), c3 + Vector2(x + rr * 0.22, -rr * 0.6), Color(1, 1, 1, a3), 2.5)
		if n.id == focus_node:
			var pulse := 0.5 + 0.5 * sin(time * 6.0)
			_c.draw_arc(n.pos, node_extent(n) + 6.0 + 3.0 * pulse, 0.0, TAU, 40, Config.C_AMBER, 3.0, true)
	if focus_line != -1 and drawn_paths.has(focus_line) and sim.lines.has(focus_line):
		var pulse2 := 0.5 + 0.5 * sin(time * 6.0)
		var w := W_BIG if sim.lines[focus_line].size == Config.LineSize.BIG else W_SMALL
		_c.draw_polyline(drawn_paths[focus_line], Color(Config.C_AMBER, 0.2 + 0.25 * pulse2), w + 12.0, true)
	_draw_upcoming()
	_draw_previews()
	_draw_pulses()

## A soft round dot as a picture (no polygon per frame).
func _dot(p: Vector2, r: float, col: Color) -> void:
	if _dot_tex == null:
		_dot_tex = bead_texture_plain()
	_c.draw_texture_rect(_dot_tex, Rect2(p - Vector2(r, r), Vector2(r, r) * 2.0), false, col)

static func bead_texture_plain() -> ImageTexture:
	var size := 32
	var img := Image.create_empty(size, size, true, Image.FORMAT_RGBA8)
	for y in size:
		for x in size:
			var d := Vector2(x + 0.5, y + 0.5).distance_to(Vector2(16, 16))
			img.set_pixel(x, y, Color(1, 1, 1, clampf(16.0 - d + 0.5, 0.0, 1.0)))
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _draw_board() -> void:
	_c.draw_style_box(_board_box, Config.BOARD)
	for sea in _seas:
		_c.draw_colored_polygon(sea, Config.C_SEA)
	for i in _zones.size():
		var z: Dictionary = _zones[i]
		var strong: bool = show_zone_kind == z.kind
		var col: Color = Config.C_WIND if z.kind == K.WIND else Config.C_SOLAR
		for ring in _zone_polys[i]:
			for poly in ring:
				_c.draw_colored_polygon(poly, Color(col, 0.16 if strong else 0.07))
	_c.draw_colored_polygon(_outline, Config.C_LAND)
	# Re-tint zones on land (the land polygon covers them).
	for i in _zones.size():
		var z: Dictionary = _zones[i]
		if z.get("offshore", false):
			continue
		var strong2: bool = show_zone_kind == z.kind
		var col2: Color = Config.C_WIND if z.kind == K.WIND else Config.C_SOLAR
		for ring in _zone_polys[i]:
			for poly in ring:
				_c.draw_colored_polygon(poly, Color(col2, 0.15 if strong2 else 0.06))
	for r in _rivers:
		_c.draw_polyline(r, Color("a9c7d6"), 2.0, true)
	for m in _mountains:
		for poly in m.polys:
			_c.draw_colored_polygon(poly, Config.C_MOUNTAIN)
		for dx in [-10.0, 0.0, 10.0]:
			var base: Vector2 = m.center + Vector2(dx, 3)
			if Config.BOARD.has_point(base):
				_c.draw_polyline(PackedVector2Array([base + Vector2(-4, 0), base + Vector2(0, -6), base + Vector2(4, 0)]), Color("b4a993"), 1.5, true)
	_c.draw_polyline(_closed(_outline), Config.C_BORDER, 2.0, true)

## Light streaks drifting with the wind: more and faster when it blows, none
## in a calm. Under lines and pieces, so they never hide the game.
func _draw_streaks() -> void:
	var active := float(STREAKS) * smoothstep(0.12, 0.85, _wind)
	if active <= 0.0:
		return
	var v := _streak_velocity()
	var d := v.normalized()
	var length := 24.0 + 36.0 * _wind
	# Pencil strokes by day, pale ones at night; straight and tapered, so they
	# do not look like the (blue, winding) rivers.
	var col := Config.C_INK_SOFT.lerp(Color("e4ecf2"), 1.0 - _light)
	for i in STREAKS:
		var p0 := _streak_pos[i]
		var tip := p0 + d * length
		# Fade out before the board edge instead of popping off it.
		var edge := minf(Config.BOARD.end.x - 24.0 - tip.x, Config.BOARD.end.y - 24.0 - tip.y)
		var fade := clampf(active - i, 0.0, 1.0) * sin(PI * _streak_age[i] / _streak_life[i]) * clampf(edge / 40.0, 0.0, 1.0)
		if fade <= 0.01:
			continue
		for k in 3:
			_c.draw_line(p0 + d * length * k / 3.0, p0 + d * length * (k + 1) / 3.0, Color(col, (0.15 + 0.25 * k) * fade), 1.0 + 0.4 * k)

# --- Lines and flow ---------------------------------------------------------------

## Line paths as drawn. Lines whose routes run along the same stretch (also
## lines between different places, e.g. two parks feeding Hamburg over the same
## corner) are drawn side by side like metro lines, so every line, and which
## one is full, stays visible. Public so tests can check the layout.
##
## Slot order inside a bundle (play-testing: a line from the north-west and one
## from the south-west merged toward Hannover and crossed in an X): a line that
## leaves the bundle toward the +normal side gets a +normal slot, like on a
## metro map. Lines that leave further inside the bundle sit further out, so
## they never cut across a line that goes on. The order only depends on the
## geometry and the line ids, so it is the same every frame.
func compute_paths() -> void:
	drawn_paths.clear()
	_path_boxes.clear()
	_paths_key = _lines_key()
	# 1) All non-empty segments: [line_id, index in clean path, a, b].
	var clean := {}
	var segs: Array = []
	for line in sim.lines.values():
		var path := PackedVector2Array()
		for p in line.path:
			if path.is_empty() or path[path.size() - 1].distance_to(p) > 0.5:
				path.append(p)
		clean[line.id] = path
		for i in path.size() - 1:
			segs.append([line.id, i, path[i], path[i + 1]])
	# 2) Group overlapping collinear segments of different lines (union-find).
	var parent: Array = range(segs.size())
	for i in segs.size():
		for j in range(i + 1, segs.size()):
			if segs[i][0] != segs[j][0] and _segs_overlap(segs[i], segs[j]):
				var ri := _find_root(parent, i)
				var rj := _find_root(parent, j)
				if ri != rj:
					parent[rj] = ri
	var groups := {}
	for i in segs.size():
		var r := _find_root(parent, i)
		if not groups.has(r):
			groups[r] = []
		groups[r].append(i)
	# 3) Slots inside each group, measured along one shared normal.
	var offsets := {} # line_id -> Array of per-segment offsets
	for id in clean:
		var arr := []
		arr.resize(maxi(0, clean[id].size() - 1))
		arr.fill(0.0)
		offsets[id] = arr
	for r in groups:
		var members: Array = groups[r]
		if members.size() < 2:
			continue
		var ref_dir: Vector2 = (segs[members[0]][3] - segs[members[0]][2]).normalized()
		var keys := _bundle_keys(members, segs, clean, ref_dir)
		var ids: Array = keys.keys()
		ids.sort_custom(func(x, y): return keys[x] < keys[y] or (keys[x] == keys[y] and x < y))
		for m in members:
			var dir: Vector2 = (segs[m][3] - segs[m][2]).normalized()
			var flip := 1.0 if dir.dot(ref_dir) > 0.0 else -1.0
			var slot := ids.find(segs[m][0])
			offsets[segs[m][0]][segs[m][1]] = (slot - (ids.size() - 1) / 2.0) * LINE_GAP * flip
	for id in clean:
		var drawn := _offset_segments(clean[id], offsets[id], _fan_len(sim.lines[id].a), _fan_len(sim.lines[id].b))
		drawn_paths[id] = drawn
		var box := Rect2(drawn[0], Vector2.ZERO) if not drawn.is_empty() else Rect2()
		for p in drawn:
			box = box.expand(p)
		_path_boxes[id] = box

## Rebuilds drawn_paths only if a line was added, removed or rerouted.
func _ensure_paths() -> void:
	if _lines_key() != _paths_key or drawn_paths.size() != sim.lines.size():
		compute_paths()

## Changes whenever the set of lines or one of their routes changes.
func _lines_key() -> int:
	var parts := [sim.get_instance_id()]
	for line in sim.lines.values():
		parts.append(line.id)
		parts.append(hash(line.path))
	return hash(parts)

const LINE_GAP := 11.0

## Sort key per line of one bundle: higher key = slot further toward the
## +normal side (normal = ref_dir.orthogonal()). Each bundle end the line
## leaves at adds the side it turns to, weighted by how far inside the bundle
## it leaves (inner exits must sit outermost) and then by how sharply it turns.
## A line that ends or runs straight on adds 0.
static func _bundle_keys(members: Array, segs: Array, clean: Dictionary, u: Vector2) -> Dictionary:
	var nrm := u.orthogonal()
	var o: Vector2 = segs[members[0]][2]
	var lo := INF
	var hi := -INF
	var ends := {} # id -> [lo_t, lo_vertex, hi_t, hi_vertex, { seg index: true }]
	for m in members:
		var id: int = segs[m][0]
		var i: int = segs[m][1]
		if not ends.has(id):
			ends[id] = [INF, -1, -INF, -1, {}]
		var e: Array = ends[id]
		e[4][i] = true
		for k in 2:
			var t := u.dot(segs[m][2 + k] - o)
			lo = minf(lo, t)
			hi = maxf(hi, t)
			if t < e[0]:
				e[0] = t
				e[1] = i + k
			if t > e[2]:
				e[2] = t
				e[3] = i + k
	var keys := {}
	for id in ends:
		var e: Array = ends[id]
		var path: PackedVector2Array = clean[id]
		keys[id] = _exit_key(path, e[1], e[4], -u, nrm, e[0] - lo) + _exit_key(path, e[3], e[4], u, nrm, hi - e[2])
	return keys

## Where a line leaves a bundle at vertex v: signed by the side it turns to.
static func _exit_key(path: PackedVector2Array, v: int, own: Dictionary, outward: Vector2, nrm: Vector2, depth: float) -> float:
	var q := Vector2.INF
	if v > 0 and not own.has(v - 1):
		q = path[v - 1]
	elif v < path.size() - 1 and not own.has(v):
		q = path[v + 1]
	if q == Vector2.INF:
		return 0.0 # the line ends here
	var d := (q - path[v]).normalized()
	var turn := atan2(d.dot(nrm), d.dot(outward))
	if absf(turn) < 0.05:
		return 0.0
	# Depth in steps of 4 px outweighs the angle (at most PI < 4).
	return signf(turn) * (floorf(depth / 4.0) * 4.0 + absf(turn))

## How long before a node a shifted line end bends into the node's centre.
func _fan_len(node_id: int) -> float:
	var n = sim.nodes.get(node_id)
	return 14.0 if n == null else node_radius(n) + 6.0

static func _find_root(parent: Array, i: int) -> int:
	while parent[i] != i:
		parent[i] = parent[parent[i]]
		i = parent[i]
	return i

## Same direction (or opposite), on the same line, and sharing a stretch.
static func _segs_overlap(s1: Array, s2: Array) -> bool:
	var a: Vector2 = s1[2]
	var d1: Vector2 = s1[3] - s1[2]
	var d2: Vector2 = s2[3] - s2[2]
	var len1 := d1.length()
	if len1 < 1.0 or d2.length() < 1.0:
		return false
	var u := d1 / len1
	if absf(u.cross(d2.normalized())) > 0.02:
		return false
	if absf(u.cross(s2[2] - a)) > 2.5:
		return false
	var t0 := u.dot(s2[2] - a)
	var t1 := u.dot(s2[3] - a)
	var overlap := minf(len1, maxf(t0, t1)) - maxf(0.0, minf(t0, t1))
	return overlap > 8.0

## Shifts each segment sideways by its own offset and joins neighbours at the
## crossing of their shifted lines, so bends stay clean. A shifted end bends
## into the node centre over the last fan_a / fan_b pixels, so bundles fan into
## a city instead of stopping beside it.
static func _offset_segments(path: PackedVector2Array, offs: Array, fan_a := 0.0, fan_b := 0.0) -> PackedVector2Array:
	if path.size() < 2:
		return path
	var out := PackedVector2Array()
	var last := path.size() - 1
	for i in path.size():
		if i == 0 or i == last:
			var k := 0 if i == 0 else i - 1
			var off: float = offs[k]
			var seg := path[k + 1] - path[k]
			var shifted := path[i] + seg.normalized().orthogonal() * off
			var fan := minf(fan_a if i == 0 else fan_b, seg.length() * 0.4)
			if absf(off) < 0.5 or fan < 1.0:
				out.append(shifted)
				continue
			var inward := seg.normalized() * (fan if i == 0 else -fan)
			if i == 0:
				out.append(path[i])
				out.append(shifted + inward)
			else:
				out.append(shifted + inward)
				out.append(path[i])
			continue
		var n1 := (path[i] - path[i - 1]).normalized().orthogonal()
		var n2 := (path[i + 1] - path[i]).normalized().orthogonal()
		var o1: float = offs[i - 1]
		var o2: float = offs[i]
		var p1: Vector2 = path[i - 1] + n1 * o1
		var p2: Vector2 = path[i] + n2 * o2
		var hit = Geometry2D.line_intersects_line(p1, path[i] - path[i - 1], p2, path[i + 1] - path[i])
		# Nearly straight joins put the crossing far away: use the midpoint then.
		if hit == null or (hit as Vector2).distance_to(path[i]) > maxf(absf(o1), absf(o2)) * 4.0 + 1.0:
			hit = path[i] + (n1 * o1 + n2 * o2) / 2.0
		out.append(hit)
	return out

## compute_paths() compares every segment pair, so it only runs when the set of
## lines (or a route) changed, not every frame.
func _draw_lines() -> void:
	_ensure_paths()
	var shadow := Color(0.08, 0.05, 0.03, 0.3)
	for line in sim.lines.values():
		var w := W_BIG if line.size == Config.LineSize.BIG else W_SMALL
		_c.draw_polyline(_shifted(drawn_paths[line.id], Vector2(2, 3)), shadow, w, true)
	for line in sim.lines.values():
		var path: PackedVector2Array = drawn_paths[line.id]
		if line.auto:
			# Free link inside a park cluster: a short plain cable.
			_c.draw_polyline(path, Config.C_INK, 5.0, true)
			_c.draw_polyline(path, Config.C_PLATE, 1.6, true)
			continue
		var big: bool = line.size == Config.LineSize.BIG
		var w := W_BIG if big else W_SMALL
		var full: bool = line.load_ratio() >= FULL_LOAD
		if line.id == hover_line:
			var hc := Color(Config.C_GREEN, 0.45) if hover_upgrade else Color(Config.C_DANGER, 0.35)
			_c.draw_polyline(path, hc if drag_from == -1 else Color(Config.C_INK, 0.2), w + 7.0, true)
		# Play-test 2: colour by load (green, amber, red) as a rim around the
		# cable, and a full line must jump out: a wide pulsing red rim with a
		# dark edge and a red core, not a thin dashed line under the beads.
		# The red rims of full lines are on the "pulse" layer (_draw_full_rims).
		if not full and absf(line.flow) > 0.05:
			_c.draw_polyline(path, Color(load_color(line.load_ratio()), 0.55), w + 5.0, true)
		if big:
			_c.draw_polyline(path, Config.C_DANGER_DARK if full else Config.C_CABLE[0], w, true)
			_c.draw_polyline(_shifted(path, Vector2(-1, -1.6)), Color("f08a7a") if full else Config.C_CABLE[1], 2.0, true)
		else:
			_c.draw_polyline(path, Config.C_DANGER_DARK if full else Config.C_STICK[1], w, true)
			_c.draw_polyline(path, Config.C_DANGER if full else Config.C_STICK[0], w - 2.0, true)

## Full lines: a wide red rim with a dark edge. Blinks via the layer's
## opacity (_refresh_layers), so it is drawn only when the grid changes.
func _draw_full_rims() -> void:
	_ensure_paths()
	for line in sim.lines.values():
		if line.auto or line.load_ratio() < FULL_LOAD:
			continue
		var w := W_BIG if line.size == Config.LineSize.BIG else W_SMALL
		var path: PackedVector2Array = drawn_paths[line.id]
		_c.draw_polyline(path, Color(Config.C_DANGER_DARK, 0.75), w + 12.0, true)
		_c.draw_polyline(path, Config.C_DANGER, w + 8.0, true)

## Load colour of a line: green up to half, then amber, red when full.
static func load_color(ratio: float) -> Color:
	if ratio < 0.5:
		return Config.C_GREEN
	if ratio < 0.8:
		return Config.C_GREEN.lerp(Config.C_AMBER, (ratio - 0.5) / 0.3)
	return Config.C_AMBER.lerp(Config.C_DANGER, clampf((ratio - 0.8) / 0.17, 0.0, 1.0))

func _shifted(path: PackedVector2Array, d: Vector2) -> PackedVector2Array:
	return Transform2D(0.0, d) * path

# --- Flow beads ----------------------------------------------------------------
# Play-test: "at 2x the energy balls jump / are choppy". Before, bead k sat at
# fmod(time * 38, spacing) + k * spacing with spacing = lerp(46, 16, load), and
# its colour came from k - floor(time * 38 / spacing). The load changes with
# every flow solve (twice as often per second at 2x), so every solve moved all
# beads at once (far along the line by many pixels) and re-coloured them.
# Now each bead is a small record: it enters at the start of the line and
# travels at constant speed to the end, with the colour of the mix when it
# entered. The load only decides how often a new bead enters. A bead never
# jumps, never runs back and never changes colour (same rule as the web
# rebuild, web/src/map/beads.ts, with its tests).
const BEAD_SPEED := 38.0
var _bead_tracks := {} # line id -> { beads: [[d, colour index]], since, next_id, dir, filled }
var _bead_dt := 0.0

static func bead_spacing(load: float) -> float:
	return lerpf(46.0, 16.0, clampf(load, 0.0, 1.0))

static func bead_color(id: int, comps: Array) -> int:
	var total: float = comps[0] + comps[1] + comps[2]
	if total <= 0.0:
		return 0
	var pick := fposmod(id * 0.618034, 1.0) * total
	if pick <= comps[0]:
		return 0
	if pick <= comps[0] + comps[1]:
		return 1
	return 2

## Moves one line's beads by dt real seconds (pure, tested).
static func step_beads(t: Dictionary, dt: float, load: float, dir: int, total_len: float, comps: Array) -> void:
	var spacing := bead_spacing(load)
	if dir != t.dir or not t.filled:
		# A new line, or the flow turned around: start filled, the line was busy.
		t.dir = dir
		t.filled = true
		t.beads = []
		var n := maxi(0, int(floor((total_len - t.since) / spacing)))
		for k in range(n, -1, -1):
			t.beads.append([t.since + k * spacing, bead_color(t.next_id, comps)])
			t.next_id += 1
	var move := maxf(dt, 0.0) * BEAD_SPEED
	for b in t.beads:
		b[0] += move
	while not t.beads.is_empty() and t.beads[0][0] >= total_len:
		t.beads.pop_front()
	t.since += move
	while t.since >= spacing:
		t.since -= spacing
		t.beads.append([t.since, bead_color(t.next_id, comps)])
		t.next_id += 1

static func new_bead_track(dir: int, offset: float) -> Dictionary:
	return { "beads": [], "since": offset * 16.0, "next_id": 0, "dir": dir, "filled": false }

func _draw_flow_beads(line, path: PackedVector2Array) -> void:
	var f: float = line.flow
	if absf(f) < 0.05:
		_bead_tracks.erase(line.id)
		return
	var dir := 1 if f > 0.0 else -1
	var seg_lens := _seg_lens(path)
	var total_len := 0.0
	for l in seg_lens:
		total_len += l
	var comps := []
	for s in 3:
		comps.append(maxf(0.0, line.flow_by_source[s] * dir))
	if not _bead_tracks.has(line.id):
		# Parallel lines start at different points, so they do not march in step.
		_bead_tracks[line.id] = new_bead_track(dir, fposmod(line.id * 0.37, 1.0))
	var t: Dictionary = _bead_tracks[line.id]
	step_beads(t, _bead_dt, clampf(line.load_ratio(), 0.0, 1.0), dir, total_len, comps)
	var colors := [Config.C_GREEN, Config.C_STORAGE, Config.C_COAL]
	var r := 4.0 if line.size == Config.LineSize.BIG else 3.4
	for b in t.beads:
		var along: float = b[0] if dir > 0 else total_len - b[0]
		_bead(_point_along(path, seg_lens, along), r, colors[b[1]])

## Glass bead: shadow, body, lighter core and a small highlight.
## Play-test 2 ("laggt bei 2x mit vielen Städten"): beads were four circles
## each and took half of the map's drawing time. Now one picture per colour,
## drawn once (BEAD_SCALE times larger, so it stays sharp when scaled).
const BEAD_SCALE := 4.0
const BEAD_R := 4.0 # radius the picture is made for
const BEAD_PAD := 3.0 # room for the shadow, in bead units
var _bead_tex := {}

func _bead(p: Vector2, r: float, col: Color) -> void:
	var tex: Texture2D = _bead_tex.get(col)
	if tex == null:
		tex = bead_texture(col)
		_bead_tex[col] = tex
	var k := r / BEAD_R
	var half := (BEAD_R + BEAD_PAD) * k
	_c.draw_texture_rect(tex, Rect2(p - Vector2(half, half), Vector2(half, half) * 2.0), false)

## The bead as a picture: the same four circles as before, blended once.
static func bead_texture(col: Color) -> ImageTexture:
	var r := BEAD_R * BEAD_SCALE
	var size := int(ceilf((BEAD_R + BEAD_PAD) * 2.0 * BEAD_SCALE))
	var c := Vector2(size, size) / 2.0
	var circles := [
		[c + Vector2(1, 1.5) * BEAD_SCALE, r, Color(0.08, 0.05, 0.03, 0.35)],
		[c, r, col],
		[c + Vector2(-r * 0.2, -r * 0.25), r * 0.6, col.lightened(0.25)],
		[c + Vector2(-r * 0.35, -r * 0.4), r * 0.3, Color(1, 1, 1, 0.85)],
	]
	var img := Image.create_empty(size, size, true, Image.FORMAT_RGBA8)
	for y in size:
		for x in size:
			var px := Vector2(x + 0.5, y + 0.5)
			var out := Color(0, 0, 0, 0)
			for ci in circles:
				var cover := clampf(ci[1] - px.distance_to(ci[0]) + 0.5, 0.0, 1.0)
				if cover <= 0.0:
					continue
				var src: Color = ci[2]
				var a: float = src.a * cover
				var oa := a + out.a * (1.0 - a)
				if oa > 0.0:
					var rgb := (Vector3(src.r, src.g, src.b) * a + Vector3(out.r, out.g, out.b) * out.a * (1.0 - a)) / oa
					out = Color(rgb.x, rgb.y, rgb.z, oa)
			img.set_pixel(x, y, out)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

# --- Pieces ------------------------------------------------------------------------

func _shape(kind: String, r: float) -> PackedVector2Array:
	var key := "%s%.1f" % [kind, r]
	if _shape_cache.has(key):
		return _shape_cache[key]
	var pts := PackedVector2Array()
	match kind:
		"disc":
			pts = _circle(Vector2.ZERO, r, 28)
		"square":
			pts = _rounded_rect(Rect2(-r, -r, r * 2, r * 2), minf(3.0, r * 0.4))
		"oct":
			for k in 8:
				var a := PI / 8 + k * PI / 4
				pts.append(Vector2(cos(a), sin(a)) * r)
		"tile":
			pts = _rounded_rect(Rect2(-r, -r * 0.72, r * 2, r * 1.44), 2.0)
		"house":
			pts = PackedVector2Array([Vector2(-0.85, 0.85), Vector2(-0.85, -0.1), Vector2(0, -0.95), Vector2(0.85, -0.1), Vector2(0.85, 0.85)])
			for i in pts.size():
				pts[i] *= r
		"factory":
			pts = PackedVector2Array([Vector2(-1, 0.85), Vector2(-1, -0.2), Vector2(-1.0 / 3, -0.8), Vector2(-1.0 / 3, -0.2),
				Vector2(1.0 / 3, -0.8), Vector2(1.0 / 3, -0.2), Vector2(1, -0.8), Vector2(1, 0.85)])
			for i in pts.size():
				pts[i] *= r
	_shape_cache[key] = pts
	return pts

## Wooden piece: soft shadow, stacked side for depth, then the top face.
func _piece(kind: String, p: Vector2, r: float, top: Color, side: Color, depth := 4) -> void:
	var shape := _shape(kind, r)
	_c.draw_colored_polygon(Transform2D(0.0, Vector2(1.08, 1.08), 0.0, p + Vector2(3, 5 + depth)) * shape, Color(0.08, 0.05, 0.03, 0.12))
	_c.draw_colored_polygon(Transform2D(0.0, p + Vector2(2, 3 + depth)) * shape, Color(0.08, 0.05, 0.03, 0.22))
	for k in range(depth, 0, -1):
		_c.draw_colored_polygon(Transform2D(0.0, p + Vector2(0, k)) * shape, side)
	_c.draw_colored_polygon(Transform2D(0.0, p) * shape, top)
	_c.draw_polyline(_closed(Transform2D(0.0, Vector2(0.9, 0.9), 0.0, p) * shape), Color(1, 1, 1, 0.22), 1.0, true)

## Under the lines: hover highlight, curtailment ring, supply pips, timer.
func _draw_ring(n) -> void:
	var p: Vector2 = n.pos
	var r := node_radius(n)
	if n.id == selected_node or n.id == hover_node:
		_c.draw_circle(p, node_extent(n) + 4.0, Color(Config.C_INK, 0.1))
	if n.curtailed > 0.2 and n.curtailed > n.available * 0.2:
		for i in 8:
			var a0 := i * TAU / 8.0
			_c.draw_arc(p, r + 8, a0, a0 + TAU / 16.0, 4, Color(Config.C_INK_SOFT, 0.75), 2.0, true)
	if n.is_consumer():
		_pips(n, n.served_ratio(), false)
		_timer(n)
	elif n.kind == K.COAL:
		_pips(n, clampf(n.produced / n.available, 0.0, 1.0) if n.available > 0.0 else 0.0, true)

## Over the lines: the piece itself.
func _draw_node(n) -> void:
	var p: Vector2 = n.pos
	var r := node_radius(n)
	var col: Array = Config.PIECE.get(n.kind, [Color.WHITE, Color.GRAY])
	match n.kind:
		K.INDUSTRY:
			_piece("square", p + Vector2(0, -2), r * 0.82, col[0], col[1])
			_c.draw_colored_polygon(Transform2D(0.0, p + Vector2(0, -2)) * _shape("factory", r * 0.5), Config.C_STAMP)
		K.HOUSING:
			_piece("disc", p + Vector2(0, -2), r * 0.95, col[0], col[1])
			_c.draw_colored_polygon(Transform2D(0.0, p + Vector2(0, -2.5)) * _shape("house", r * 0.5), Config.C_STAMP)
			if n.rooftop_pv > 0.0:
				_c.draw_rect(Rect2(p + Vector2(-r * 0.32, -r * 0.2), Vector2(r * 0.64, r * 0.18)), Config.PIECE[K.SOLAR][0])
		K.COAL:
			_piece("oct", p + Vector2(0, -3), r, col[0], col[1], 5)
			var s := r * 0.5
			var c := p + Vector2(0, -3)
			_c.draw_rect(Rect2(c + Vector2(-s, -s * 0.1), Vector2(s * 1.3, s * 0.9)), Color("a98d72"))
			_c.draw_rect(Rect2(c + Vector2(s * 0.45, -s), Vector2(s * 0.45, s * 1.8)), Color("a98d72"))
			# Smoke: _draw_animated.
		K.WIND:
			_piece("disc", p + Vector2(0, -2), r, col[0], col[1])
			# Rotors turn with the wind (still in a calm): _draw_animated.
		K.SOLAR:
			# Sunshine: a warm glow and a glint now and then. Night: a dull panel.
			var sun: float = clampf(sim.sun() * 1.5, 0.0, 1.0)
			var c := p + Vector2(0, -2)
			var rr := r * 1.05
			if sun > 0.01:
				_c.draw_circle(c, rr * 2.0, Color(1.0, 0.8, 0.3, 0.09 * sun))
				_c.draw_circle(c, rr * 1.5, Color(1.0, 0.84, 0.4, 0.15 * sun))
			_piece("tile", c, rr, col[0].darkened(0.3).lerp(Color("3d68b0"), sun), col[1], 3)
			var grid := Color(1, 1, 1, 0.15 + 0.45 * sun)
			_c.draw_line(c + Vector2(-rr * 0.35, -rr * 0.7), c + Vector2(-rr * 0.35, rr * 0.7), grid, 1.0)
			_c.draw_line(c + Vector2(rr * 0.35, -rr * 0.7), c + Vector2(rr * 0.35, rr * 0.7), grid, 1.0)
			_c.draw_line(c + Vector2(-rr, 0), c + Vector2(rr, 0), grid, 1.0)
			# Glint: _draw_animated.
		K.BATTERY:
			var c := p + Vector2(0, -3)
			_piece("disc", c, r * 0.85, col[0], col[1], 6)
			var level: float = clampf(n.stored / Config.BATTERY_CAPACITY, 0.0, 1.0)
			if level > 0.01:
				_c.draw_arc(c, r * 0.55, -PI / 2, -PI / 2 + TAU * level, 24, Color(1, 1, 1, 0.85), 2.5, true)
			_c.draw_circle(c, 2.0, Color(1, 1, 1, 0.85))
		K.IMPORT:
			# A border post: a teal disc with an arrow pointing inland.
			var c := p + Vector2(0, -2)
			_piece("disc", c, r, col[0], col[1])
			var dir: Vector2 = (Vector2(640, 380) - p).normalized()
			var tip := c + dir * r * 0.55
			_c.draw_line(c - dir * r * 0.55, tip, Config.C_STAMP, 2.5, true)
			_c.draw_colored_polygon(PackedVector2Array([tip + dir * 2.0, tip - dir * 5.0 + dir.orthogonal() * 4.0, tip - dir * 5.0 - dir.orthogonal() * 4.0]), Config.C_STAMP)
		K.HUB:
			_c.draw_arc(p + Vector2(1, 3), 5.5, 0, TAU, 20, Color(0.08, 0.05, 0.03, 0.3), 4.0, true)
			_c.draw_arc(p, 5.5, 0, TAU, 20, col[1], 4.0, true)
			_c.draw_arc(p + Vector2(0, -1), 5.5, 0, TAU, 20, col[0], 2.2, true)

## Supply as a printed ring of pips: lit = share delivered (or plant output).
func _pips(n, share: float, coal: bool) -> void:
	var p: Vector2 = n.pos + Vector2(0, 2)
	var R := ring_radius(n)
	var ok: bool = coal or share >= Config.SERVED_RATIO
	_c.draw_circle(p, halo_radius(n), Color(Config.C_LAND, 0.92))
	_c.draw_arc(p, halo_radius(n), 0, TAU, 40, Color(0.48, 0.35, 0.23, 0.3), 1.0, true)
	var count := 12 if coal else 14
	var lit := roundi(share * count)
	var on: Color = Config.C_COAL if coal else (Config.C_GREEN if ok else Config.C_AMBER)
	var off: Color = Color("c4a98a") if coal else (Color("9cc6a8") if ok else Config.C_DANGER)
	var pr := 2.4 if coal else 2.7
	for k in count:
		var a := -PI / 2 + (k + 0.5) / count * TAU
		var q := p + Vector2(cos(a), sin(a)) * R
		if k < lit:
			_c.draw_circle(q, pr, on)
		else:
			_c.draw_circle(q, pr, Config.C_LAND)
			_c.draw_arc(q, pr - 0.4, 0, TAU, 10, off, 1.3, true)

## Blackout timer: red arc that fills while the area is short, with a cube.
func _timer(n) -> void:
	if n.pressure <= 0.005:
		return
	var p: Vector2 = n.pos + Vector2(0, 2)
	var R := ring_radius(n) + 8.0
	var a1: float = -PI / 2 + TAU * n.pressure
	_c.draw_arc(p, R, -PI / 2, a1, 40, Config.C_DANGER, 3.0, true)
	var c := p + Vector2(cos(a1), sin(a1)) * R + Vector2(0, -2)
	_piece("square", c, 3.5, Color("d9473a"), Config.C_DANGER_DARK, 2)

func _draw_upcoming() -> void:
	var soon: Dictionary = sim.upcoming()
	if soon.is_empty():
		return
	var p: Vector2 = soon.pos
	var pulse := 0.5 + 0.5 * sin(time * 3.0)
	for i in 12:
		var a0 := i * TAU / 12.0 + time * 0.3
		_c.draw_arc(p, 14, a0, a0 + TAU / 24.0, 4, Color(Config.C_INK, 0.4 + 0.35 * pulse), 2.0, true)

# --- Labels: placed as rectangles that never overlap ------------------------------------
# Every label, badge and tag is a rectangle. Problem badges are placed first,
# then line tags, then names, then the "Bald" note. A spot is only taken if it
# touches no piece or ring, no earlier label, the balance bar or the board
# edge; crossing a line is avoided when a free spot exists.

## Labels are laid out again when something visible changed, else every
## LAYOUT_EVERY seconds but never on consecutive frames when frames are slow.
func layout_due(sig: String) -> bool:
	return sig != _layout_sig or (_layout_age >= LAYOUT_EVERY and _layout_frames >= LAYOUT_MIN_FRAMES)

func _signature() -> String:
	return "%d|%d|%d|%d|%d|%d|%s|%s|%d" % [sim.nodes.size(), sim.lines.size(), hover_node, selected_node, info_line, hover_line, show_all_numbers, sim.upcoming().get("name", ""), show_zone_kind]

## Rows for one node: { text, style } with style badge | plate | num | sub | ghost | ghost_sub.
func _node_rows(n) -> Array:
	var detail: bool = show_all_numbers or n.id == hover_node or n.id == selected_node
	match n.kind:
		K.INDUSTRY, K.HOUSING:
			var rows := []
			var num := "%.1f / %.1f GW" % [n.delivered, n.demand]
			# Play-testing: "2.7 / 3.0 GW" on a town looked like a line's load.
			# A short problem badge per kind: towns say what is missing,
			# lines say they are full.
			if n.served_ratio() < Config.SERVED_RATIO:
				rows.append({ "text": "fehlt %.1f GW" % (n.demand - n.delivered), "style": "badge" })
			elif detail:
				rows.append({ "text": num, "style": "num", "col": Config.C_GREEN })
			rows.append({ "text": n.name, "style": "plate" })
			return rows
		K.COAL:
			var rows2 := []
			if detail:
				rows2.append({ "text": "%.1f / %.0f GW" % [n.produced, n.available], "style": "num", "col": Config.C_COAL })
			rows2.append({ "text": n.name, "style": "plate" })
			return rows2
		K.WIND, K.SOLAR:
			# Play-test 2: "too many tooltips, the screen is overloaded" - every
			# park said it had too much power. Parks now speak only when the
			# mouse is on them or they are selected; the statistics window
			# (tab Abgeregelt) lists the curtailed ones. Towns and full lines
			# still show their problems.
			if not detail:
				return []
			var rows3 := [{ "text": "%.1f GW" % n.produced, "style": "num", "col": Config.C_GREEN }]
			if n.curtailed > 0.1:
				rows3.append({ "text": "+%.1f abgeregelt" % n.curtailed, "style": "sub" })
			elif n.kind == K.SOLAR and sim.sun() <= 0.0:
				rows3.append({ "text": "Nacht", "style": "sub" })
			return rows3
		K.BATTERY:
			if detail:
				return [{ "text": "%.0f / %.0f GWh" % [n.stored, Config.BATTERY_CAPACITY], "style": "num", "col": Config.C_STORAGE }]
		K.IMPORT:
			var rows4 := []
			if detail:
				rows4.append({ "text": "%.1f GW · noch %.0f GWh" % [n.produced, n.stored], "style": "num", "col": Config.C_IMPORT })
			rows4.append({ "text": n.name, "style": "plate" })
			return rows4
	return []

func _row_font(style: String) -> Font:
	match style:
		"zone": return font
		"plate", "ghost": return _f_plate
		"sub", "ghost_sub": return _f_sub
	return _f_num

func _row_font_size(style: String) -> int:
	match style:
		"sub", "ghost_sub": return 12
		"zone": return 11
	return 13

func _row_size(row: Dictionary) -> Vector2:
	var w := _row_font(row.style).get_string_size(row.text, HORIZONTAL_ALIGNMENT_LEFT, -1, _row_font_size(row.style)).x
	if row.style == "badge":
		return Vector2(ceilf(w) + 16, BADGE_H)
	if row.style == "zone":
		return Vector2(ceilf(w) + 6, 14.0)
	return Vector2(ceilf(w) + 14, PLATE_H)

func _group(key: String, rows: Array, center: Vector2, r: float, pref: String) -> Dictionary:
	var sizes := []
	var w := 0.0
	var h := 0.0
	for row in rows:
		var s := _row_size(row)
		sizes.append(s)
		w = maxf(w, s.x)
		h += s.y
	h += ROW_GAP * (rows.size() - 1)
	return { "key": key, "rows": rows, "sizes": sizes, "center": center, "r": r, "size": Vector2(w, h), "pref": pref }

func _make_layout() -> Array:
	var solid := []
	for n in sim.nodes.values():
		solid.append([n.pos, node_extent(n)])
	var soon: Dictionary = sim.upcoming()
	if not soon.is_empty():
		solid.append([soon.pos, 17.0])
	var problems := []
	var names := []
	for n in sim.nodes.values():
		var rows := _node_rows(n)
		if rows.is_empty():
			continue
		var g := _group("n%d" % n.id, rows, n.pos, node_extent(n), n.label_side)
		if rows[0].style == "badge":
			problems.append(g)
		else:
			names.append(g)
	var placed := []
	var out := []
	for g in problems:
		out.append(_place_group(g, placed, solid))
	for line in sim.lines.values():
		var tag := _line_tag(line, placed, solid)
		if not tag.is_empty():
			out.append(tag)
	for g in names:
		out.append(_place_group(g, placed, solid))
	if not soon.is_empty():
		var kind_text := "Industrie" if soon.kind == K.INDUSTRY else "Wohnen"
		var g2 := _group("soon", [
			{ "text": "Bald: " + soon.name, "style": "ghost" },
			{ "text": "%s %.1f GW · in %d h" % [kind_text, soon.demand * sim.growth(), ceili(soon.hours)], "style": "ghost_sub" },
		], soon.pos, 17.0, "right")
		out.append(_place_group(g2, placed, solid))
	if show_zone_kind != -1:
		for i in _zones.size():
			var z: Dictionary = _zones[i]
			if z.kind == show_zone_kind:
				var gz := _group("z%d" % i, [{ "text": "%s · %d %%" % [z.name, roundi(z.factor * 100)], "style": "zone" }],
					z.center, z.radius * 0.35, "above")
				gz.optional = true
				out.append(_place_group(gz, placed, solid))
	return out.filter(func(g): return not g.is_empty())

const SIDES := ["below", "right", "left", "above", "belowL", "belowR", "aboveL", "aboveR", "belowRight", "belowLeft", "aboveRight", "aboveLeft"]

func _side_pos(side: String, c: Vector2, r: float, w: float, h: float, gap: float) -> Vector2:
	match side:
		"right": return Vector2(c.x + r + gap, c.y - h / 2)
		"left": return Vector2(c.x - r - gap - w, c.y - h / 2)
		"below": return Vector2(c.x - w / 2, c.y + r + gap)
		"above": return Vector2(c.x - w / 2, c.y - r - gap - h)
		"belowRight": return Vector2(c.x + r * 0.6 + gap, c.y + r * 0.6 + gap * 0.5)
		"belowLeft": return Vector2(c.x - r * 0.6 - gap - w, c.y + r * 0.6 + gap * 0.5)
		"aboveRight": return Vector2(c.x + r * 0.6 + gap, c.y - r * 0.6 - gap * 0.5 - h)
		"aboveLeft": return Vector2(c.x - r * 0.6 - gap - w, c.y - r * 0.6 - gap * 0.5 - h)
		"belowL": return Vector2(c.x - w + r * 0.5, c.y + r + gap)
		"belowR": return Vector2(c.x - r * 0.5, c.y + r + gap)
		"aboveL": return Vector2(c.x - w + r * 0.5, c.y - r - gap - h)
	return Vector2(c.x - r * 0.5, c.y - r - gap - h) # aboveR

func _place_group(g: Dictionary, placed: Array, solid: Array) -> Dictionary:
	# Last frame's side first, so labels stay put while numbers change.
	var order := [_layout_side.get(g.key, g.pref), g.pref]
	for s in SIDES:
		if not order.has(s):
			order.append(s)
	var fallback := {}
	var best := {}
	# Every candidate spot lies in this box (largest gap below), so only
	# pieces and labels near it can be in the way.
	var ext: Vector2 = Vector2(g.r + 58.0, g.r + 58.0) + g.size
	var area := Rect2(g.center - ext, ext * 2.0)
	var near_placed := _near_rects(placed, area)
	var near_solid := _near_solid(solid, area)
	for gap in [3.0, 8.0, 14.0, 22.0, 32.0, 44.0, 58.0]:
		for side in order:
			var rc := Rect2(_side_pos(side, g.center, g.r, g.size.x, g.size.y, gap), g.size)
			if _hard_hit(rc, near_placed, near_solid):
				continue
			if not _line_hit(rc, -1):
				best = { "rect": rc, "side": side }
				break
			if fallback.is_empty():
				fallback = { "rect": rc, "side": side }
		if not best.is_empty():
			break
	if best.is_empty():
		best = fallback
	if best.is_empty():
		# No free spot: leave it out rather than cover a piece or another label.
		# A problem badge falls back to the badge alone (the name can go).
		if g.rows.size() > 1 and g.rows[0].style == "badge":
			return _place_group(_group(g.key, [g.rows[0]], g.center, g.r, g.pref), placed, solid)
		return {}
	_layout_side[g.key] = best.side
	placed.append(best.rect)
	var out := g.duplicate()
	out.rect = best.rect
	out.side = best.side
	return out

func _line_tag(line, placed: Array, solid: Array) -> Dictionary:
	var full: bool = line.load_ratio() >= FULL_LOAD
	# Play-test 2: "too many things on the screen" - six "Trasse voll" badges
	# with leader lines covered the map. A full line already pulses red; its
	# badge now appears only when the line is selected or under the mouse
	# (or with "Zahlen zeigen"). The statistics window lists the full ones.
	if not (show_all_numbers or line.id == info_line or line.id == hover_line):
		return {}
	var path: PackedVector2Array = drawn_paths.get(line.id, line.path)
	var seg_lens := _seg_lens(path)
	var total := 0.0
	for l in seg_lens:
		total += l
	# Short lines in dense areas would cover their own nodes.
	if total < 60.0 and not (full or line.id == info_line):
		return {}
	var text := "Trasse voll · %.1f GW" % line.capacity if full else "%.1f / %.1f GW" % [absf(line.flow), line.capacity]
	var row := { "text": text, "style": "badge" if full else "num", "col": Config.C_INK }
	var size := _row_size(row)
	# Play-testing: a badge pushed 60 px off the middle of a short line sat next
	# to another line. Spots now run along the whole line, and the closest free
	# one wins: first close to the line anywhere along it, only then further out.
	# Never cover a piece, a ring or another label; first try spots that cross
	# no other line, then accept crossing lines.
	var best := Rect2()
	var anchor := Vector2.ZERO
	var found := false
	var along := []
	for t in [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]:
		var at := _point_along(path, seg_lens, total * t)
		var dir := (_point_along(path, seg_lens, minf(total, total * t + 4.0)) - _point_along(path, seg_lens, maxf(0.0, total * t - 4.0))).normalized()
		var nrm := dir.orthogonal()
		# Per spot along the line: only the pieces and labels a badge there can
		# touch (see _near_rects). Badge centres lie at most 44 px + reach out.
		var reach := absf(nrm.x) * size.x / 2.0 + absf(nrm.y) * size.y / 2.0
		var ext := Vector2(absf(nrm.x), absf(nrm.y)) * (44.0 + reach) + size / 2.0 + Vector2.ONE
		var area := Rect2(at - ext, ext * 2.0)
		along.append([at, nrm, reach, _near_rects(placed, area), _near_solid(solid, area)])
	for allow_lines in [false, true]:
		for d in [16.0, 22.0, 30.0, 40.0, 52.0]:
			for a in along:
				for side in [1.0, -1.0]:
					# Keep the badge's near edge d px from the line, whatever its shape.
					var rc := Rect2(a[0] + a[1] * (d - 8.0 + a[2]) * side - size / 2, size)
					if _hard_hit(rc, a[3], a[4]):
						continue
					if not allow_lines and _line_hit(rc, line.id):
						continue
					best = rc
					anchor = a[0]
					found = true
					break
				if found:
					break
			if found:
				break
		if found:
			break
	if not found:
		return {} # the full line still pulses red; never cover anything
	placed.append(best)
	return { "key": "l%d" % line.id, "rows": [row], "sizes": [size], "rect": best, "side": "below", "anchor": anchor, "tag": true }

## Placed label rects that a rect inside `area` could touch (_hard_hit pads
## by 4). Filtering once per label keeps the layout close to linear in the
## number of pieces instead of testing every spot against every piece.
static func _near_rects(placed: Array, area: Rect2) -> Array:
	var grown := area.grow(5.0)
	var out := []
	for p in placed:
		if grown.intersects(p, true):
			out.append(p)
	return out

## Pieces ([pos, extent]) that a rect inside `area` could touch.
static func _near_solid(solid: Array, area: Rect2) -> Array:
	var out := []
	for s in solid:
		var q := Vector2(clampf(s[0].x, area.position.x, area.end.x), clampf(s[0].y, area.position.y, area.end.y))
		if q.distance_to(s[0]) < s[1] + 3.0:
			out.append(s)
	return out

func _hard_hit(rc: Rect2, placed: Array, solid: Array) -> bool:
	if not Config.BOARD.grow(-6.0).encloses(rc):
		return true
	var padded := rc.grow(4.0)
	if padded.intersects(Config.BALANCE):
		return true
	for p in placed:
		if padded.intersects(p):
			return true
	for s in solid:
		var q := Vector2(clampf(s[0].x, rc.position.x, rc.end.x), clampf(s[0].y, rc.position.y, rc.end.y))
		if q.distance_to(s[0]) < s[1] + 2.0:
			return true
	return false

func _line_hit(rc: Rect2, skip: int) -> bool:
	for id in drawn_paths:
		if id == skip:
			continue
		var line = sim.lines.get(id)
		var pad := (W_BIG if line != null and line.size == Config.LineSize.BIG else W_SMALL) / 2.0 + 1.0
		var box := rc.grow(pad)
		# Cheap box tests first: most lines and segments are far away.
		if not box.intersects(_path_boxes.get(id, box), true):
			continue
		var path: PackedVector2Array = drawn_paths[id]
		for i in path.size() - 1:
			if not box.intersects(Rect2(path[i], Vector2.ZERO).expand(path[i + 1]), true):
				continue
			if _segment_hits_rect(path[i], path[i + 1], box):
				return true
	return false

func _segment_hits_rect(a: Vector2, b: Vector2, r: Rect2) -> bool:
	if r.has_point(a) or r.has_point(b):
		return true
	var c := [r.position, Vector2(r.end.x, r.position.y), r.end, Vector2(r.position.x, r.end.y)]
	for i in 4:
		if Geometry2D.segment_intersects_segment(a, b, c[i], c[(i + 1) % 4]) != null:
			return true
	return false

func _draw_layout() -> void:
	for g in _layout:
		var rc: Rect2 = g.rect
		if g.get("tag", false):
			var anchor: Vector2 = g.anchor
			# Leader from the badge's nearest edge to the line, ending in a dot on
			# the line itself, so it is clear which of several lines is meant.
			var edge := Vector2(clampf(anchor.x, rc.position.x + 6, rc.end.x - 6), clampf(anchor.y, rc.position.y + 4, rc.end.y - 4))
			var col := Config.C_DANGER if g.rows[0].style == "badge" else Config.C_INK_SOFT
			_c.draw_line(edge, anchor, col, 2.0, true)
			_c.draw_circle(anchor, 4.0, col)
			_c.draw_circle(anchor, 1.8, Config.C_STAMP)
		elif g.has("center") and not g.key.begins_with("z"):
			# Label pushed away from its piece: a thin leader shows what it belongs to.
			var c: Vector2 = g.center
			var near := Vector2(clampf(c.x, rc.position.x, rc.end.x), clampf(c.y, rc.position.y, rc.end.y))
			if near.distance_to(c) > g.r + 16.0:
				var from: Vector2 = c + (near - c).normalized() * (g.r - 2.0)
				_c.draw_line(from, near, Color(Config.C_INK_SOFT, 0.7), 1.0, true)
		var y := rc.position.y
		var side: String = g.side
		for k in g.rows.size():
			var s: Vector2 = g.sizes[k]
			var x: float
			if side == "left" or side.ends_with("Left") or side.ends_with("L"):
				x = rc.end.x - s.x
			elif side == "right" or side.ends_with("Right") or side.ends_with("R"):
				x = rc.position.x
			else:
				x = rc.position.x + (rc.size.x - s.x) / 2.0
			_draw_row(g.rows[k], Rect2(Vector2(x, y), s))
			y += s.y + ROW_GAP

func _box(key: String) -> StyleBoxFlat:
	if _boxes.has(key):
		return _boxes[key]
	var b := StyleBoxFlat.new()
	b.anti_aliasing = true
	match key:
		"plate":
			b.bg_color = Config.C_PLATE
			b.border_color = Color(0.48, 0.35, 0.23, 0.65)
			b.set_border_width_all(1)
			b.set_corner_radius_all(3)
			b.shadow_color = Color(0.08, 0.05, 0.03, 0.18)
			b.shadow_size = 2
			b.shadow_offset = Vector2(1, 1.5)
		"ghost":
			b.bg_color = Color(Config.C_PLATE, 0.8)
			b.set_corner_radius_all(3)
		"badge_side":
			b.bg_color = Config.C_DANGER_DARK
			b.set_corner_radius_all(6)
			b.shadow_color = Color(0.08, 0.05, 0.03, 0.35)
			b.shadow_size = 4
			b.shadow_offset = Vector2(2, 3)
		"badge":
			b.bg_color = Config.C_DANGER
			b.set_corner_radius_all(6)
	_boxes[key] = b
	return b

func _draw_row(row: Dictionary, rc: Rect2) -> void:
	var style: String = row.style
	var f := _row_font(style)
	var fs := _row_font_size(style)
	var text_col := Config.C_INK
	match style:
		"badge":
			_c.draw_style_box(_box("badge_side"), Rect2(rc.position + Vector2(0, 2), rc.size - Vector2(0, 2)))
			_c.draw_style_box(_box("badge"), Rect2(rc.position, rc.size - Vector2(0, 2)))
			_c.draw_string(f, Vector2(rc.position.x + 8, rc.position.y + (rc.size.y - 2) / 2 + 4.6), row.text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color("fff6ea"))
			return
		"ghost", "ghost_sub":
			_c.draw_style_box(_box("ghost"), rc)
			var dash := Color(0.48, 0.35, 0.23, 0.8)
			var c := [rc.position, Vector2(rc.end.x, rc.position.y), rc.end, Vector2(rc.position.x, rc.end.y)]
			for i in 4:
				_c.draw_dashed_line(c[i], c[(i + 1) % 4], dash, 1.0, 3.0)
			text_col = Config.C_INK if style == "ghost" else Config.C_INK_SOFT
		"zone":
			var zp := Vector2(rc.position.x + 3, rc.position.y + 11)
			_c.draw_string_outline(f, zp, row.text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, 4, Color(Config.C_LAND, 0.9))
			_c.draw_string(f, zp, row.text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Config.C_INK_SOFT)
			return
		"sub":
			_c.draw_style_box(_box("plate"), rc)
			text_col = Config.C_INK_SOFT
		"num":
			_c.draw_style_box(_box("plate"), rc)
			text_col = row.get("col", Config.C_INK)
		_:
			_c.draw_style_box(_box("plate"), rc)
	_c.draw_string(f, Vector2(rc.position.x + 7, rc.position.y + rc.size.y / 2 + 4.4), row.text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, text_col)

# --- Build previews ----------------------------------------------------------------

func _draw_previews() -> void:
	if drag_from != -1 and sim.nodes.has(drag_from):
		var path: PackedVector2Array = drag_preview.get("path", PackedVector2Array([sim.nodes[drag_from].pos, drag_pos]))
		if drag_preview.get("reason", "") == "Ziel wählen":
			path = Geo.route(sim.nodes[drag_from].pos, drag_pos).path
		var ok: bool = drag_preview.get("ok", false)
		_c.draw_polyline(path, Color(Config.C_STICK[1], 0.8) if ok else Color(Config.C_DANGER, 0.6), 6.0, true)
		_draw_tag(drag_pos + Vector2(14, -10), _line_preview_text(drag_preview), ok)
	if place_kind != -1 and not place_preview.is_empty():
		var ok2: bool = place_preview.get("ok", false)
		var at: Vector2 = place_preview.get("pos", place_pos)
		_c.draw_circle(at, 12, Color(Config.C_INK if ok2 else Config.C_DANGER, 0.25))
		if ok2:
			for id in sim.auto_link_partners(place_kind, at):
				_c.draw_dashed_line(at, sim.nodes[id].pos, Config.C_INK_SOFT, 2.0, 4.0, true, true)
		var text2: String
		if place_kind == K.WIND or place_kind == K.SOLAR:
			text2 = "Ertrag %d %%" % roundi(place_preview.get("factor", 1.0) * 100)
			var zone: Dictionary = place_preview.get("zone", {})
			if zone.get("name", "") != "":
				text2 += " · Platz %d/%d" % [zone.used + 1, Config.ZONE_SLOTS]
		elif place_kind == K.COAL:
			text2 = "Kohlekraftwerk · %.0f GW" % Config.NEW_COAL_RATED
		else:
			text2 = Config.KIND_NAMES[place_kind]
		if place_preview.has("splits_line"):
			text2 += " · Wird in die Trasse eingefügt"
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
	var row := { "text": text, "style": "num" if ok else "badge", "col": Config.C_INK }
	var size := _row_size(row)
	var rc := Rect2(pos - Vector2(6, 14), size)
	if rc.end.x > Config.BOARD.end.x - 8:
		rc.position.x -= size.x + 32
	_draw_row(row, rc)

func _draw_pulses() -> void:
	for p in pulses:
		var t: float = p.t / 2.4
		for i in 2:
			var tt := fposmod(t * 2.0 + i * 0.5, 1.0)
			_c.draw_arc(p.pos, 10 + tt * 40, 0, TAU, 40, Color(Config.C_INK, (1.0 - tt) * 0.5 * (1.0 - t)), 2.0, true)

# --- Hit tests -------------------------------------------------------------------

## Extra reach for a finger (phones and tablets): set by main on touch screens.
var touch_pad := 0.0

func node_at(pos: Vector2) -> int:
	var best := -1
	var best_d := INF
	for n in sim.nodes.values():
		var d: float = n.pos.distance_to(pos)
		if d <= node_radius(n) + 7.0 + touch_pad and d < best_d:
			best_d = d
			best = n.id
	return best

func line_at(pos: Vector2) -> int:
	var best := -1
	var best_d := 7.0 + touch_pad
	for id in drawn_paths:
		var path: PackedVector2Array = drawn_paths[id]
		for i in path.size() - 1:
			var c := Geometry2D.get_closest_point_to_segment(pos, path[i], path[i + 1])
			var d := c.distance_to(pos)
			if d < best_d:
				best_d = d
				best = id
	return best
