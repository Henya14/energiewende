## Feedback window: a category and a text, sent to the feedback worker
## (tools/feedback-worker). Lives under the menu and uses the HUD's helpers.
extends Node

const Config := preload("res://scripts/config.gd")

## [key sent to the server, button text, hint].
const CATEGORIES := [
	["bug", "Fehler", "Etwas funktioniert nicht oder sieht falsch aus"],
	["idea", "Idee", "Ein Vorschlag, was das Spiel besser macht"],
	["balance", "Balancing", "Zu leicht, zu schwer, zu schnell, zu langsam"],
]
const MAX_CHARS := 2000
const TIMEOUT_SECONDS := 15.0

var menu
var hud

var _http: HTTPRequest
var _text: TextEdit
var _status: Label
var _send: Button
var _category := ""
## One id per message: a retry after a timeout sends the same id, and the
## server ignores an id it already has, so a message is never stored twice.
var _message_id := ""
var _sending := false
## What was typed survives closing the window, so nothing gets lost.
var _draft := ""
var _draft_category := ""
## The open window and where "Zurück" (and Esc) leads.
var _window: Control
var _back := Callable()

func _ready() -> void:
	_http = HTTPRequest.new()
	_http.timeout = TIMEOUT_SECONDS
	_http.request_completed.connect(_on_completed)
	add_child(_http)

## The window. on_back runs on "Zurück" (back to game or menu).
func open(on_back: Callable) -> void:
	var v: VBoxContainer = hud._open_overlay("Feedback", "Was ist dir aufgefallen? Das Team liest jede Nachricht. Mitgeschickt werden nur Spieltag, Modus und Version, nichts Persönliches.", 560)
	menu._overlay = hud.overlay
	_window = hud.overlay
	_back = on_back
	v.add_child(hud._heading("WORUM GEHT ES?", 13, 600))
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	var group := ButtonGroup.new()
	for c in CATEGORIES:
		var b := Button.new()
		b.text = c[1]
		b.tooltip_text = c[2]
		b.toggle_mode = true
		b.button_group = group
		b.focus_mode = Control.FOCUS_NONE
		b.custom_minimum_size = Vector2(0, 34)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.button_pressed = c[0] == _draft_category
		b.toggled.connect(func(on: bool):
			if on:
				_message_id = "" # changed message: new id, so it is not taken for the old one
				_category = c[0]
				_draft_category = c[0]
				_update())
		row.add_child(b)
	_category = _draft_category
	v.add_child(row)
	_text = TextEdit.new()
	_text.custom_minimum_size = Vector2(500, 150)
	_text.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	_text.placeholder_text = "Zum Beispiel: An Tag 4 nachts ging Hamburg aus, obwohl der Speicher voll war."
	_text.text = _draft
	# Light paper field instead of Godot's dark default.
	_text.add_theme_stylebox_override("normal", hud._box(Config.C_CARD_IN, Config.C_CARD_EDGE, 10, 1, 10))
	_text.add_theme_stylebox_override("focus", hud._box(Config.C_CARD_IN, Config.C_INK, 10, 2, 10))
	_text.add_theme_color_override("font_color", Config.C_INK)
	_text.add_theme_color_override("font_placeholder_color", Config.C_INK_SOFT)
	_text.add_theme_color_override("caret_color", Config.C_INK)
	_text.add_theme_color_override("selection_color", Color(Config.C_GREEN, 0.3))
	_text.add_theme_font_size_override("font_size", 14)
	_text.text_changed.connect(func():
		_draft = _text.text
		_message_id = "" # changed message: new id, so it is not taken for the old one
		_update())
	v.add_child(_text)
	_status = hud._label("", 13, Config.C_INK_SOFT)
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status.custom_minimum_size = Vector2(500, 0)
	v.add_child(_status)
	var buttons := HBoxContainer.new()
	buttons.add_theme_constant_override("separation", 12)
	var back := Button.new()
	back.text = "Zurück"
	back.focus_mode = Control.FOCUS_NONE
	back.custom_minimum_size = Vector2(0, 38)
	back.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	back.pressed.connect(on_back)
	_send = Button.new()
	_send.text = "Senden"
	_send.focus_mode = Control.FOCUS_NONE
	_send.custom_minimum_size = Vector2(0, 38)
	_send.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_send.pressed.connect(send)
	buttons.add_child(back)
	buttons.add_child(_send)
	v.add_child(buttons)
	_update()
	_text.grab_focus()

