## Stylized map of Germany: outline, seas, mountains, places and
## potential zones. Pure data and geometry, no nodes, so tests can use it.
extends RefCounted

const Config := preload("res://scripts/config.gd")

const LON0 := 5.2
const LAT0 := 55.55
const K := 80.0
const COS_LAT := 0.63
const ORIGIN := Vector2(392, 40)

static func project(lon: float, lat: float) -> Vector2:
	return ORIGIN + Vector2((lon - LON0) * K * COS_LAT, (LAT0 - lat) * K)

static func _poly(points: Array) -> PackedVector2Array:
	var out := PackedVector2Array()
	for p in points:
		out.append(project(p[0], p[1]))
	return out

static func _ellipse(lon: float, lat: float, rx: float, ry: float, n := 14) -> PackedVector2Array:
	var out := PackedVector2Array()
	for i in n:
		var a := TAU * i / n
		out.append(project(lon + cos(a) * rx, lat + sin(a) * ry))
	return out

# Rough outline, clockwise from the Ems estuary.
const OUTLINE_LONLAT := [
	[7.2, 53.25], [6.95, 53.5], [7.5, 53.72], [8.05, 53.6], [8.55, 53.88], [8.95, 54.05],
	[8.62, 54.45], [8.7, 54.9], [9.45, 54.82], [10.0, 54.6], [10.85, 54.42], [10.9, 53.98],
	[11.5, 54.05], [12.1, 54.2], [13.0, 54.45], [13.45, 54.65], [14.2, 53.95], [14.4, 53.3],
	[14.6, 52.6], [14.7, 52.0], [15.0, 51.3], [14.8, 50.85], [14.3, 50.9], [13.9, 50.75],
	[12.95, 50.4], [12.2, 50.3], [12.5, 49.8], [12.9, 49.35], [13.8, 48.8], [13.0, 48.3],
	[13.0, 47.5], [12.2, 47.7], [11.0, 47.4], [10.2, 47.3], [9.6, 47.55], [8.6, 47.7],
	[7.6, 47.6], [7.55, 48.1], [8.2, 48.95], [7.0, 49.15], [6.4, 49.5], [6.1, 50.1],
	[6.3, 50.5], [6.0, 50.75], [6.1, 51.2], [5.95, 51.8], [6.8, 52.1], [7.05, 52.6],
]

const NORTH_SEA_LONLAT := [
	[3.5, 56.2], [8.25, 56.2], [8.3, 54.9], [8.55, 54.5], [8.75, 53.95], [8.2, 53.45],
	[7.2, 53.2], [6.2, 53.3], [3.5, 53.3],
]
const BALTIC_LONLAT := [
	[10.6, 56.2], [16.5, 56.2], [16.5, 54.1], [14.25, 53.85], [13.3, 54.1], [12.0, 54.05],
	[11.0, 53.85], [10.7, 54.0], [10.15, 54.35], [9.95, 54.75], [10.7, 55.2], [10.4, 56.2],
]

static var _outline_cache := PackedVector2Array()
static var _mountain_cache: Array = []
static var _zone_cache: Array = []

const RIVERS_LONLAT := [
	[[7.6, 47.58], [7.55, 48.1], [8.2, 48.95], [8.45, 49.5], [8.27, 50.0], [7.6, 50.36], [7.0, 50.94], [6.75, 51.4], [6.15, 51.85], [5.6, 51.95]],
	[[14.25, 50.85], [13.74, 51.05], [12.65, 51.87], [11.85, 52.05], [11.65, 52.85], [10.95, 53.35], [10.0, 53.55], [9.0, 53.85], [8.7, 53.95]],
	[[8.5, 47.95], [9.4, 48.15], [10.0, 48.45], [11.4, 48.75], [12.1, 49.02], [13.0, 48.85], [13.45, 48.57], [14.2, 48.3]],
	[[8.27, 50.0], [8.9, 50.1], [9.9, 49.8], [10.6, 50.0], [11.4, 50.1]],
]

static func rivers() -> Array:
	var out: Array = []
	for r in RIVERS_LONLAT:
		out.append(_poly(r))
	return out

static func outline() -> PackedVector2Array:
	if _outline_cache.is_empty():
		_outline_cache = _poly(OUTLINE_LONLAT)
	return _outline_cache

