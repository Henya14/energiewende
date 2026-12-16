## Save game and settings as JSON files in user://.
##
## The sim is serialized generically: every script variable of the sim and of
## the objects it holds (PowerNode, PowerLine, the RNG, the noise), read via
## get_property_list(). A field added to the sim later is saved and loaded
## without touching this file.
##
## JSON has only one number type and no vectors, so values are tagged:
## float -> number (or {"f64": hex} when the text would not be exact), int -> {"int": "123"} (as text, so 64-bit
## RNG states survive), Vector2 -> {"vec2": [x, y]}, PackedVector2Array ->
## {"vec2s": [x0, y0, x1, ...]}, Dictionary -> {"dict": [[key, value], ...]}
## (keys can be ints), Object -> {"obj": script path or class, "props": {...}}.
##
## Web: user:// lives in IndexedDB. Godot 4 copies it there by itself in the
## frame after a file opened for writing is closed (OS_Web file close callback
## -> FS.syncfs), so closing the file is all a write needs.
extends RefCounted

const Sim := preload("res://scripts/sim/sim.gd")

## A save with another version is ignored (new game), never half-loaded.
const VERSION := 1
const PATH := "user://savegame.json"
const SETTINGS_PATH := "user://settings.json"
const DEFAULT_SETTINGS := { "sound": true }
## Not saved: the undo journal points at objects by identity (cleared on
## load), events are UI messages already shown.
const SKIP := ["journal", "events", "_spawn_pos_cache"]
## Only these may be created from a file.
const SCRIPT_DIR := "res://scripts/sim/"
const ENGINE_CLASSES := ["RandomNumberGenerator", "FastNoiseLite"]
const STATES := ["running", "upgrade", "lost", "won"]

# --- Game ------------------------------------------------------------------------

static func to_json(sim: Sim) -> String:
	return JSON.stringify({ "version": VERSION, "sim": encode(sim) }, "", false, true)

## The sim from a save text, or null if the text is not a usable save of this
## version. Never changes anything outside the new sim.
static func from_json(text: String) -> Sim:
	var json := JSON.new()
	if json.parse(text) != OK or not json.data is Dictionary:
		return null
	var data: Dictionary = json.data
	if typeof(data.get("version")) != TYPE_FLOAT or data.version != VERSION:
		return null
	var dec := Decoder.new()
	var s = dec.value(data.get("sim"))
	if dec.error != "" or not s is Sim or not _plausible(s):
		return null
	s.journal.clear()
	s.events.clear()
	s.add_missing_imports() # saves from before the imports existed
	return s

static func save_game(sim: Sim, path := PATH) -> bool:
	return write_atomic(path, to_json(sim))

static func load_game(path := PATH) -> Sim:
	if not FileAccess.file_exists(path):
		return null
	return from_json(FileAccess.get_file_as_string(path))

## Writes a temp file, reads it back, then renames it over the old file. A
## crash or a full disk before the rename leaves the old file as it was.
static func write_atomic(path: String, text: String) -> bool:
	var tmp := path + ".tmp"
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null:
		return false
	var stored := f.store_string(text)
	f.close() # also flushes; on the web this schedules the IndexedDB sync
	if not stored or FileAccess.get_file_as_string(tmp) != text:
		DirAccess.remove_absolute(tmp)
		return false
	return DirAccess.rename_absolute(tmp, path) == OK

## Catches saves that parse but would break the game (hand-edited, or from a
## build whose fields meant something else).
static func _plausible(s: Sim) -> bool:
	if not s.state in STATES or s.nodes.is_empty():
		return false
	for id in s.nodes:
		if not s.nodes[id] is Sim.PowerNode or s.nodes[id].id != id:
			return false
	for id in s.lines:
		var l = s.lines[id]
		if not l is Sim.PowerLine or l.id != id or not s.nodes.has(l.a) or not s.nodes.has(l.b):
			return false
	return true

# --- Settings --------------------------------------------------------------------

static func load_settings(path := SETTINGS_PATH) -> Dictionary:
	var out := DEFAULT_SETTINGS.duplicate()
	if not FileAccess.file_exists(path):
		return out
	var json := JSON.new()
	var data = json.data if json.parse(FileAccess.get_file_as_string(path)) == OK else null
	if data is Dictionary:
		for key in out:
			if typeof(data.get(key)) == typeof(out[key]):
				out[key] = data[key]
	return out

static func save_settings(settings: Dictionary, path := SETTINGS_PATH) -> bool:
	return write_atomic(path, JSON.stringify(settings))

# --- Encoding --------------------------------------------------------------------

static func encode(v: Variant) -> Variant:
	match typeof(v):
		TYPE_NIL, TYPE_BOOL, TYPE_STRING:
			return v
		TYPE_STRING_NAME:
			return { "sname": String(v) }
		TYPE_INT:
			return { "int": str(v) }
		TYPE_FLOAT:
			# Godot's float text is not always exact in the last digit; then
			# the bits go in as hex, so a loaded game plays on identically.
			if is_finite(v) and JSON.stringify(v, "", false, true).to_float() == v:
				return v
			return { "f64": PackedFloat64Array([v]).to_byte_array().hex_encode() }
		TYPE_VECTOR2:
			return { "vec2": [v.x, v.y] }
		TYPE_PACKED_VECTOR2_ARRAY:
			var flat := []
			for p in v:
				flat.append(p.x)
				flat.append(p.y)
			return { "vec2s": flat }
		TYPE_ARRAY:
			var out := []
			for x in v:
				out.append(encode(x))
			return out
		TYPE_DICTIONARY:
			var pairs := []
			for key in v:
				pairs.append([encode(key), encode(v[key])])
			return { "dict": pairs }
		TYPE_OBJECT:
			return _encode_object(v)
	# Colors, rects and other engine values in Godot's own text form.
	return { "var": var_to_str(v) }

