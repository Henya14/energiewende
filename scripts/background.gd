## Scenery around the map board: a wind farm landscape. In a game the light
## follows the game clock (play-testing: with its own loop nobody could tell day
## from night) and the rotors turn with the game's wind. Changes are eased over a
## few seconds, so nothing jumps. Without a game (start screen) it runs its own
## calm loop (Config.BG_CYCLE_SECONDS); "--bg" sets that loop's phase.
extends Node2D

const Config := preload("res://scripts/config.gd")

const W := 1280.0
const H := 720.0
const SUN_POS := Vector2(1170, 110)
const MOON_POS := Vector2(1100, 96)

## Far to near. Turbine x positions sit where the panels leave the view open.
const LAYERS := [
	{ "base": 520.0, "amp": 26.0, "h": 95.0, "xs": [250.0, 1010.0, 1100.0, 1190.0, 1265.0],
		"night": Color("26304a"), "day": Color("a9bfae") },
	{ "base": 590.0, "amp": 30.0, "h": 150.0, "xs": [1050.0, 1215.0],
		"night": Color("1d2539"), "day": Color("8aa592") },
	{ "base": 660.0, "amp": 22.0, "h": 230.0, "xs": [258.0, 1130.0],
		"night": Color("151b2b"), "day": Color("6f8b78") },
]

## Seconds over which light and wind follow a change (time constant).
const EASE_SECONDS := 1.5

var time := 0.0
## Start a bit after noon of the scenery loop, so the start screen is in daylight.
var phase_offset := 0.05
## Set by main.gd. null = no game: own loop and a steady breeze.
var sim = null

var _light := 1.0
var _wind := 0.5
var _eased_sim = null

var _stars: Array = [] # [pos, size, alpha]
var _hills: Array = [] # PackedVector2Array per layer
var _turbines: Array = [] # { pos, s, layer, angle, blink, speed }

func _ready() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 5
	for i in 220:
		_stars.append([Vector2(rng.randf() * W, rng.randf() * 430.0), 1.0 if rng.randf() < 0.9 else 1.8, 0.15 + rng.randf() * 0.45])
	for li in LAYERS.size():
		var L: Dictionary = LAYERS[li]
		var poly := PackedVector2Array([Vector2(0, H)])
		var x := 0.0
		while x <= W:
			poly.append(Vector2(x, _hill(L, x)))
			x += 10.0
		poly.append(Vector2(W, H))
		_hills.append(poly)
		for tx in L.xs:
			var s: float = L.h / 150.0
			_turbines.append({ "pos": Vector2(tx, _hill(L, tx) - L.h), "base": _hill(L, tx), "s": s, "layer": li,
				"angle": rng.randf() * TAU, "blink": rng.randf() * TAU, "speed": rng.randf_range(0.25, 0.45) * (1.0 if rng.randf() < 0.7 else 0.8) })

func _hill(L: Dictionary, x: float) -> float:
	return L.base + sin(x * 0.006 + L.base) * L.amp + sin(x * 0.017 + L.base * 0.3) * L.amp * 0.35

func _process(delta: float) -> void:
	time += delta
	var light := menu_daylight()
	var wind := 0.5
	if sim != null:
		light = game_daylight(sim.hour_of_day())
		wind = sim.wind()
	if sim != _eased_sim:
		# A new game: take its light at once (the menu loop says nothing about it).
		_eased_sim = sim
		_light = light
		_wind = wind
	else:
		var k := 1.0 - exp(-delta / EASE_SECONDS)
		_light = lerpf(_light, light, k)
		_wind = lerpf(_wind, wind, k)
	var spin := rotor_speed(_wind)
	for t in _turbines:
		t.angle = fposmod(t.angle + delta * t.speed * spin, TAU)
	queue_redraw()

## 1 = full day, 0 = full night, eased.
func daylight() -> float:
	return _light

## The start screen's own loop: long calm plateaus, slow dawn and dusk.
func menu_daylight() -> float:
	var p := fposmod(time / Config.BG_CYCLE_SECONDS + phase_offset, 1.0)
	return smoothstep(-0.3, 0.3, cos(TAU * p))

## Light at a game hour: 1 by day, 0 by night. Dawn and dusk take about two
## and a half game hours around 6:00 and 18:00, when the sun (and solar power)
## comes and goes. Shared with the board's night tint.
static func game_daylight(h: float) -> float:
	return smoothstep(4.8, 7.2, h) * (1.0 - smoothstep(16.8, 19.2, h))