static func seas() -> Array:
	return [_poly(NORTH_SEA_LONLAT), _poly(BALTIC_LONLAT)]

static func mountains() -> Array:
	if _mountain_cache.is_empty():
		_mountain_cache = _build_mountains()
	return _mountain_cache

static func _build_mountains() -> Array:
	return [
		{ "name": "Alpen", "poly": _poly([[9.8, 47.7], [10.6, 47.66], [11.3, 47.66], [12.0, 47.8],
			[12.8, 47.8], [13.1, 47.55], [12.9, 47.2], [11.0, 47.1], [10.0, 47.1], [9.7, 47.45]]) },
		{ "name": "Schwarzwald", "poly": _ellipse(8.15, 48.3, 0.22, 0.5) },
		{ "name": "Harz", "poly": _ellipse(10.65, 51.75, 0.42, 0.14) },
		{ "name": "Thüringer Wald", "poly": _ellipse(10.75, 50.65, 0.45, 0.12) },
		{ "name": "Erzgebirge", "poly": _ellipse(13.0, 50.62, 0.7, 0.11) },
		{ "name": "Bayerischer Wald", "poly": _ellipse(13.15, 49.05, 0.4, 0.2) },
	]

## Potential zones: inside, the given kind yields `factor` (soft edge).
static func zones() -> Array:
	if _zone_cache.is_empty():
		_zone_cache = _build_zones()
	return _zone_cache

static func _build_zones() -> Array:
	return [
		{ "name": "Nordsee offshore", "kind": Config.Kind.WIND, "center": project(7.0, 54.35), "radius": 58.0, "factor": 1.7, "offshore": true },
		{ "name": "Ostsee offshore", "kind": Config.Kind.WIND, "center": project(13.4, 54.85), "radius": 34.0, "factor": 1.5, "offshore": true },
		{ "name": "Küste Schleswig-Holstein", "kind": Config.Kind.WIND, "center": project(9.3, 54.25), "radius": 50.0, "factor": 1.35 },
		{ "name": "Küste Niedersachsen", "kind": Config.Kind.WIND, "center": project(7.9, 53.25), "radius": 46.0, "factor": 1.3 },
		{ "name": "Uckermark", "kind": Config.Kind.WIND, "center": project(13.0, 53.35), "radius": 50.0, "factor": 1.15 },
		{ "name": "Bayern Süd", "kind": Config.Kind.SOLAR, "center": project(11.7, 48.55), "radius": 70.0, "factor": 1.35 },
		# Play-test 2: the first zone covered Stuttgart, the second sat on the
		# Schwarzwald where nothing can be built. West of the Schwarzwald the
		# map ends at the Rhine, so the zone is the Rhine plain at Karlsruhe.
		{ "name": "Oberrhein", "kind": Config.Kind.SOLAR, "center": project(8.3, 49.0), "radius": 20.0, "factor": 1.3 },
		{ "name": "Brandenburg", "kind": Config.Kind.SOLAR, "center": project(13.6, 52.0), "radius": 44.0, "factor": 1.15 },
	]

