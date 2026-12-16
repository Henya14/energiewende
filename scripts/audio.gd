## Procedural sound: short effects and a calm ambient pad, all built in code
## (no sound files). Nothing plays before the first click or key press:
## browsers only allow audio after a user gesture.
##
## The effects follow the sim by looking at it once per frame (observe), so
## the build code in main.gd needs no sound calls.
extends Node

const Config := preload("res://scripts/config.gd")

const RATE := 22050
## Pad and wind are low and soft: half the rate is enough and twice as fast to build.
const PAD_RATE := 11025
## Semitones above A2 (110 Hz), four voices each, 10 s per chord:
## Fmaj7 - C(add9) - Am7 - G6.
const CHORDS := [[-4, 3, 7, 12], [3, 10, 17, 19], [0, 7, 10, 15], [-2, 5, 12, 14]]
const CHORD_SECONDS := 10.0
const FADE_SECONDS := 4.0
const PAD_DB := -30.0
const SFX_DB := {
	# Play-test 2: "the sounds are too aggressive, the background is cozy".
	# All effects quieter, the cable and the warning the most.
	"place": -13.0, "line": -12.0, "demolish": -14.0, "warning": -18.0, "chime": -16.0,
}
## A consumer whose blackout ring passes this gets one warning; it is armed
## again once the ring is nearly empty.
const WARN_PRESSURE := 0.35
const WARN_REARM := 0.1
const WARN_COOLDOWN := 12.0

var enabled := true
## Set by the first user input; before that nothing plays.
var unlocked := false
## Last effect asked for (also when muted or locked), for the tests.
var last_effect := ""

var _streams := {}
var _sfx_players: Array = []
var _pad_players: Array = []
var _wind_player: AudioStreamPlayer
var _ambient_on := false
var _chord := -1
var _chord_left := 0.0
var _wind_target := 0.4
var _warn_left := 0.0

# What observe() saw last frame.
var _sim_id := 0
var _built := 0
var _lines := 0
var _big := 0
var _state := ""
var _warned := {}

func _ready() -> void:
	var sfx_bus := _bus("Sfx", [])
	var reverb := AudioEffectReverb.new()
	reverb.room_size = 0.75
	reverb.damping = 0.6
	reverb.wet = 0.35
	reverb.dry = 0.8
	var low := AudioEffectLowPassFilter.new()
	low.cutoff_hz = 1800.0
	var amb_bus := _bus("Ambient", [low, reverb])
	for i in 4:
		var p := AudioStreamPlayer.new()
		p.bus = sfx_bus
		add_child(p)
		_sfx_players.append(p)
	for i in 8:
		var p := AudioStreamPlayer.new()
		p.bus = amb_bus
		p.volume_db = -80.0
		add_child(p)
		_pad_players.append(p)
	_wind_player = AudioStreamPlayer.new()
	_wind_player.bus = amb_bus
	_wind_player.volume_db = -80.0
	add_child(_wind_player)

func _bus(bus_name: String, effects: Array) -> String:
	if AudioServer.get_bus_index(bus_name) == -1:
		AudioServer.add_bus()
		var i := AudioServer.bus_count - 1
		AudioServer.set_bus_name(i, bus_name)
		AudioServer.set_bus_send(i, "Master")
		for e in effects:
			AudioServer.add_bus_effect(i, e)
	return bus_name

func _input(event: InputEvent) -> void:
	if not unlocked and event.is_pressed() and (event is InputEventMouseButton or event is InputEventKey or event is InputEventScreenTouch):
		unlocked = true
		_update_ambient()

func set_enabled(on: bool) -> void:
	enabled = on
	AudioServer.set_bus_mute(0, not on)
	_update_ambient()

func _update_ambient() -> void:
	var want := enabled and unlocked
	if want == _ambient_on:
		return
	_ambient_on = want
	if want:
		_wind_player.stream = _stream("wind")
		_wind_player.play()
		_chord = -1
		_chord_left = 0.0
	else:
		for p in _pad_players:
			p.stop()
			p.volume_db = -80.0
		_wind_player.stop()

func play(effect: String) -> void:
	last_effect = effect
	if not (enabled and unlocked and is_inside_tree()):
		return
	var player: AudioStreamPlayer = _sfx_players[0]
	for p in _sfx_players:
		if not p.playing:
			player = p
			break
	player.stream = _stream(effect)
	player.volume_db = SFX_DB.get(effect, -12.0)
	player.pitch_scale = randf_range(0.96, 1.04) if effect in ["place", "line", "demolish"] else 1.0
	player.play()

# --- Watching the sim ----------------------------------------------------------------