## Rotor speed factor for a wind value 0..1: still in a calm, about 1 at an
## average breeze. Shared with the wind parks on the board.
static func rotor_speed(wind: float) -> float:
	return clampf((wind - 0.1) / 0.45, 0.0, 2.0)

func _draw() -> void:
	var day := daylight()
	var dusk := 1.0 - absf(day * 2.0 - 1.0) # peaks halfway through dawn/dusk

	# Sky: top, horizon band, ground haze.
	var top := Color("121a2e").lerp(Color("7fa7c9"), day)
	var mid := Color("2a3550").lerp(Color("cfe0e6"), day).lerp(Color("e8a477"), dusk * 0.55)
	var low := Color("2f3a54").lerp(Color("dde7e4"), day)
	_vgradient(0.0, 540.0, top, mid)
	_vgradient(540.0, H, mid, low)

	if day < 0.98:
		for s in _stars:
			draw_rect(Rect2(s[0], Vector2(s[1], s[1])), Color(0.9, 0.92, 1.0, s[2] * (1.0 - day)))

	# Sun and moon fade and drift a little instead of crossing the sky:
	# the sun sinks to the right, the moon rises on the left, so they never meet.
	if day > 0.02:
		var sp := SUN_POS + Vector2(40, 90) * (1.0 - day)
		for i in 5:
			draw_circle(sp, 26.0 + i * 14.0, Color(1.0, 0.93, 0.7, 0.07 * day))
		draw_circle(sp, 22.0, Color(1.0, 0.92, 0.66, day))
	if day < 0.98:
		var night := 1.0 - day
		var mp := MOON_POS + Vector2(-40, 90) * day
		for i in 5:
			draw_circle(mp, 24.0 + i * 14.0, Color(0.94, 0.92, 0.84, 0.045 * night))
		draw_circle(mp, 20.0, Color(Color("e9e4cf"), night))
		draw_circle(mp + Vector2(9, -6), 18.0, Color(top.lerp(mid, 0.12), night))

	for li in LAYERS.size():
		var L: Dictionary = LAYERS[li]
		var col: Color = L.night.lerp(L.day, day)
		for t in _turbines:
			if t.layer == li:
				_draw_turbine(t, col, day)
		draw_colored_polygon(_hills[li], col)

func _vgradient(y0: float, y1: float, c0: Color, c1: Color) -> void:
	draw_polygon(PackedVector2Array([Vector2(0, y0), Vector2(W, y0), Vector2(W, y1), Vector2(0, y1)]),
		PackedColorArray([c0, c0, c1, c1]))

func _draw_turbine(t: Dictionary, hill_col: Color, day: float) -> void:
	var p: Vector2 = t.pos
	var s: float = t.s
	# Night: a silhouette clearly darker than sky and hills, so the red light
	# always sits on a visible turbine. Day: pale grey, far ones fade into haze.
	var night_col := hill_col.darkened(0.35)
	var col := night_col.lerp(Color("eef1f2").lerp(hill_col, 0.25 + t.layer * 0.1), day)
	draw_colored_polygon(PackedVector2Array([
		Vector2(p.x - 3 * s, t.base), Vector2(p.x - 1.2 * s, p.y), Vector2(p.x + 1.2 * s, p.y), Vector2(p.x + 3 * s, t.base)]), col)
	var nacelle := PackedVector2Array()
	for k in 12:
		var a := k * TAU / 12.0
		nacelle.append(p + Vector2(2 * s + cos(a) * 5 * s, sin(a) * 2.6 * s))
	draw_colored_polygon(nacelle, col)
	# Aviation light on top of the nacelle, drawn before the blades so a
	# passing blade covers it, as on a real turbine.
	var blink := 0.5 + 0.5 * sin(time * 2.2 + t.blink)
	var a_light := blink * (0.2 + 0.8 * (1.0 - day))
	var lp := p + Vector2(2 * s, -2.6 * s)
	draw_circle(lp, 3.0 + s * 1.5, Color(1.0, 0.3, 0.24, 0.16 * a_light))
	draw_circle(lp, 1.2 + s * 0.5, Color(1.0, 0.35, 0.28, a_light))
	var spin: float = t.angle
	var length := 52.0 * s
	for b in 3:
		var a := spin + b * TAU / 3.0
		var blade := PackedVector2Array([Vector2(0, -2.2 * s), Vector2(length * 0.3, -3.0 * s), Vector2(length * 0.7, -1.8 * s),
			Vector2(length, 0), Vector2(length * 0.5, 1.2 * s), Vector2(0, 1.6 * s)])
		draw_colored_polygon(Transform2D(a, p) * blade, col)
	draw_circle(p, 2.4 * s, col.darkened(0.08))