## Places. tier 0 = start, higher tiers appear later. demand in GW.
## Regions instead of single cities (Rhein-Ruhr covers Köln, Essen, Duisburg, ...)
## and at least ~48 px between places, so the map stays readable.
## Every tier has places in the north, the middle and the south (see region()),
## so the spawns can alternate regions (play-test: early games were all north).
const PLACES := [
	{ "name": "Rheinisches Revier", "kind": Config.Kind.COAL, "lon": 6.3, "lat": 50.85, "tier": 0, "label": "left" },
	{ "name": "Lausitz", "kind": Config.Kind.COAL, "lon": 14.35, "lat": 51.62, "tier": 0 },
	{ "name": "Rhein-Ruhr", "kind": Config.Kind.INDUSTRY, "lon": 7.15, "lat": 51.48, "demand": 6.0, "tier": 0, "label": "right" },
	{ "name": "Berlin", "kind": Config.Kind.HOUSING, "lon": 13.4, "lat": 52.52, "demand": 3.0, "tier": 0, "label": "left" },
	{ "name": "Hamburg", "kind": Config.Kind.HOUSING, "lon": 10.0, "lat": 53.55, "demand": 3.0, "tier": 1 },
	{ "name": "Hannover", "kind": Config.Kind.HOUSING, "lon": 9.73, "lat": 52.37, "demand": 2.0, "tier": 1 },
	# Play-test 2: the real south (Baden-Württemberg, Bayern) came only on day 6.
	{ "name": "Stuttgart", "kind": Config.Kind.INDUSTRY, "lon": 9.18, "lat": 48.78, "demand": 3.0, "tier": 1 },
	{ "name": "Chemiedreieck", "kind": Config.Kind.INDUSTRY, "lon": 12.1, "lat": 51.35, "demand": 3.0, "tier": 1, "label": "left" },
	# Housing, the airport and the data centres: constant demand like industry.
	{ "name": "Frankfurt/Rhein-Main", "kind": Config.Kind.INDUSTRY, "lon": 8.68, "lat": 50.11, "demand": 3.0, "tier": 1, "label": "right" },
	{ "name": "Nürnberg", "kind": Config.Kind.HOUSING, "lon": 11.08, "lat": 49.45, "demand": 2.0, "tier": 1 },
	{ "name": "Rhein-Neckar", "kind": Config.Kind.INDUSTRY, "lon": 8.43, "lat": 49.40, "demand": 4.0, "tier": 2, "label": "left" },
	{ "name": "Wolfsburg", "kind": Config.Kind.INDUSTRY, "lon": 10.78, "lat": 52.42, "demand": 3.0, "tier": 2 },
	{ "name": "Bremen", "kind": Config.Kind.HOUSING, "lon": 8.8, "lat": 53.08, "demand": 2.0, "tier": 2 },
	{ "name": "Dresden", "kind": Config.Kind.HOUSING, "lon": 13.74, "lat": 51.05, "demand": 2.0, "tier": 2 },
	{ "name": "München", "kind": Config.Kind.HOUSING, "lon": 11.58, "lat": 48.14, "demand": 3.0, "tier": 2 },
	{ "name": "Kiel", "kind": Config.Kind.HOUSING, "lon": 10.13, "lat": 54.32, "demand": 1.5, "tier": 3 },
	{ "name": "Rostock", "kind": Config.Kind.HOUSING, "lon": 12.1, "lat": 54.09, "demand": 1.5, "tier": 3 },
	{ "name": "Erfurt", "kind": Config.Kind.HOUSING, "lon": 11.03, "lat": 50.98, "demand": 1.5, "tier": 3 },
	{ "name": "Ingolstadt", "kind": Config.Kind.INDUSTRY, "lon": 11.42, "lat": 48.85, "demand": 3.0, "tier": 3, "label": "right" },
	{ "name": "Freiburg", "kind": Config.Kind.HOUSING, "lon": 7.85, "lat": 47.99, "demand": 1.5, "tier": 3 },
]

## Region of a place for the spawn order: "north", "middle" or "south".
const NORTH_FROM_LAT := 52.0
const SOUTH_BELOW_LAT := 50.0

static func region(place: Dictionary) -> String:
	if place.lat >= NORTH_FROM_LAT:
		return "north"
	if place.lat < SOUTH_BELOW_LAT:
		return "south"
	return "middle"

## Border points for imports (see Config.IMPORT_DAY_GWH). They exist from
## the start and need a line from the player.
const IMPORTS := [
	{ "name": "Import Skandinavien", "lon": 9.3, "lat": 54.75, "label": "right" },
	{ "name": "Import Alpen", "lon": 13.3, "lat": 48.7, "label": "left" },
]

## Lines that exist at the start: [from, to, size].
const START_LINES := [
	["Rheinisches Revier", "Rhein-Ruhr", Config.LineSize.BIG],
	["Lausitz", "Berlin", Config.LineSize.BIG],
]

# --- Queries ---------------------------------------------------------------

static func is_land(p: Vector2) -> bool:
	return Geometry2D.is_point_in_polygon(p, outline())

static func mountain_at(p: Vector2) -> String:
	for m in mountains():
		if Geometry2D.is_point_in_polygon(p, m.poly):
			return m.name
	return ""

static func in_offshore_zone(p: Vector2) -> bool:
	for z in zones():
		if z.get("offshore", false) and p.distance_to(z.center) <= z.radius:
			return true
	return false

