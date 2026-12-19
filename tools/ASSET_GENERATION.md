# Spielgrafiken mit Gemini erzeugen

Das lokale Werkzeug schickt einen Prompt und optional vorhandene Concept-Art
an Googles Gemini API und speichert die erzeugten Bilder. Es ist nicht Teil des
Spiels und gibt den API-Schlüssel nicht an den Browser weiter.

## Einrichtung

Node.js 22.23 oder neuer verwenden. Im Projektstamm muss entweder
`GEMINI_API_KEY` oder `GOOGLE_API_KEY` als Umgebungsvariable gesetzt sein,
zum Beispiel in der vorhandenen `.env`-Datei. Die Datei wird von Git ignoriert.
Falls der Schlüssel dort anders heißt, den Variablennamen entsprechend ändern
oder den Schlüssel unter einem der beiden Namen in der Umgebung bereitstellen.
Keine zusätzlichen Pakete sind nötig.

## Aufruf

Im Projektstamm ausführen; der Zielordner muss bereits existieren:

```bash
node --env-file-if-exists=.env tools/generate-asset.mjs \
  --prompt "Create a wind turbine game asset matching the reference's art style." \
  --image "/path/to/concept art.png" \
  --out "assets/wind-turbine.png"
```

`--image` kann für mehrere Referenzen wiederholt oder für reine
Text-zu-Bild-Generierung weggelassen werden. Unterstützte Referenzen sind PNG,
JPEG, WebP, HEIC und HEIF. Der gesamte Request einschließlich Base64-kodierter
Bilder darf höchstens 20 MB groß sein. Für längere Prompts ersetzt
`--prompt-file prompt.txt` die Option `--prompt`.

Standardmodell ist `gemini-nano-banana-3`; mit `--model MODELLNAME` lässt es
sich ändern. Modellverfügbarkeit und Kosten hängen vom Gemini-Konto ab.
Die Ausgabe-Endung wird an das von Gemini gelieferte Format angepasst, etwa
`.jpg` statt `.png`; es findet keine Umwandlung statt. JPEG-Kompression kann
Pixelkanten und magentafarbene Hintergründe verändern. Falls mehrere Bilder zurückkommen, erhalten die weiteren Namen
wie `wind-turbine-2.png`. Vorhandene Dateien werden nicht überschrieben.
Transparenz ist nicht garantiert; sie muss im Prompt angefordert und anschließend
überprüft werden.

Jeder Aufruf sendet Prompt und Referenzbilder an Google und kann Kosten
verursachen. Nur Bilder verwenden, für die die nötigen Rechte und die Erlaubnis
zum Hochladen vorliegen. Das Werkzeug setzt `store: false` für die Interactions
API; Googles API-Datenschutz- und Nutzungsbedingungen gelten weiterhin.

Für eine Anfrage im Chat genügen der Prompt, die Pfade zu den Referenzbildern
und der gewünschte Zielpfad. Das Werkzeug kann auch aus Node.js als
`generateAsset` aus `tools/generate-asset.mjs` importiert werden; dabei muss
der Aufrufer den API-Schlüssel selbst übergeben.

Weitere Informationen: [Gemini-Bildgenerierung](https://ai.google.dev/gemini-api/docs/image-generation).

## Testen

Die Tests verwenden eine simulierte API und verursachen keine API-Kosten:

```bash
node --test tools/generate-asset.test.mjs
```
