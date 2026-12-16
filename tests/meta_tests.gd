## Tests for save/load, settings, credits and sound. Run from run_tests.gd
## (uses its check helper), so the suite stays one command.
extends RefCounted

const Config := preload("res://scripts/config.gd")
const Geo := preload("res://scripts/geo.gd")
const Sim := preload("res://scripts/sim/sim.gd")
const SaveGame := preload("res://scripts/save_game.gd")
const Audio := preload("res://scripts/audio.gd")
const Menu := preload("res://scripts/ui/menu.gd")
const K := Config.Kind

const TEST_PATH := "user://test_savegame.json"
const TEST_SETTINGS := "user://test_settings.json"

var t # the test runner (check)

func run(runner) -> void:
	t = runner
	for name in [
		"test_save_round_trip_gives_identical_sim",
		"test_loaded_game_plays_on_identically",
		"test_save_in_upgrade_state_keeps_the_choices",
		"test_corrupt_or_foreign_saves_are_ignored",
		"test_atomic_write_replaces_old_file_and_leaves_no_temp",
		"test_failed_write_keeps_the_old_save",
		"test_settings_round_trip_and_defaults",
		"test_credits_card_and_credits_md_agree",
		"test_sounds_are_built_and_effects_follow_the_sim",
		"test_menu_flow_pauses_saves_and_resumes",
	]:
		call(name)
	for p in [TEST_PATH, TEST_PATH + ".tmp", TEST_SETTINGS]:
		if FileAccess.file_exists(p):
			DirAccess.remove_absolute(p)

func check(cond: bool, msg: String) -> void:
	t.check(cond, msg)

## A real game with player builds, spawns, an upgrade and a few hours played.
func _played_sim(mode := Config.Mode.TOKENS) -> Sim:
	var s := Sim.new()
	s.start(mode, 11)
	s.inventory.line_big = s.inventory.get("line_big", 0) + 2
	var ruhr := -1
	for n in s.nodes.values():
		if n.name == "Rhein-Ruhr":
			ruhr = n.id
	var w: Dictionary = s.place(K.WIND, Geo.project(8.3, 53.55))
	var w2: Dictionary = s.place(K.WIND, Geo.project(8.3, 53.55) + Vector2(24, 4)) # close: auto link
	var hub: Dictionary = s.place(K.HUB, Geo.project(8.0, 52.4))
	if w.ok and hub.ok:
		s.build_line(w.node_id, hub.node_id, Config.LineSize.BIG)
	if hub.ok:
		s.build_line(hub.node_id, ruhr, Config.LineSize.SMALL)
	check(w.ok and w2.ok and hub.ok, "test setup builds parks and a hub")
	_play(s, 30.0)
	return s

## Advances in steps, takes an upgrade at each day end and connects new
## areas to their nearest neighbour, like a (simple) player would.
func _play(s: Sim, hours: float) -> void:
	var end := s.hour_total + hours
	var guard := 0
	while s.hour_total < end and guard < 2000 and s.state in ["running", "upgrade"]:
		# This player only connects areas and builds no supply; it is here to
		# test saving, not balance. Both copies are kept alive the same way.
		for n in s.nodes.values():
			n.pressure = minf(n.pressure, 0.5)
		if s.state == "upgrade":
			s.choose_upgrade(0, 1)
		s.advance(0.37)
		_connect_new_areas(s)
		guard += 1

func _connect_new_areas(s: Sim) -> void:
	for n in s.nodes.values():
		if not n.is_consumer() or s.lines.values().any(func(l): return l.a == n.id or l.b == n.id):
			continue
		var best := -1
		var best_d := INF
		for m in s.nodes.values():
			var d: float = m.pos.distance_to(n.pos)
			if m.id != n.id and d < best_d and s.line_preview(n.id, m.id, Config.LineSize.BIG).reason in ["", "Kein Vorrat mehr: Upgrades bringen Nachschub"]:
				best_d = d
				best = m.id
		if best != -1:
			s.inventory.line_big = s.inventory.get("line_big", 0) + 1
			s.build_line(n.id, best, Config.LineSize.BIG)

