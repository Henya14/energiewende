## Main menu, credits, save/load and sound settings. Lives next to the HUD:
## builds its cards with the HUD's helpers and drives the game through a few
## calls on main.gd (start_game, use_sim, pause_for_menu, resume_from_menu).
extends Node

const Config := preload("res://scripts/config.gd")
const SaveGame := preload("res://scripts/save_game.gd")
const Feedback := preload("res://scripts/ui/feedback.gd")

## Real seconds between autosaves while a game is open.
## Play-test 2: after a hang the reload lost too much. Every 2 s; an
## unchanged game (paused) is not written again (see save_now).
const AUTOSAVE_SECONDS := 2.0
## [heading, lines]. CREDITS.md says the same (a test keeps them in step).
const CREDITS := [
	["Spiel", ["Sven Schäfer: Idee, Spieldesign, Balance und Testspielen", "Henrik Élő: Spieldesign und Programmierung, mit Claude (Anthropic)"]],
	["Schriften", [
		"Fraunces – The Fraunces Project Authors, SIL Open Font License 1.1 (Google Fonts)",
		"Nunito – The Nunito Project Authors, SIL Open Font License 1.1 (Google Fonts)"]],
	["Klänge und Musik", ["Alle Geräusche und die Hintergrundmusik werden im Spiel erzeugt (prozedural, keine Aufnahmen)."]],
	["Engine", ["Godot Engine – MIT-Lizenz. © 2014-present Godot Engine contributors, © 2007-2014 Juan Linietsky, Ariel Manzur. Drittbibliotheken: godotengine.org/license"]],
]

var main
var hud
var audio
## Off for screenshot runs and tests: they must not overwrite a real save.
var autosave := true
var save_path := SaveGame.PATH
var settings := SaveGame.DEFAULT_SETTINGS.duplicate()

var _overlay: Control
var feedback
var _sound_button: Button
var _save_button: Button
## A loaded save waiting for "Weiterspielen" on the start menu.
var _saved
var _last_written := ""
var _since_save := 0.0
var _seen_state := ""

func _ready() -> void:
	settings = SaveGame.load_settings()
	audio.set_enabled(settings.sound)
	feedback = Feedback.new()
	feedback.menu = self
	feedback.hud = hud
	add_child(feedback)
	_build_top_bar()

## True while one of the menu's cards (or the mode choice opened from it) is up.
func is_open() -> bool:
	return _overlay != null and hud.overlay == _overlay

## Esc on a menu card: back to the game (during play) or to the menu.
func escape() -> void:
	if feedback.is_showing():
		feedback.go_back() # may lead back to the evening pick, not into the game
		return
	if not _in_game():
		_show_menu()
	else:
		_credits_resume = false
		_resume()

func _in_game() -> bool:
	return main.sim != null

# --- Top-right buttons --------------------------------------------------------------

## Two small plates in the sky, above the scenery and far from the info card.
func _build_top_bar() -> void:
	var row := HBoxContainer.new()
	row.theme = hud.theme_res
	row.add_theme_constant_override("separation", 6)
	row.position = Vector2(1268 - 250, 12)
	row.size = Vector2(250, 28)
	row.alignment = BoxContainer.ALIGNMENT_END
	hud.add_child(row)
	for b in [["Feedback", show_feedback_from_game, "Fehler, Ideen, Balancing an das Team schicken (pausiert das Spiel)"], ["Credits", show_credits_from_game, "Schriften, Klänge, Engine"], ["Menü", open_game_menu, "Speichern, neues Spiel, Ton (pausiert das Spiel)"]]:
		var btn := Button.new()
		btn.text = b[0]
		btn.focus_mode = Control.FOCUS_NONE
		btn.custom_minimum_size = Vector2(70, 28)
		btn.add_theme_font_size_override("font_size", 12)
		btn.tooltip_text = b[2]
		btn.pressed.connect(b[1])
		row.add_child(btn)
	# Phones: the browser's address bar eats a lot of the little height.
	# Fullscreen works in the browser (not on iPhone Safari, which ignores it).
	if OS.has_feature("web") or main.touch:
		var full := Button.new()
		full.text = "Vollbild"
		full.focus_mode = Control.FOCUS_NONE
		full.position = Vector2(1172 - 100, 46)
		full.size = Vector2(94, 28)
		full.theme = hud.theme_res
		full.add_theme_font_size_override("font_size", 12)
		full.tooltip_text = "Ganzer Bildschirm (nochmal tippen: zurück)"
		full.pressed.connect(toggle_fullscreen)
		hud.add_child(full)