static func _encode_object(o: Object) -> Variant:
	if o == null:
		return null
	var script: Script = o.get_script()
	var usage := PROPERTY_USAGE_SCRIPT_VARIABLE if script else PROPERTY_USAGE_STORAGE
	var props := {}
	for p in o.get_property_list():
		if Decoder.wanted(p, usage):
			props[p.name] = encode(o.get(p.name))
	return { "obj": script.resource_path if script else o.get_class(), "props": props }

## Turns tagged JSON back into values. The first problem sets error and
## everything after it returns null, so a broken file yields no sim at all.
class Decoder:
	var error := ""

	## Which properties of an object belong in a save.
	static func wanted(p: Dictionary, usage: int) -> bool:
		return p.usage & usage != 0 and not p.name in SKIP and p.name != "script" and not p.name.begins_with("resource_")

	func fail(msg: String) -> Variant:
		if error == "":
			error = msg
		return null

	func value(j: Variant) -> Variant:
		if error != "":
			return null
		match typeof(j):
			TYPE_NIL, TYPE_BOOL, TYPE_STRING, TYPE_FLOAT:
				return j
			TYPE_INT:
				return float(j) # ints are always tagged; a bare number is a float
			TYPE_ARRAY:
				var out := []
				for x in j:
					out.append(value(x))
				return out
			TYPE_DICTIONARY:
				return _tagged(j)
		return fail("unknown JSON value")

	func _tagged(d: Dictionary) -> Variant:
		if d.has("obj"):
			if typeof(d.obj) != TYPE_STRING or not d.get("props") is Dictionary:
				return fail("bad object")
			return _object(d.obj, d.props)
		if d.size() != 1:
			return fail("bad tag")
		var tag: String = d.keys()[0]
		var v = d[tag]
		match tag:
			"int":
				if typeof(v) == TYPE_STRING and v.is_valid_int():
					return v.to_int()
			"f64":
				if typeof(v) == TYPE_STRING and v.length() == 16:
					var bytes: PackedByteArray = v.hex_decode()
					if bytes.size() == 8:
						return bytes.to_float64_array()[0]
			"sname":
				if typeof(v) == TYPE_STRING:
					return StringName(v)
			"vec2":
				if _numbers(v, 2):
					return Vector2(v[0], v[1])
			"vec2s":
				if _numbers(v, -1) and v.size() % 2 == 0:
					var pts := PackedVector2Array()
					for i in range(0, v.size(), 2):
						pts.append(Vector2(v[i], v[i + 1]))
					return pts
			"dict":
				if v is Array:
					var out := {}
					for pair in v:
						if not pair is Array or pair.size() != 2:
							return fail("bad pair")
						out[value(pair[0])] = value(pair[1])
					return out
			"var":
				# str_to_var can build objects; a save never needs that.
				if typeof(v) == TYPE_STRING and not "Object(" in v and not "Resource(" in v:
					return str_to_var(v)
		return fail("bad %s" % tag)

	func _numbers(v: Variant, count: int) -> bool:
		if not v is Array or (count >= 0 and v.size() != count):
			return false
		for x in v:
			if typeof(x) != TYPE_FLOAT:
				return false
		return true

	func _object(type: String, props: Dictionary) -> Variant:
		var o: Object
		var usage := PROPERTY_USAGE_SCRIPT_VARIABLE
		if type.begins_with(SCRIPT_DIR) and type.ends_with(".gd") and not ".." in type and ResourceLoader.exists(type):
			var script = load(type)
			if not script is GDScript or not script.can_instantiate():
				return fail("bad script")
			o = script.new()
		elif type in ENGINE_CLASSES:
			o = ClassDB.instantiate(type)
			usage = PROPERTY_USAGE_STORAGE
		else:
			return fail("not allowed: " + type)
		var known := {}
		for p in o.get_property_list():
			if wanted(p, usage):
				known[p.name] = true
		# Saved order: an RNG gets its seed before its state.
		for key in props:
			if not known.has(key):
				continue # field removed since this save was written
			var v = value(props[key])
			if error != "":
				return null
			if not _assign(o, key, v):
				return fail("type of %s.%s" % [type, key])
		return o

	## Sets o.key = v if the types fit the field (typed arrays and dicts keep
	## their type). False if they do not.
	func _assign(o: Object, key: String, v: Variant) -> bool:
		var cur = o.get(key)
		var t := typeof(cur)
		if t != TYPE_NIL:
			if t == TYPE_FLOAT and typeof(v) == TYPE_INT:
				v = float(v)
			if typeof(v) != t:
				return false
			if t == TYPE_ARRAY and cur.is_typed():
				var arr: Array = cur.duplicate()
				arr.clear()
				arr.assign(v)
				if arr.size() != v.size():
					return false
				v = arr
			elif t == TYPE_DICTIONARY and cur.is_typed():
				var dict: Dictionary = cur.duplicate()
				dict.clear()
				dict.assign(v)
				if dict.size() != v.size():
					return false
				v = dict
			elif t == TYPE_OBJECT and (cur.get_class() != v.get_class() or cur.get_script() != v.get_script()):
				return false
		o.set(key, v)
		return t == TYPE_NIL or typeof(o.get(key)) == t