func test_save_round_trip_gives_identical_sim() -> void:
	print("save round trip")
	var a := _played_sim()
	check(SaveGame.save_game(a, TEST_PATH), "save written")
	var b := SaveGame.load_game(TEST_PATH)
	check(b != null, "save loads")
	if b == null:
		return
	check(SaveGame.to_json(b) == SaveGame.to_json(a), "loaded sim serializes exactly like the original")
	# Spot checks that do not rely on the serializer itself.
	check(b.nodes.size() == a.nodes.size() and b.lines.size() == a.lines.size(), "same nodes and lines")
	check(b.hour_total == a.hour_total and b.co2_used == a.co2_used and b.money == a.money, "same time, CO2 and money")
	check(b.rng.state == a.rng.state and b.rng.seed == a.rng.seed and b.noise.seed == a.noise.seed, "same RNG state and noise seed")
	check(b.wind() == a.wind(), "same wind")
	check(b.inventory == a.inventory and typeof(b.inventory.line_small) == TYPE_INT, "inventory keeps int counts")
	check(b._next_id == a._next_id and b.spawn_pool == a.spawn_pool and b.next_spawn_at == a.next_spawn_at, "same spawn plan and ids")
	for id in a.lines:
		var la = a.lines[id]
		var lb = b.lines[id]
		check(lb.path == la.path and lb.auto == la.auto and lb.capacity == la.capacity and lb.flow_by_source == la.flow_by_source, "line %d identical" % id)
	for id in a.nodes:
		check(b.nodes[id].pos == a.nodes[id].pos and b.nodes[id].pressure == a.nodes[id].pressure, "node %d identical" % id)
	check(b.journal.is_empty() and b.undo_label() == "", "undo journal is not loaded")

func test_loaded_game_plays_on_identically() -> void:
	print("loaded game plays on identically")
	for mode in [Config.Mode.TOKENS, Config.Mode.MONEY]:
		var a := _played_sim(mode)
		var b := SaveGame.from_json(SaveGame.to_json(a))
		check(b != null, "mode %d loads" % mode)
		if b == null:
			continue
		_play(a, 50.0)
		_play(b, 50.0)
		check(a.hour_total > 70.0, "the game got past day 3 (hour %.1f)" % a.hour_total)
		check(b.hour_total == a.hour_total and b.total_green == a.total_green and b.co2_used == a.co2_used, "same totals after 50 h")
		check(b.nodes.size() == a.nodes.size() and b.rng.state == a.rng.state and b.state == a.state, "same spawns and RNG after 50 h")
		check(SaveGame.to_json(b) == SaveGame.to_json(a), "whole state identical after 50 h (mode %d)" % mode)

func test_save_in_upgrade_state_keeps_the_choices() -> void:
	print("save in upgrade state")
	var a := _played_sim(Config.Mode.MONEY)
	var guard := 0
	while a.state == "running" and guard < 2000:
		for n in a.nodes.values():
			n.pressure = minf(n.pressure, 0.5) # see _play
		a.advance(0.25)
		_connect_new_areas(a)
		guard += 1
	check(a.state == "upgrade", "day end reached")
	var b := SaveGame.from_json(SaveGame.to_json(a))
	check(b != null and b.state == "upgrade" and b.upgrade_choices == a.upgrade_choices and b.supply_choices == a.supply_choices, "upgrade choices survive")
	if b != null:
		a.choose_upgrade(1, 0)
		b.choose_upgrade(1, 0)
		check(b.state == "running" and SaveGame.to_json(b) == SaveGame.to_json(a), "same pick gives the same game")

func _write(text: String) -> void:
	var f := FileAccess.open(TEST_PATH, FileAccess.WRITE)
	f.store_string(text)
	f.close()

func test_corrupt_or_foreign_saves_are_ignored() -> void:
	print("corrupt saves are ignored")
	var good := SaveGame.to_json(_played_sim())
	var bad := {
		"garbage": "§$%&/ nicht json",
		"empty": "",
		"truncated": good.substr(0, good.length() / 2),
		"other version": good.replace("\"version\":1", "\"version\":999"),
		"no version": good.replace("\"version\":1,", ""),
		"array": "[1,2,3]",
		"foreign script": good.replace("res://scripts/sim/power_node.gd", "res://scripts/main.gd"),
		"path escape": good.replace("res://scripts/sim/power_node.gd", "res://scripts/sim/../main.gd"),
		"engine class": good.replace("\"RandomNumberGenerator\"", "\"FileAccess\""),
		"wrong type": good.replace("\"state\":\"running\"", "\"state\":{\"int\":\"5\"}"),
		"bad int": good.replace("{\"int\":\"", "{\"int\":\"x"),
		"unknown state": good.replace("\"state\":\"running\"", "\"state\":\"party\""),
	}
	check(good.contains("\"version\":1,") and good.contains("\"state\":\"running\""), "test strings match the format")
	for name in bad:
		check(SaveGame.from_json(bad[name]) == null, "%s is ignored" % name)
		_write(bad[name])
		check(SaveGame.load_game(TEST_PATH) == null, "%s file is ignored" % name)
	check(SaveGame.load_game("user://does_not_exist.json") == null, "missing file gives no game")
	# A field the current code does not know (save from a newer build of the
	# same version) is skipped, the rest loads.
	var extra := good.replace("\"props\":{", "\"props\":{\"from_the_future\":1.5,")
	check(SaveGame.from_json(extra) != null, "unknown fields are skipped")