func toggle_fullscreen() -> void:
	var w := get_window()
	w.mode = Window.MODE_WINDOWED if w.mode == Window.MODE_FULLSCREEN else Window.MODE_FULLSCREEN

# --- Menus ----------------------------------------------------------------------------

## First screen: continue the saved game (if any), new game, credits, sound.
func open_start() -> void:
	_saved = SaveGame.load_game(save_path)
	if _saved != null and not _saved.state in ["running", "upgrade"]:
		_saved = null # a finished game is nothing to continue
	_show_menu()

func open_game_menu() -> void:
	if not _in_game() or is_open():
		return
	main.pause_for_menu()
	_show_menu()

func _show_menu() -> void:
	var in_game := _in_game()
	var v: VBoxContainer = hud._open_overlay("Energiewende", "Das Spiel ist pausiert." if in_game else "Versorge Deutschland eine Woche lang mit Strom.", 440)
	_overlay = hud.overlay
	if in_game:
		_item(v, "Weiterspielen", "Zurück zum Spiel", _resume)
		_save_button = _item(v, "Speichern", "Sichert den Spielstand (auch automatisch alle %d s)" % AUTOSAVE_SECONDS, _save_pressed)
	elif _saved != null:
		_item(v, "Weiterspielen", _describe(_saved), func(): main.use_sim(_saved, "Spielstand geladen"))
	if in_game:
		_item(v, "Erfolge", "%d von %d erreicht" % [main.sim.achieved.size(), Config.ACHIEVEMENTS.size()], show_achievements)
	_item(v, "Neues Spiel", "Modus A (Trassen-Kontingent) oder B (Budget) wählen", _new_game)
	_item(v, "Credits", "Schriften, Klänge, Engine", show_credits)
	_sound_button = Button.new()
	_sound_button.focus_mode = Control.FOCUS_NONE
	_sound_button.custom_minimum_size = Vector2(0, 36)
	_sound_button.pressed.connect(_toggle_sound)
	v.add_child(_sound_button)
	_update_sound_button()
	if not OS.is_userfs_persistent():
		v.add_child(hud._label("Hinweis: Der Browser erlaubt hier kein dauerhaftes Speichern (privates Fenster?).", 11, Config.C_DANGER))

func _item(v: VBoxContainer, title: String, text: String, action: Callable) -> Button:
	var c: Button = hud._card(title, text, 62)
	c.pressed.connect(action)
	v.add_child(c)
	return c

func _describe(s) -> String:
	var mode := "Modus A" if s.mode == Config.Mode.TOKENS else "Modus B"
	return "Gespeichert: Tag %d von %d · %s" % [mini(s.day(), Config.DAYS_TO_WIN), Config.DAYS_TO_WIN, mode]

func _resume() -> void:
	hud.close_overlay()
	_overlay = null
	main.resume_from_menu()

func _new_game() -> void:
	var v: VBoxContainer = hud.show_start()
	_overlay = hud.overlay
	var back := Button.new()
	back.text = "Zurück"
	back.focus_mode = Control.FOCUS_NONE
	back.custom_minimum_size = Vector2(0, 36)
	back.pressed.connect(_show_menu)
	v.add_child(back)

func _save_pressed() -> void:
	var ok := save_now(true)
	var title: Label = _save_button.get_child(0).get_child(0)
	title.text = "Gespeichert" if ok else "Speichern fehlgeschlagen"

func _toggle_sound() -> void:
	settings.sound = not settings.sound
	audio.set_enabled(settings.sound)
	SaveGame.save_settings(settings)
	_update_sound_button()

func _update_sound_button() -> void:
	_sound_button.text = "Ton: an" if settings.sound else "Ton: aus"

# --- Erfolge --------------------------------------------------------------------------

