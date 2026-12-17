## Tests for the feedback window's rules (the server has its own tests in
## tools/feedback-worker/worker.test.mjs). Run from run_tests.gd.
extends RefCounted

const Config := preload("res://scripts/config.gd")
const Sim := preload("res://scripts/sim/sim.gd")
const Feedback := preload("res://scripts/ui/feedback.gd")

func run(t) -> void:
	print("feedback: what may be sent")
	var url := "https://example.workers.dev"
	t.check(Feedback.blocker("bug", "Hamburg ging aus", "").contains("nicht verbunden"), "no server yet: says so")
	t.check(Feedback.blocker("", "Hamburg ging aus", url).contains("Wähle"), "a category is needed")
	t.check(Feedback.blocker("idea", "  ", url) != "", "empty text is refused")
	t.check(Feedback.blocker("idea", "x".repeat(Feedback.MAX_CHARS + 1), url).contains("Zu lang"), "too long is refused")
	t.check(Feedback.blocker("balance", "x".repeat(Feedback.MAX_CHARS), url) == "", "exactly the limit is fine")
	t.check(Feedback.blocker("bug", "Hamburg ging aus", url) == "", "normal message can be sent")
	for c in Feedback.CATEGORIES:
		t.check(c[0] in ["bug", "idea", "balance"], "category %s is one the server knows" % c[0])
	print("feedback: what goes to the server")
	var s := Sim.new()
	s.start(Config.Mode.MONEY, 3)
	s.hour_total = 24.0 * 3 + 9.0
	var p := Feedback.payload("ab".repeat(16), "bug", "  Hamburg ging aus  ", s)
	t.check(p.keys().size() == 7, "only seven fields: %s" % [p.keys()])
	t.check(p.source == "energiewende", "marked as Energiewende (the server is shared with Felgen-Trader)")
	t.check(p.text == "Hamburg ging aus", "text trimmed")
	t.check(p.day == 4 and p.mode == "B" and p.version == Config.GAME_VERSION, "day, mode, version")
	var none := Feedback.payload("ab".repeat(16), "idea", "Menü-Idee", null)
	t.check(none.day == 0 and none.mode == "", "from the start menu: no game facts")