func test_atomic_write_replaces_old_file_and_leaves_no_temp() -> void:
	print("atomic write")
	check(SaveGame.write_atomic(TEST_PATH, "alt"), "first write")
	check(SaveGame.write_atomic(TEST_PATH, "neu"), "second write")
	check(FileAccess.get_file_as_string(TEST_PATH) == "neu", "new content replaced the old")
	check(not FileAccess.file_exists(TEST_PATH + ".tmp"), "no temp file left")

## A crash mid-write is a broken temp file: the save itself is untouched.
func test_failed_write_keeps_the_old_save() -> void:
	print("failed write keeps the old save")
	var s := _played_sim()
	check(SaveGame.save_game(s, TEST_PATH), "save written")
	var before := FileAccess.get_file_as_string(TEST_PATH)
	var f := FileAccess.open(TEST_PATH + ".tmp", FileAccess.WRITE)
	f.store_string(before.substr(0, 100)) # what a crash would leave behind
	f.close()
	check(SaveGame.load_game(TEST_PATH) != null, "old save still loads next to a broken temp file")
	check(not SaveGame.write_atomic("user://no_such_dir/x/save.json", before), "write into a missing folder fails")
	check(FileAccess.get_file_as_string(TEST_PATH) == before, "old save unchanged")
	DirAccess.remove_absolute(TEST_PATH + ".tmp")

func test_settings_round_trip_and_defaults() -> void:
	print("settings")
	if FileAccess.file_exists(TEST_SETTINGS):
		DirAccess.remove_absolute(TEST_SETTINGS)
	check(SaveGame.load_settings(TEST_SETTINGS).sound == true, "sound on by default")
	check(SaveGame.save_settings({ "sound": false }, TEST_SETTINGS), "settings written")
	check(SaveGame.load_settings(TEST_SETTINGS).sound == false, "sound off remembered")
	SaveGame.write_atomic(TEST_SETTINGS, "{\"sound\": \"kaputt\"")
	check(SaveGame.load_settings(TEST_SETTINGS).sound == true, "broken settings fall back to defaults")

func test_credits_card_and_credits_md_agree() -> void:
	print("credits in sync")
	var md := FileAccess.get_file_as_string("res://CREDITS.md")
	for name in ["Fraunces", "Nunito", "SIL Open Font License", "Google Fonts", "Godot Engine", "MIT", "im Spiel erzeugt", "Henrik Élő"]:
		var on_card := false
		for section in Menu.CREDITS:
			for line in section[1]:
				on_card = on_card or line.contains(name)
		check(on_card, "credits card names %s" % name)
		check(md.contains(name), "CREDITS.md names %s" % name)

func test_sounds_are_built_and_effects_follow_the_sim() -> void:
	print("sounds")
	for sound in ["place", "line", "demolish", "warning", "chime", "pad", "wind"]:
		var w: AudioStreamWAV = Audio.make(sound)
		check(w.data.size() > 2000, "%s has samples" % sound)
		var peak := 0
		for i in range(0, w.data.size(), 2):
			peak = maxi(peak, absi(w.data.decode_s16(i)))
		check(peak > 3000 and peak < 32767, "%s is audible and does not clip (peak %d)" % [sound, peak])
	check(Audio.make("pad").loop_mode == AudioStreamWAV.LOOP_FORWARD, "pad loops")
	var a := Audio.new()
	var s := Sim.new()
	s.start(Config.Mode.TOKENS, 3)
	a.observe(s)
	check(a.last_effect == "", "a new game is only the baseline")
	var w: Dictionary = s.place(K.WIND, Geo.project(8.3, 53.55))
	a.observe(s)
	check(a.last_effect == "place", "placing a park knocks")
	var any: int = s.nodes.keys().filter(func(id): return s.nodes[id].is_consumer())[0]
	s.build_line(w.node_id, any, Config.LineSize.SMALL)
	a.last_effect = ""
	a.observe(s)
	check(a.last_effect == "line", "building a line plucks")
	s.remove_node(w.node_id)
	a.observe(s)
	check(a.last_effect == "demolish", "demolishing thuds")
	a.last_effect = ""
	s.nodes[any].pressure = 0.5
	a.observe(s)
	check(a.last_effect == "warning", "a consumer near blackout warns")
	a.last_effect = ""
	a.observe(s)
	check(a.last_effect == "", "it warns once, not every frame")
	check(not a.unlocked, "nothing is unlocked without user input")
	a.free()