## Plays the effect for what changed since the last frame. A new sim (new
## game or loaded game) only sets the baseline.
func observe(sim) -> void:
	if sim == null:
		return
	var built := 0
	var lines := 0
	var big := 0
	for n in sim.nodes.values():
		if not n.is_consumer():
			built += 1
	for l in sim.lines.values():
		if not l.auto:
			lines += 1
			if l.size == Config.LineSize.BIG:
				big += 1
	var fresh: bool = sim.get_instance_id() != _sim_id
	if not fresh:
		if built > _built:
			play("place")
		elif lines > _lines or (lines == _lines and big > _big):
			play("line")
		elif built < _built or lines < _lines:
			play("demolish")
		if sim.state != _state and sim.state in ["upgrade", "won"]:
			play("chime")
	_sim_id = sim.get_instance_id()
	_built = built
	_lines = lines
	_big = big
	_state = sim.state
	if fresh:
		_warned.clear()
	_check_warnings(sim, fresh)
	_wind_target = sim.wind() if sim.state == "running" else 0.3

func _check_warnings(sim, quiet: bool) -> void:
	var warn := false
	for n in sim.nodes.values():
		if not n.is_consumer():
			continue
		if n.pressure >= WARN_PRESSURE and not _warned.has(n.id):
			_warned[n.id] = true
			warn = true
		elif n.pressure < WARN_REARM:
			_warned.erase(n.id)
	if warn and not quiet and _warn_left <= 0.0:
		_warn_left = WARN_COOLDOWN
		play("warning")

func _process(delta: float) -> void:
	_warn_left -= delta
	if not _ambient_on:
		return
	_chord_left -= delta
	if _chord_left <= 0.0:
		_chord_left = CHORD_SECONDS
		_next_chord()
	# Wind layer follows the wind in the game, slowly.
	var target := linear_to_db(0.012 + 0.06 * _wind_target)
	_wind_player.volume_db = lerpf(_wind_player.volume_db, target, clampf(delta * 0.5, 0.0, 1.0))
	_wind_player.pitch_scale = lerpf(_wind_player.pitch_scale, 0.85 + 0.3 * _wind_target, clampf(delta * 0.3, 0.0, 1.0))

## Fades the old chord out and the next one in, on the other half of the players.
func _next_chord() -> void:
	_chord = (_chord + 1) % CHORDS.size()
	var half := (_chord % 2) * 4
	var tone := _stream("pad")
	for i in 8:
		var p: AudioStreamPlayer = _pad_players[i]
		if i >= half and i < half + 4:
			var semis: int = CHORDS[_chord][i - half]
			p.stream = tone
			p.pitch_scale = pow(2.0, semis / 12.0)
			p.volume_db = -60.0
			p.play(randf() * 1.5)
			# Higher voices softer, so the chord sits low and calm.
			create_tween().tween_property(p, "volume_db", PAD_DB - 1.5 * (i - half), FADE_SECONDS)
		elif p.playing:
			var tw := create_tween()
			tw.tween_property(p, "volume_db", -60.0, FADE_SECONDS)
			tw.tween_callback(p.stop)

# --- Building the sounds ------------------------------------------------------------

func _stream(sound: String) -> AudioStreamWAV:
	if not _streams.has(sound):
		_streams[sound] = make(sound)
	return _streams[sound]

## Builds one sound. Public for the tests.
static func make(sound: String) -> AudioStreamWAV:
	match sound:
		"place":
			# Wooden piece set on the board: a short knock, then a smaller one.
			return _wav(_mix([_knock(0.26, 0.0, 190.0, 1.0), _knock(0.26, 0.07, 230.0, 0.35)]), RATE)
		"line":
			# Cable pulled tight: two plucked notes, a fifth apart.
			# Lower and softer than before (a fourth lower, rounder attack).
			return _wav(_mix([_pluck(0.6, 0.0, 220.0, 0.7), _pluck(0.6, 0.09, 330.0, 0.5)]), RATE)
		"demolish":
			return _wav(_mix([_thud(0.35), _knock(0.35, 0.02, 140.0, 0.5)]), RATE)
		"warning":
			# A low, slow two-note hint instead of a beep.
			return _wav(_mix([_tone(0.9, 0.0, 392.0, 0.22, 0.45), _tone(0.9, 0.26, 329.6, 0.3, 0.45)]), RATE)
		"chime":
			return _wav(_mix([_bell(1.8, 0.0, 659.3, 0.45), _bell(1.8, 0.13, 784.0, 0.4), _bell(1.8, 0.26, 1046.5, 0.38)]), RATE)
		"pad":
			return _wav(_pad(), PAD_RATE, true)
		"wind":
			return _wav(_wind(), PAD_RATE, true)
	return _wav(PackedFloat32Array([0.0]), RATE)