func is_showing() -> bool:
	return _window != null and is_instance_valid(_window) and hud.overlay == _window

## Esc: the same as "Zurück".
func go_back() -> void:
	if _back.is_valid():
		_back.call()

## Why sending is not possible right now, or "".
static func blocker(category: String, text: String, url: String) -> String:
	if url == "":
		return "Feedback ist noch nicht verbunden (der Server fehlt noch)."
	if category == "":
		return "Wähle oben, worum es geht."
	if text.strip_edges().length() < 3:
		return "Schreib ein paar Worte."
	if text.length() > MAX_CHARS:
		return "Zu lang: höchstens %d Zeichen (jetzt %d)." % [MAX_CHARS, text.length()]
	return ""

## What goes to the server. Only game facts, nothing about the player.
static func payload(id: String, category: String, text: String, sim) -> Dictionary:
	# "source": the feedback server is shared with Felgen-Trader.
	var p := { "id": id, "category": category, "text": text.strip_edges(), "version": Config.GAME_VERSION, "day": 0, "mode": "", "source": "energiewende" }
	if sim != null:
		p.day = mini(sim.day(), Config.DAYS_TO_WIN)
		p.mode = "A" if sim.mode == Config.Mode.TOKENS else "B"
	return p

func _update() -> void:
	if _send == null or not is_instance_valid(_send):
		return
	var why := blocker(_category, _text.text, Config.FEEDBACK_URL)
	_send.disabled = _sending or why != ""
	if _sending:
		_status.text = "Wird gesendet …"
	elif why != "":
		_status.text = why
	else:
		_status.text = "%d / %d Zeichen" % [_text.text.length(), MAX_CHARS]
	_status.add_theme_color_override("font_color", Config.C_INK_SOFT)

func send() -> void:
	# The button is disabled while sending; this guard also stops a second
	# call (double click, Enter) from starting a parallel request.
	if _sending or blocker(_category, _text.text, Config.FEEDBACK_URL) != "":
		return
	if _message_id == "":
		_message_id = Crypto.new().generate_random_bytes(16).hex_encode()
	var body := JSON.stringify(payload(_message_id, _category, _text.text, menu.main.sim))
	var err := _http.request(Config.FEEDBACK_URL, ["Content-Type: application/json"], HTTPClient.METHOD_POST, body)
	if err != OK:
		_fail("Senden ging nicht (Fehler %d). Dein Text bleibt hier, versuch es gleich nochmal." % err)
		return
	_sending = true
	_update()

func _on_completed(result: int, code: int, _headers: PackedStringArray, raw: PackedByteArray) -> void:
	_sending = false
	if result == HTTPRequest.RESULT_SUCCESS and code == 200:
		# Stored: only now forget the text and start a new id.
		_draft = ""
		_message_id = ""
		if _text != null and is_instance_valid(_text):
			_text.text = ""
		_update()
		_show("Danke! Dein Feedback ist angekommen.", Config.C_GREEN)
		return
	var msg := "Keine Verbindung zum Server. Dein Text bleibt hier, versuch es gleich nochmal."
	if code == 429:
		msg = "Gerade zu viele Nachrichten. Warte eine Minute, dein Text bleibt hier."
	elif code >= 400:
		var reply = JSON.parse_string(raw.get_string_from_utf8())
		msg = "Der Server hat abgelehnt: %s" % (reply.get("error", "Fehler %d" % code) if reply is Dictionary else "Fehler %d" % code)
	_fail(msg)

func _fail(msg: String) -> void:
	_sending = false
	_update()
	_show(msg, Config.C_DANGER)

func _show(msg: String, color: Color) -> void:
	if _status != null and is_instance_valid(_status):
		_status.text = msg
		_status.add_theme_color_override("font_color", color)
