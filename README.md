# Energiewende (POC)

Stromnetz-Puzzle im Stil von Metro-Spielen: Erzeuger und Verbraucher in
Deutschland über Trassen mit begrenzter Kapazität verbinden. Eine Woche lang
überleben, ohne Blackout und ohne das CO₂-Budget zu sprengen.

> Das Spiel lebt heute in `web/` (TypeScript). Vieles weiter unten beschreibt noch die alte
> Godot-Fassung. Wie man mitmacht, was geprüft wird und wo was liegt: [CLAUDE.md](CLAUDE.md).
> Ideen und Fehler: [Issue öffnen](https://github.com/Henya14/energiewende/issues/new/choose).

## Online spielen

https://henya14.github.io/energiewende/

Der Web-Build liegt auf dem Branch `gh-pages`. Neue Version veröffentlichen
(exportiert den aktuellen `HEAD` aus einer sauberen Kopie, uncommittete
Änderungen bleiben außen vor):

```bash
tools/publish_web.sh
```

Braucht `godot` im `PATH` (oder `GODOT=/pfad/zu/godot`) und die Export-Templates.

## Starten

```bash
godot --path . 
```

Oder `project.godot` im Godot-Editor (4.8) öffnen und F5 drücken.

## Bedienung

- Ziehen von Punkt zu Punkt: Trasse bauen (Werkzeug 1 klein, 2 groß/HGÜ)
- Werkzeuge 3–6: Windpark, Solarpark, Speicher, Umspannwerk auf die Karte klicken
- 7 Bürger-PV: auf ein Wohngebiet klicken
- Rechtsklick: abreißen; auf einem Kohlekraftwerk: abschalten (Strukturhilfe)
- Leertaste: Pause
- Oben rechts: „Menü“ (pausiert; Speichern, neues Spiel, Ton an/aus) und „Credits“

## Spielstand und Ton

- Autosave alle 10 Sekunden Echtzeit, sofort bei Tagesende, Sieg oder Niederlage,
  nach `user://savegame.json` (im Browser: IndexedDB). Beim Start bietet das Menü
  „Weiterspielen“ an. Geschrieben wird in eine Temp-Datei, die dann die alte ersetzt.
- Ein Spielstand mit anderer Version oder kaputtem Inhalt wird ignoriert (neues Spiel).
  Bei Änderungen an der Bedeutung von Sim-Feldern `VERSION` in `scripts/save_game.gd` erhöhen.
- Alle Klänge und die Hintergrundmusik entstehen im Code (`scripts/audio.gd`), erst nach
  dem ersten Klick (Browser-Regel). Ton an/aus steht in `user://settings.json`.

## Zwei Modi zum Vergleichen

- **A: Trassen-Kontingent** – Vorrat an Trassen und Kraftwerken, Nachschub über die Tages-Upgrades.
- **B: Budget in Mio €** – Städte zahlen für gelieferten Strom, Kohle kostet Brennstoff,
  Trassen kosten Grundpreis plus Länge. Gratis-Items aus Upgrades werden zuerst verbraucht.

## Regeln in Kürze

- Merit-Order: Wind/Solar zuerst, dann Speicher, dann Kohle. Überschuss lädt Speicher, der Rest wird abgeregelt.
- Lange Trassen verlieren nutzbare Kapazität (HGÜ halb so viel).
- Gebirge (Alpen, Harz, Schwarzwald, …) blockieren Trassen: über Umspannwerke umleiten.
- Potenzialflächen: Wind im Norden und auf See, Sonne im Süden. Bauen geht überall an Land, nur der Ertrag ist schlechter.
- Ein Verbraucher, der zu lange unterversorgt ist (Ring läuft voll), löst einen Blackout aus.

## Struktur

- `scripts/config.gd` – alle Balance-Zahlen
- `scripts/geo.gd` – Karte, Orte, Zonen, Gebirge, Trassen-Routing
- `scripts/sim/` – Simulation ohne Grafik (Fluss-Solver, Spielregeln)
- `scripts/world_view.gd` – Zeichnen der Karte und des Netzes
- `scripts/ui/` – Seitenleisten, Overlays
- `tests/run_tests.gd` – Headless-Tests

## Tests

```bash
godot --headless --path . --script res://tests/run_tests.gd
```

## Screenshots (für Entwicklung)

```bash
godot --path . -- --shot=$PWD/shots/x.png --scenario=play --mode=0 --hours=6
```

Szenarien: `start`, `menu`, `credits`, `play`, `upgrade`, `build` (`--tool=wind --lon= --lat=`), optional `--drag=<Ort>`, `--menu` (Spielmenü offen).

## Spielgrafiken erzeugen

Das lokale Gemini-Werkzeug erzeugt Grafiken aus einem Prompt und optionalen
Concept-Art-Referenzen. Einrichtung und Aufruf: [Spielgrafiken mit Gemini](tools/ASSET_GENERATION.md).

Im Web-Spiel lässt sich über Menü → Spielstil zwischen dem Original und drei
Grafikstilen wechseln. Diese umfassen Landschaft, Karte, Leitungen, Rotoren,
Warnungen sowie Farben und Illustrationen der Oberfläche. Die Einstellung
bleibt lokal gespeichert. Speicher- und Wasserstofffüllstand werden weiterhin
live angezeigt; Spielregeln und Spielstand bleiben unverändert.

Die separate [Stilübersicht](web/style-guide.html) zeigt eine Beispielkarte
mit allen Objekttypen, Tageszeiten und Zwischenfällen, eine Vorschau der
Spieloberfläche sowie die kuratierten Bildtafeln und Abendkarten. Die Vorschau
verändert weder Spielstand noch Stileinstellung; noch nicht integrierte
Entwürfe sind gekennzeichnet. Die feststehenden Stil- und Ansichtsschalter
erlauben Vergleiche, ohne zur Auswahl zurückzuscrollen; die ausgewählte
Ansicht und Bildtafel bleiben beim Stilwechsel erhalten. Der Cosy-Stil
verwendet eine generierte Geländetextur, die auf die Landflächen jedes
Landes zugeschnitten wird. Alle drei neuen Kartenstile haben eigene
Gebirgsdarstellungen; der Minimal-Stil ergänzt pixelige Landkonturen und
Geländedetails sowie Windräder vor einem gerasterten Himmel und gestaffelten
Hügeln. Im Tageslauf wandern Sonne und Mond über den Himmel; beim Sonnenauf-
und -untergang verschieben sich die Farbbänder. Die Vergleichsansicht bietet
dafür auch Morgen- und Abendzeiten. Die Energiefluss-Marken verwenden die
kuratierten Stilgrafiken und behalten ihre Farben für die Energiequellen.
Der Schweizer Netzplan unterscheidet Land, Meer und Kartenhintergrund durch
eigene Farben; die Bedienflächen passen sich ebenfalls dem gewählten Stil an.
Die HUD-Themen gelten auf Desktop und Mobilgeräten, einschließlich
Statuskarten, Wetteranzeige, Energiebalken und Werkzeugleiste.

## Web-Export

Braucht die Godot-Export-Templates 4.8 (Editor → Export → Templates verwalten). Danach:

```bash
godot --headless --path . --export-release "Web" build/web/index.html
```

Der Export läuft ohne Threads, damit er auf einfachem Hosting (z. B. GitHub Pages) funktioniert.