static func _wav(samples: PackedFloat32Array, rate: int, loop := false) -> AudioStreamWAV:
	var bytes := PackedByteArray()
	bytes.resize(samples.size() * 2)
	for i in samples.size():
		bytes.encode_s16(i * 2, int(clampf(samples[i], -1.0, 1.0) * 32767.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = rate
	w.stereo = false
	w.data = bytes
	if loop:
		w.loop_mode = AudioStreamWAV.LOOP_FORWARD
		w.loop_begin = 0
		w.loop_end = samples.size()
	return w

static func _mix(parts: Array) -> PackedFloat32Array:
	var out: PackedFloat32Array = parts[0]
	for k in range(1, parts.size()):
		for i in out.size():
			out[i] += parts[k][i]
	return out

static func _buf(seconds: float) -> PackedFloat32Array:
	var b := PackedFloat32Array()
	b.resize(int(seconds * RATE))
	return b

## Struck wood: a few damped modes and a click of noise.
static func _knock(len_s: float, at: float, f: float, amp: float) -> PackedFloat32Array:
	var b := _buf(len_s)
	var start := int(at * RATE)
	var lp := 0.0
	for i in range(start, b.size()):
		var t := float(i - start) / RATE
		var v := sin(TAU * f * t) * exp(-t / 0.045) * 0.7
		v += sin(TAU * f * 2.31 * t) * exp(-t / 0.025) * 0.35
		v += sin(TAU * f * 5.4 * t) * exp(-t / 0.01) * 0.2
		lp += (randf_range(-1.0, 1.0) - lp) * 0.35
		v += lp * exp(-t / 0.004) * 0.25 # less click
		b[i] = v * amp * 0.8
	return b

## Karplus-Strong string: noise in a short delay line that averages itself.
static func _pluck(len_s: float, at: float, f: float, amp: float) -> PackedFloat32Array:
	var b := _buf(len_s)
	var n := int(RATE / f)
	var ring := PackedFloat32Array()
	var lp := 0.0
	for i in n:
		lp += (randf_range(-1.0, 1.0) - lp) * 0.3 # darker noise: a softer pluck
		ring.append(lp * 2.0)
	var start := int(at * RATE)
	for i in range(start, b.size()):
		var k := (i - start) % n
		var v := ring[k]
		ring[k] = 0.5 * (v + ring[(k + 1) % n]) * 0.993
		b[i] = v * amp * 0.5
	return b

## Low falling thump with a puff of noise: something taken off the board.
static func _thud(len_s: float) -> PackedFloat32Array:
	var b := _buf(len_s)
	var phase := 0.0
	var lp := 0.0
	for i in b.size():
		var t := float(i) / RATE
		phase += TAU * lerpf(150.0, 70.0, minf(t / 0.2, 1.0)) / RATE
		lp += (randf_range(-1.0, 1.0) - lp) * 0.08
		b[i] = (sin(phase) * exp(-t / 0.09) * 0.8 + lp * exp(-t / 0.06) * 1.2) * 0.8
	return b

## Soft sine with a gentle attack and a little third harmonic.
static func _tone(len_s: float, at: float, f: float, dur: float, amp: float) -> PackedFloat32Array:
	var b := _buf(len_s)
	var start := int(at * RATE)
	for i in range(start, mini(b.size(), start + int((dur + 0.5) * RATE))):
		var t := float(i - start) / RATE
		var env := minf(t / 0.06, 1.0) * (1.0 if t < dur else exp(-(t - dur) / 0.12))
		b[i] = (sin(TAU * f * t) + 0.05 * sin(TAU * f * 2.0 * t)) * env * amp
	return b

## Bell: inharmonic partials, the high ones die first.
static func _bell(len_s: float, at: float, f: float, amp: float) -> PackedFloat32Array:
	var b := _buf(len_s)
	var start := int(at * RATE)
	var partials := [[1.0, 1.0, 0.9], [2.0, 0.5, 0.5], [2.76, 0.35, 0.3], [5.4, 0.15, 0.12]]
	for i in range(start, b.size()):
		var t := float(i - start) / RATE
		var v := 0.0
		for p in partials:
			v += sin(TAU * f * p[0] * t) * p[1] * exp(-t / p[2])
		b[i] = v * amp * minf(t / 0.003, 1.0) * 0.6
	return b

## Two seconds of a soft A2, two slightly detuned voices (slow beating).
## 110 Hz and 110.5 Hz both fit a whole number of cycles in 2 s, so the loop
## has no click.
static func _pad() -> PackedFloat32Array:
	var b := PackedFloat32Array()
	b.resize(PAD_RATE * 2)
	for i in b.size():
		var t := float(i) / PAD_RATE
		var v := 0.0
		for f in [110.0, 110.5]:
			v += sin(TAU * f * t) + 0.22 * sin(TAU * 2.0 * f * t) + 0.06 * sin(TAU * 3.0 * f * t)
		b[i] = v * 0.4
	return b

## Four seconds of filtered noise; the end fades into the start so it loops.
static func _wind() -> PackedFloat32Array:
	var n := PAD_RATE * 4
	var fade := PAD_RATE / 2
	var raw := PackedFloat32Array()
	raw.resize(n + fade)
	var a := 0.0
	var c := 0.0
	for i in raw.size():
		a += (randf_range(-1.0, 1.0) - a) * 0.06
		c += (a - c) * 0.12
		var gust := 0.75 + 0.25 * sin(TAU * float(i) / (n + fade) * 3.0)
		raw[i] = c * 3.0 * gust
	var out := raw.slice(0, n)
	for i in fade:
		var t := float(i) / fade
		out[i] = raw[i] * t + raw[n + i] * (1.0 - t)
	# Random noise could now and then reach full scale and clip: scale the
	# loudest sample to 0.8 (the level is set by the player volume anyway).
	var peak := 0.001
	for v in out:
		peak = maxf(peak, absf(v))
	for i in out.size():
		out[i] *= 0.8 / peak
	return out