## Base yield by latitude: wind is better in the north, sun in the south.
static func _north_share(p: Vector2) -> float:
	var top := project(0, 54.9).y
	var bottom := project(0, 47.4).y
	return clampf((bottom - p.y) / (bottom - top), 0.0, 1.0)

## Yield factor of a wind or solar park at p (1.0 = average site).
static func site_factor(kind: int, p: Vector2) -> float:
	var north := _north_share(p)
	var base := 1.0
	if kind == Config.Kind.WIND:
		base = lerpf(0.45, 1.0, north)
	elif kind == Config.Kind.SOLAR:
		base = lerpf(1.05, 0.7, north)
	else:
		return 1.0
	var best := base
	for z in zones():
		if z.kind != kind:
			continue
		var d: float = p.distance_to(z.center)
		var w := 1.0 - smoothstep(z.radius * 0.55, z.radius, d)
		best = maxf(best, lerpf(base, z.factor, w))
	return best

# --- Line routing ------------------------------------------------------------

static func _segment_hits_poly(a: Vector2, b: Vector2, poly: PackedVector2Array) -> bool:
	if Geometry2D.is_point_in_polygon(a, poly) or Geometry2D.is_point_in_polygon(b, poly):
		return true
	for i in poly.size():
		var c := poly[i]
		var d := poly[(i + 1) % poly.size()]
		if Geometry2D.segment_intersects_segment(a, b, c, d) != null:
			return true
	return false

static func path_blocked_by(path: PackedVector2Array) -> String:
	for m in mountains():
		for i in path.size() - 1:
			if _segment_hits_poly(path[i], path[i + 1], m.poly):
				return m.name
	return ""

## True if any obstacle point lies closer than `clearance` to the path. The
## caller leaves the two ends of the line out of `obstacles`.
static func path_passes_point(path: PackedVector2Array, obstacles: PackedVector2Array, clearance: float) -> bool:
	for o in obstacles:
		for i in path.size() - 1:
			if Geometry2D.get_closest_point_to_segment(o, path[i], path[i + 1]).distance_to(o) < clearance:
				return true
	return false

## Mini-Metro-style route: one diagonal and one straight piece. Tries both
## orders, then a direct line. Returns {path, length, blocked_by, passes_node}.
## `obstacles` are other places the route should not visually run through
## (play-test: Rhein-Ruhr -> Berlin ran straight through Hannover and looked
## connected there). The first candidate that avoids mountains and obstacles
## wins; two extra octilinear shapes (diagonal in the middle, straight in the
## middle) give more ways around a place. If every candidate passes a place,
## the old choice stays: the first one without a mountain.
static func route(a: Vector2, b: Vector2, obstacles := PackedVector2Array(), clearance := Config.ROUTE_NODE_CLEARANCE) -> Dictionary:
	var d := b - a
	var diag := minf(absf(d.x), absf(d.y))
	var diag_vec := Vector2(signf(d.x) * diag, signf(d.y) * diag)
	var straight_vec := d - diag_vec
	var candidates := [
		PackedVector2Array([a, a + diag_vec, b]),
		PackedVector2Array([a, b - diag_vec, b]),
		PackedVector2Array([a, b]),
	]
	var extra := [
		PackedVector2Array([a, a + straight_vec * 0.5, b - straight_vec * 0.5, b]),
		PackedVector2Array([a, a + diag_vec * 0.5, b - diag_vec * 0.5, b]),
	]
	if not obstacles.is_empty():
		# Same order as without obstacles, but the octilinear extras before the direct line.
		for c in [candidates[0], candidates[1], extra[0], extra[1], candidates[2]]:
			if path_blocked_by(c) == "" and not path_passes_point(c, obstacles, clearance):
				return { "path": c, "length": _length(c), "blocked_by": "", "passes_node": false }
	var first_block := ""
	for c in candidates:
		var blocked := path_blocked_by(c)
		if blocked == "":
			return { "path": c, "length": _length(c), "blocked_by": "", "passes_node": path_passes_point(c, obstacles, clearance) }
		if first_block == "":
			first_block = blocked
	return { "path": candidates[0], "length": _length(candidates[0]), "blocked_by": first_block, "passes_node": path_passes_point(candidates[0], obstacles, clearance) }

static func _length(path: PackedVector2Array) -> float:
	var total := 0.0
	for i in path.size() - 1:
		total += path[i].distance_to(path[i + 1])
	return total