## The menu driven like a player would, on the real main scene.
func test_menu_flow_pauses_saves_and_resumes() -> void:
	print("menu flow")
	var main = load("res://scenes/main.tscn").instantiate()
	t.root.add_child(main)
	var menu = main.menu
	menu.autosave = false
	menu.save_path = TEST_PATH
	var saved := _played_sim()
	SaveGame.save_game(saved, TEST_PATH)
	menu.open_start()
	check(menu.is_open() and menu._saved != null, "start menu offers the saved game")
	main.use_sim(menu._saved, "geladen")
	check(main.sim != null and main.sim.hour_total == saved.hour_total and not menu.is_open() and main.speed == 0, "Weiterspielen loads the save, paused")
	main._on_speed_selected(2)
	menu.open_game_menu()
	check(menu.is_open() and main.speed == 0, "Menü pauses the game")
	main.sim.money += 0.0
	DirAccess.remove_absolute(TEST_PATH)
	menu._save_pressed()
	check(SaveGame.load_game(TEST_PATH) != null, "Speichern writes a loadable save")
	menu._resume()
	check(not menu.is_open() and main.speed == 2, "Weiterspielen resumes at the old speed")
	menu.show_credits_from_game()
	check(menu.is_open() and main.speed == 0, "Credits during play pause too")
	menu._credits_back()
	check(not menu.is_open() and main.speed == 2, "Zurück from credits resumes")
	menu.open_game_menu()
	menu._new_game()
	check(menu.is_open(), "mode choice is part of the menu")
	main.hud.mode_chosen.emit(Config.Mode.MONEY)
	check(not menu.is_open() and main.sim.mode == Config.Mode.MONEY and main.sim.hour_total == Config.START_HOUR, "choosing a mode starts a new game")
	DirAccess.remove_absolute(TEST_PATH)
	menu.autosave = true
	menu.tick(0.1) # state seen for the first time: saved at once
	var first := SaveGame.load_game(TEST_PATH)
	check(first != null and first.mode == Config.Mode.MONEY, "autosave writes the new game")
	main.sim.advance(3.0)
	menu.tick(menu.AUTOSAVE_SECONDS * 0.5)
	check(SaveGame.load_game(TEST_PATH).hour_total == first.hour_total, "no autosave before the interval")
	menu.tick(menu.AUTOSAVE_SECONDS * 0.6)
	check(SaveGame.load_game(TEST_PATH).hour_total == main.sim.hour_total, "autosave after the interval")
	check(menu.AUTOSAVE_SECONDS <= 2.0, "saves every 2 s (play-test 2: a reload after a hang lost too much)")
	# Play-test 2: "a deleted solar park was still there". Build, delete and
	# undo are saved in the same frame, not up to 2 s later.
	main.sim.inventory["solar"] = 1
	var zone: Dictionary = Geo.zones().filter(func(z): return z.kind == Config.Kind.SOLAR)[0]
	var built: Dictionary = main.sim.place(Config.Kind.SOLAR, zone.center)
	check(built.ok, "a solar park is built")
	menu.tick(0.01)
	check(SaveGame.load_game(TEST_PATH).nodes.has(built.node_id), "saved at once after building")
	main.sim.remove_node(built.node_id)
	menu.tick(0.01)
	check(not SaveGame.load_game(TEST_PATH).nodes.has(built.node_id), "a reload right after deleting does not bring the park back")
	main.sim.undo()
	menu.tick(0.01)
	check(SaveGame.load_game(TEST_PATH).nodes.has(built.node_id), "undo is saved at once too")
	menu.autosave = false
	main.free()