## The current game's achievements: reached ones first in green, with reward.
func show_achievements() -> void:
	var v: VBoxContainer = hud._open_overlay("Erfolge", "Jeder Erfolg zählt einmal pro Spiel und bringt sofort eine Belohnung.", 480)
	_overlay = hud.overlay
	for a in Config.ACHIEVEMENTS:
		var done: bool = a.id in main.sim.achieved
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 10)
		# Drawn dot (the fonts have no check mark): filled = reached, ring = open.
		var mark := Control.new()
		mark.custom_minimum_size = Vector2(18, 18)
		mark.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		mark.draw.connect(func():
			if done:
				mark.draw_circle(Vector2(9, 9), 8, Config.C_GREEN)
			else:
				mark.draw_arc(Vector2(9, 9), 7, 0, TAU, 24, Config.C_INK_SOFT, 1.5, true))
		row.add_child(mark)
		var box := VBoxContainer.new()
		box.add_theme_constant_override("separation", 0)
		box.add_child(hud._heading(a.title, 15, 700))
		box.add_child(hud._label("%s · Belohnung: %s" % [a.text, a.reward], 13, Config.C_GREEN if done else Config.C_INK_SOFT))
		row.add_child(box)
		v.add_child(row)
	var back := Button.new()
	back.text = "Zurück"
	back.focus_mode = Control.FOCUS_NONE
	back.custom_minimum_size = Vector2(0, 36)
	back.pressed.connect(_show_menu)
	v.add_child(back)

# --- Credits --------------------------------------------------------------------------

func show_credits() -> void:
	var v: VBoxContainer = hud._open_overlay("Credits", "", 560)
	_overlay = hud.overlay
	for section in CREDITS:
		var box := VBoxContainer.new()
		box.add_theme_constant_override("separation", 2)
		box.add_child(hud._heading(section[0].to_upper(), 13, 600))
		for line in section[1]:
			var l: Label = hud._label(line, 13, Config.C_INK)
			l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			l.custom_minimum_size = Vector2(480, 0)
			box.add_child(l)
		v.add_child(box)
	var back := Button.new()
	back.text = "Zurück"
	back.focus_mode = Control.FOCUS_NONE
	back.custom_minimum_size = Vector2(0, 36)
	back.pressed.connect(_credits_back)
	v.add_child(back)

## From the top-right button during play: pause, and "Zurück" resumes.
func show_credits_from_game() -> void:
	if is_open():
		return
	if _in_game():
		main.pause_for_menu()
		_credits_resume = true
	show_credits()

var _credits_resume := false

## From the top-right button: pause during play; "Zurück" resumes.
func show_feedback_from_game() -> void:
	if is_open():
		return
	var resume := false
	if _in_game() and main.sim.state == "running":
		main.pause_for_menu()
		resume = true
	feedback.open(func():
		if resume:
			_resume()
		elif _in_game():
			hud.close_overlay()
			_overlay = null
			main._on_state_changed() # back to the evening pick or end screen
		else:
			_show_menu())

func _credits_back() -> void:
	if _credits_resume:
		_credits_resume = false
		_resume()
	else:
		_show_menu()

# --- Saving ---------------------------------------------------------------------------

var _seen_actions := ""

## Changes with every build, delete, upgrade and undo.
static func action_signature(sim) -> String:
	return "%d|%d|%d|%d" % [sim.nodes.size(), sim.lines.size(), sim.journal.size(), sim._next_id]

## Called every frame by main while a game exists.
func tick(delta: float) -> void:
	audio.observe(main.sim)
	if not autosave:
		return
	_since_save += delta
	# Day end, win or loss: save at once, so a reload never goes back before it.
	if main.sim.state != _seen_state:
		_seen_state = main.sim.state
		save_now()
	elif action_signature(main.sim) != _seen_actions:
		# Play-test 2: "a deleted solar park was still there" - most likely a
		# reload brought back the save from before the delete (it was written
		# every 10 s). Every build, delete and undo is now saved in the same
		# frame, so a reload never shows a map from before the last click.
		save_now()
	elif _since_save >= AUTOSAVE_SECONDS:
		save_now()

## Writes the save unless it would be the same as the last one (paused game).
func save_now(force := false) -> bool:
	if main.sim == null or (not autosave and not force):
		return false
	_since_save = 0.0
	_seen_actions = action_signature(main.sim)
	var text := SaveGame.to_json(main.sim)
	if text == _last_written:
		return true
	var ok := SaveGame.write_atomic(save_path, text)
	if ok:
		_last_written = text
	return ok

func _notification(what: int) -> void:
	# Desktop: window closed or switched away. On the web the 2 s autosave
	# carries the load (a closing tab gets no chance to finish IndexedDB).
	if what == NOTIFICATION_WM_CLOSE_REQUEST or what == NOTIFICATION_APPLICATION_FOCUS_OUT:
		if main and main.sim != null:
			save_now()
