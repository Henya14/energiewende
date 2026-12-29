# Feedback-Server (Cloudflare Worker + D1)

Nimmt das Feedback aus dem Spiel an (Kategorie, Text, Spieltag, Modus, Version)
und speichert es in einer kostenlosen Cloudflare-Datenbank (D1). Keine
Nachrichten, keine Mails. Die IP wird nie gespeichert, nur ein gesalzener
Hash für die Spam-Bremse (höchstens 20 Nachrichten in 10 Minuten pro Absender).

## Einmal einrichten (ca. 10 Minuten)

1. Kostenloses Konto auf https://dash.cloudflare.com anlegen.
2. In diesem Ordner im Terminal:

```bash
npx wrangler login
```

```bash
npx wrangler d1 create energiewende-feedback
```

   Die ausgegebene `database_id` in `wrangler.toml` bei `REPLACE_ME` eintragen.

```bash
npx wrangler d1 execute energiewende-feedback --remote --file=schema.sql
```

```bash
npx wrangler secret put SALT
```

   Bei der Frage einfach eine lange zufällige Zeichenkette eingeben (nicht merken nötig).

```bash
npx wrangler deploy
```

   Am Ende steht die Adresse, z. B. `https://energiewende-feedback.DEINNAME.workers.dev`.
3. Diese Adresse in `scripts/config.gd` bei `FEEDBACK_URL` eintragen und das Spiel neu veröffentlichen.

## Feedback lesen

Cloudflare-Dashboard → Storage & Databases → D1 → `energiewende-feedback` → Console:

```sql
SELECT created_at, source, category, day, mode, version, text FROM feedback ORDER BY created_at DESC;
```

## Probleme lesen (Cocinita, anonym)

Nur Zähler: kein Eintrag pro Person, keine Id, keine IP, auch kein Hash davon.

```sql
SELECT * FROM problems ORDER BY day DESC, n DESC;
```

## Besuche pro Land lesen (Cocinita, anonym)

```sql
SELECT country, SUM(n) AS visits FROM visits GROUP BY country ORDER BY visits DESC;
```

## Tests

```bash
node --experimental-sqlite worker.test.mjs
```

## Lokal ausprobieren (ohne die echte Datenbank)

Eine leere Test-Datenbank anlegen, dann den Server lokal starten:

```bash
npx wrangler d1 execute energiewende-feedback --local --file=schema.sql
```

```bash
npx wrangler dev --local --var SALT:lokal --var ALLOWED_ORIGINS:http://localhost:5173
```

Das Web-Spiel (`npm run dev`, Port 5173) darf dann an `http://localhost:8787` senden.
`worker.js` exportiert dafür nur den Handler; die Regeln stehen in `rules.js`.
