// "Was ist neu": one card after an update, for players who played before.
// Henrik, 2026-12-16: "kannst auch ein whats new popup machen?"
//
// Storage: one key holds the id of the newest entry seen. The card is marked
// seen when it opens (one setItem). If that write fails, the card only comes
// again on the next visit; two tabs at once both show it and both write the
// same id: harmless either way. A first visit (nothing stored by the game yet)
// shows no card but stores the newest id too: everything is new then, and the
// next visit must not list changes this player never saw the old way of.
import { L } from "../i18n";
import * as Config from "../sim/config";
import * as Rules from "../sim/rules";
import { HIGHSCORE_KEY } from "./highscores";
import { SAVE_KEY, SETTINGS_KEY, readText, writeText, type StorageLike } from "./storage";

export const NEWS_KEY = "energiewende.news.v1";

export interface NewsItem {
  title: string;
  text: string;
  /** Heading above this item and the ones after it, in a long entry. */
  group?: string;
}

export interface NewsEntry {
  /** Sorts by date: a newer entry has a larger id. */
  id: string;
  date: string;
  /** A big release: shown as the card's title. */
  headline?: string;
  /** Older entries this one repeats in full: not shown again next to it. */
  covers?: readonly string[];
  items: NewsItem[];
}

/** Newest first. Add a new entry on top for the next update. */
export const NEWS: readonly NewsEntry[] = [
  {
    // Henrik, 2026-12-17: again one big release note with everything from
    // today. It covers today's four earlier entries (unseenNews drops them).
    id: "2026-12-17e",
    date: L("17. Dezember 2026", "December 17, 2026"),
    headline: L("Großes Update", "Big update"),
    covers: ["2026-12-17d", "2026-12-17c", "2026-12-17b", "2026-12-17"],
    items: [
      { group: L("Neu heute Abend", "New tonight"), title: L("Kohlekraftwerke laufen weiter", "Coal plants keep running"), text: L(`Jedes Kohlekraftwerk liefert zuerst ${Rules.coalBaseText()} seiner Leistung, erst danach kommen Wind und Sonne zum Zug. Bei den alten endet das erst, wenn du sie abschaltest; selbst gebaute haben es auch. 100 % Ökostrom am ersten Tag geht nicht mehr.`, `Every coal plant supplies ${Rules.coalBaseText()} of its power first; only then do wind and sun get their turn. For the old ones that only ends when you shut them down; ones you build have it too. 100 % green power on day one is no longer possible.`) },
      { group: L("Neu heute Abend", "New tonight"), title: L("Abschalten will überlegt sein", "Think before you shut down"), text: L("Pro Tag geht nur ein altes Kraftwerk vom Netz, und die Trassen von der Karte gehen mit ihm (deine eigenen kommen zurück). Abreißen, was es mit den Städten verbindet, geht nicht, auch nicht über ein Umspannwerk. Trassen, die schon zu Spielbeginn auf der Karte liegen, bringen beim Abreißen nichts in den Vorrat. Karte und Abendhinweis zeigen, wie viel Reserve es am meisten geliefert hat.", "Only one old plant per day can go off the grid, and the map's lines go with it (your own come back). What connects it to the cities cannot be demolished, not even via a substation. Lines already on the map at the start give nothing back to your stock when demolished. The card and the evening hint show the most reserve it delivered.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Belohnungen kommen am Abend", "Rewards arrive in the evening"), text: L(`Ein Erfolg leuchtet sofort auf. Neues im Vorrat kommt am Abend, höchstens ${Config.REWARDS_PER_EVENING} pro Abend, die ältesten zuerst; mehr CO₂-Budget gibt es sofort. Was noch wartet, steht bei den Erfolgen.`, `An achievement lights up at once. New stock arrives in the evening, at most ${Config.REWARDS_PER_EVENING} per evening, oldest first; more CO₂ budget comes at once. What still waits is listed with the achievements.`) },
      { group: L("Neu heute Abend", "New tonight"), title: L("Früher gewarnt", "Warned earlier"), text: L("Die Dunkelflaute wird mittags am Tag davor angesagt, solange die Sonne die Speicher noch füllen kann. In der Dunkelflaute gibt es keinen Hitzetag mehr.", "The dark lull is announced at noon the day before, while the sun can still fill storage. No more hot days during the dark lull.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Richtig beschriftet", "Labelled right"), text: L("Im Strommix einer Stadt heißen Gas und Atomkraft nicht mehr „Kohle“. Das Öko-Messgerät zeigt am Abend und am Ende den Tag statt 0 %. Der Atomkraft-Tipp sagt, dass ein AKW nach einem sonnigen Mittag Stunden zum Hochfahren braucht.", "In a city's power mix, gas and nuclear are no longer called “coal”. The green meter shows the day in the evening and at the end instead of 0 %. The nuclear tip says a plant needs hours to ramp up after a sunny noon.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Österreich: Sonne im Tal", "Austria: sun in the valley"), text: L("Die Solarzone in Kärnten lag halb auf den Gurktaler Alpen, wo man nicht bauen kann. Jetzt liegt sie als Oberkärnten frei im Drautal.", "The solar zone in Carinthia lay half on the Gurktal Alps, where nothing can be built. Now it sits free in the Drau valley as Upper Carinthia.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Sterne nur für gewonnene Spiele", "Stars only for won games"), text: L("Ein verlorenes Spiel bringt keine Kampagnen-Sterne mehr, auch mit vielen Punkten.", "A lost game no longer earns campaign stars, even with many points.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Knick selbst wählen", "Choose the bend"), text: L("Beim Ziehen einer Trasse durch die gewünschte Ecke ziehen, oder F drücken: der Knick wechselt die Seite.", "When dragging a line, drag through the corner you want, or press F: the bend switches sides.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Trassen Stufe für Stufe tauschen", "Trade lines one step at a time"), text: L("2 kleine gegen 1 mittlere, 2 mittlere gegen 1 HGÜ. Der direkte Tausch klein gegen HGÜ fällt weg.", "2 small for 1 middle, 2 middle for 1 HVDC. The direct small-for-HVDC trade is gone.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Ruhigere Karte", "Calmer map"), text: L("Namen von Kohle-, Gas- und Atomkraftwerken erscheinen erst beim Drüberfahren, beim Anklicken oder mit dem passenden Bauwerkzeug.", "Names of coal, gas and nuclear plants appear only on hover, on click or with the matching build tool.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Kürzere Dunkelflaute", "Shorter dark lull"), text: L("Sie dauert jetzt 24 statt 36 Stunden. Die kurzen Windflauten an Tag 3 und 6 bleiben.", "It now lasts 24 hours instead of 36. The short wind dips on days 3 and 6 stay.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Offshore-Paket mit echtem Preis", "Offshore package with a real price"), text: L("Es bringt 3 Windparks ohne HGÜ-Trasse und kostet weiter 2 kleine Trassen.", "It brings 3 wind farms without an HVDC line and still costs 2 small lines.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Feinschliff Balance", "Balance touch-ups"), text: L("Toulouse braucht etwas weniger Strom, Westjütland weht etwas schwächer, Polen hat mehr CO₂-Budget für seine fünf alten Kohlekraftwerke.", "Toulouse needs a bit less power, West Jutland is a bit less windy, Poland has a larger CO₂ budget for its five old coal plants.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Grenzpunkte zweizeilig", "Border points on two lines"), text: L("„Import/Export“ steht über dem Land, beides mittig.", "“Import/export” sits above the country, both centred.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Neu: die mittlere Trasse", "New: the middle line"), text: L("6 GW, zwischen klein und HGÜ (Taste M). Mit dem größeren Werkzeug auf eine Trasse klicken wertet sie eine Stufe auf. Kostenlose automatische Verbindungen sind jetzt immer so stark wie eine mittlere Trasse.", "6 GW, between small and HVDC (key M). Click a line with the bigger tool to upgrade it one step. Free automatic links are now always as strong as a middle line.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Umspannwerke zählen mehr", "Substations count for more"), text: L("Gebaute Trassen zu einem Umspannwerk tragen 1 GW mehr. Gas- und Kohlekraftwerke daneben verbinden sich selbst. Neues Aussehen.", "Lines you build to a substation carry 1 GW more. Gas and coal plants next to one connect by themselves. New look.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Keine Kabel mehr übereinander", "No more cables on top of each other"), text: L("Parks in einer Reihe verbinden sich nur mit dem Nachbarn. Zwei Trassen zwischen denselben Punkten liegen eng gebündelt.", "Parks in a row connect only to their neighbour. Two lines between the same points lie closely bundled.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Wetter und Balance", "Weather and balance"), text: L("Die Dunkelflaute ist schwächer, dafür kommen an Tag 3 und 6 kurze Windflauten. Neue Gebiete zählen in der ersten Stunde noch nicht als unterversorgt und bringen nur jedes zweite Mal eine Trasse. Großbritannien startet härter, Italien macht weniger Überschuss.", "The dark lull is weaker, but short wind dips come on days 3 and 6. New areas do not count as short in their first hour and bring a line only every second time. Great Britain starts harder, Italy makes less surplus.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Erfolge oben rechts, Speicher im Blick", "Achievements top right, storage in view"), text: L("Die Erfolge haben einen eigenen Knopf. Oben steht, wie voll alle Speicher sind, ob sie laden und wie lange sie reichen. Die Kampagne erklärt sich in drei Schritten.", "Achievements have their own button. The top bar shows how full all storage is, whether it charges and how long it lasts. The campaign explains itself in three steps.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Aufgeräumte Karten", "Tidier maps"), text: L("Auch in Österreich, Dänemark, Frankreich, Großbritannien und Polen liegt keine Stadt mehr in einer Wind- oder Solarzone. Österreichs Gold-Erfolge brauchen kein Meer mehr: 6 Windparks und ein Pumpspeicher im Gebirge.", "In Austria, Denmark, France, Great Britain and Poland too, no city sits inside a wind or solar zone any more. Austria's gold achievements no longer need a sea: 6 wind farms and a pumped storage in the mountains.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Volle Trassen sieht man wieder", "Full lines show again"), text: L("Auf einer vollen Trasse werden die Strom-Kugeln kleiner und durchsichtig, das Rot bleibt gut sichtbar.", "On a full line the power beads get smaller and see-through, so the red stays easy to see.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Strom fließt mit dem Tempo", "Power flows with the speed"), text: L("Bei 2× fließen die Kugeln doppelt so schnell, bei Pause stehen sie still.", "At 2× the beads flow twice as fast, at pause they stand still.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Italien aufgeräumt", "Italy tidied up"), text: L("Palermo, Bari, Tarent, Catania und Cagliari liegen nicht mehr mitten in Wind- und Solarzonen. Neu: eine Offshore-Zone vor Trapani für Windparks und Speicher auf See.", "Palermo, Bari, Taranto, Catania and Cagliari no longer sit inside wind and solar zones. New: an offshore zone off Trapani for wind farms and storage at sea.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Grenzpunkte heißen Import/Export", "Border points say import/export"), text: L("Sie liefern bei Mangel und nehmen Überschuss ab.", "They deliver when power is short and take surplus.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Kleinigkeiten", "Small fixes"), text: L("Die Legende „Reserve“ und „abgeregelt“ springt nicht mehr, der Knopf „Zeigen“ sitzt sauber im Rahmen, Windtexte passen zum Land, in Österreich heißt das Offshore-Paket Wind-Paket, und der Elektrolyseur erklärt den gemeinsamen Wasserstoff-Speicher.", "The “Reserve” and “curtailed” legend no longer jumps, the “Show” button sits cleanly in its frame, wind texts fit the country, in Austria the offshore package is a wind package, and the electrolyser explains the shared hydrogen store.") },
    ],
  },
  {
    // Play-test 5: the harder start (Sven: "no conflict between the existing
    // system and new chances", "rewards come too easily").
    id: "2026-12-17d",
    date: L("17. Dezember 2026", "December 17, 2026"),
    headline: L("Ein härterer Start", "A harder start"),
    items: [
      { title: L("Alte Kohlekraftwerke laufen weiter", "Old coal plants keep running"), text: L(`Jedes alte Kohlekraftwerk liefert zuerst ${Rules.coalBaseText()} seiner Leistung, erst danach kommen Wind und Sonne zum Zug. Das endet erst, wenn du es abschaltest. 100 % Ökostrom am ersten Tag geht nicht mehr.`, `Every old coal plant supplies ${Rules.coalBaseText()} of its power first; only then do wind and sun get their turn. That only ends when you shut it down. 100 % green power on day one is no longer possible.`) },
      { title: L("Belohnungen kommen am Abend", "Rewards arrive in the evening"), text: L(`Ein Erfolg leuchtet sofort auf, seine Belohnung kommt am Abend: höchstens ${Config.REWARDS_PER_EVENING} pro Abend, die ältesten zuerst.`, `An achievement lights up at once, its reward arrives in the evening: at most ${Config.REWARDS_PER_EVENING} per evening, oldest first.`) },
      { title: L("Polen", "Poland"), text: L("Mehr CO₂-Budget für die fünf alten Kohlekraftwerke.", "More CO₂ budget for the five old coal plants.") },
    ],
  },
  {
    // Play-test 5, second part (17 Dec).
    id: "2026-12-17c",
    date: L("17. Dezember 2026", "December 17, 2026"),
    items: [
      { title: L("Knick selbst wählen", "Choose the bend"), text: L("Beim Ziehen einer Trasse durch die gewünschte Ecke ziehen, oder F drücken: der Knick wechselt die Seite.", "When dragging a line, drag through the corner you want, or press F: the bend switches sides.") },
      { title: L("Trassen Stufe für Stufe tauschen", "Trade lines one step at a time"), text: L("2 kleine gegen 1 mittlere, 2 mittlere gegen 1 HGÜ. Der direkte Tausch klein gegen HGÜ fällt weg.", "2 small for 1 middle, 2 middle for 1 HVDC. The direct small-for-HVDC trade is gone.") },
      { title: L("Ruhigere Karte", "Calmer map"), text: L("Namen von Kohle-, Gas- und Atomkraftwerken erscheinen erst beim Drüberfahren, beim Anklicken oder mit dem passenden Bauwerkzeug.", "Names of coal, gas and nuclear plants appear only on hover, on click or with the matching build tool.") },
    ],
  },
  {
    // Play-test 5 (morning of 17 Dec).
    id: "2026-12-17b",
    date: L("17. Dezember 2026", "December 17, 2026"),
    items: [
      { title: L("Kürzere Dunkelflaute", "Shorter dark lull"), text: L("Sie dauert jetzt 24 statt 36 Stunden. Die kurzen Windflauten an Tag 3 und 6 bleiben.", "It now lasts 24 hours instead of 36. The short wind dips on days 3 and 6 stay.") },
      { title: L("Offshore-Paket mit echtem Preis", "Offshore package with a real price"), text: L("Es bringt 3 Windparks ohne HGÜ-Trasse und kostet weiter 2 kleine Trassen.", "It brings 3 wind farms without an HVDC line and still costs 2 small lines.") },
      { title: L("Feinschliff Balance", "Balance touch-ups"), text: L("Toulouse braucht etwas weniger Strom, Westjütland weht etwas schwächer, Polen hat mehr CO₂-Budget.", "Toulouse needs a bit less power, West Jutland is a bit less windy, Poland has a larger CO₂ budget.") },
      { title: L("Grenzpunkte zweizeilig", "Border points on two lines"), text: L("„Import/Export“ steht über dem Land, beides mittig.", "“Import/export” sits above the country, both centred.") },
    ],
  },
  {
    // Play-test 4 (evening of 16 Dec): the fixes that needed no design decision.
    id: "2026-12-17",
    date: L("17. Dezember 2026", "December 17, 2026"),
    items: [
      { title: L("Neu: die mittlere Trasse", "New: the middle line"), text: L("6 GW, zwischen klein und HGÜ (Taste M). Mit dem größeren Werkzeug auf eine Trasse klicken wertet sie eine Stufe auf. Kostenlose automatische Verbindungen sind jetzt immer so stark wie eine mittlere Trasse.", "6 GW, between small and HVDC (key M). Click a line with the bigger tool to upgrade it one step. Free automatic links are now always as strong as a middle line.") },
      { title: L("Umspannwerke zählen mehr", "Substations count for more"), text: L("Gebaute Trassen zu einem Umspannwerk tragen 1 GW mehr. Gas- und Kohlekraftwerke daneben verbinden sich selbst. Neues Aussehen.", "Lines you build to a substation carry 1 GW more. Gas and coal plants next to one connect by themselves. New look.") },
      { title: L("Keine Kabel mehr übereinander", "No more cables on top of each other"), text: L("Parks in einer Reihe verbinden sich nur mit dem Nachbarn. Zwei Trassen zwischen denselben Punkten liegen eng gebündelt.", "Parks in a row connect only to their neighbour. Two lines between the same points lie closely bundled.") },
      { title: L("Wetter und Balance", "Weather and balance"), text: L("Die Dunkelflaute ist schwächer, dafür kommen an Tag 3 und 6 kurze Windflauten. Neue Gebiete zählen in der ersten Stunde noch nicht als unterversorgt und bringen nur jedes zweite Mal eine Trasse. Großbritannien startet härter, Italien macht weniger Überschuss.", "The dark lull is weaker, but short wind dips come on days 3 and 6. New areas do not count as short in their first hour and bring a line only every second time. Great Britain starts harder, Italy makes less surplus.") },
      { title: L("Erfolge oben rechts, Speicher im Blick", "Achievements top right, storage in view"), text: L("Die Erfolge haben einen eigenen Knopf. Oben steht, wie voll alle Speicher sind, ob sie laden und wie lange sie reichen. Die Kampagne erklärt sich in drei Schritten.", "Achievements have their own button. The top bar shows how full all storage is, whether it charges and how long it lasts. The campaign explains itself in three steps.") },
      { title: L("Aufgeräumte Karten", "Tidier maps"), text: L("Auch in Österreich, Dänemark, Frankreich, Großbritannien und Polen liegt keine Stadt mehr in einer Wind- oder Solarzone. Österreichs Gold-Erfolge brauchen kein Meer mehr: 6 Windparks und ein Pumpspeicher im Gebirge.", "In Austria, Denmark, France, Great Britain and Poland too, no city sits inside a wind or solar zone any more. Austria's gold achievements no longer need a sea: 6 wind farms and a pumped storage in the mountains.") },
      { title: L("Volle Trassen sieht man wieder", "Full lines show again"), text: L("Auf einer vollen Trasse werden die Strom-Kugeln kleiner und durchsichtig, das Rot bleibt gut sichtbar.", "On a full line the power beads get smaller and see-through, so the red stays easy to see.") },
      { title: L("Strom fließt mit dem Tempo", "Power flows with the speed"), text: L("Bei 2× fließen die Kugeln doppelt so schnell, bei Pause stehen sie still.", "At 2× the beads flow twice as fast, at pause they stand still.") },
      { title: L("Italien aufgeräumt", "Italy tidied up"), text: L("Palermo, Bari, Tarent, Catania und Cagliari liegen nicht mehr mitten in Wind- und Solarzonen. Neu: eine Offshore-Zone vor Trapani für Windparks und Speicher auf See.", "Palermo, Bari, Taranto, Catania and Cagliari no longer sit inside wind and solar zones. New: an offshore zone off Trapani for wind farms and storage at sea.") },
      { title: L("Grenzpunkte heißen Import/Export", "Border points say import/export"), text: L("Sie liefern bei Mangel und nehmen Überschuss ab.", "They deliver when power is short and take surplus.") },
      { title: L("Kleinigkeiten", "Small fixes"), text: L("Die Legende „Reserve“ und „abgeregelt“ springt nicht mehr, der Knopf „Zeigen“ sitzt sauber im Rahmen, Windtexte passen zum Land, in Österreich heißt das Offshore-Paket Wind-Paket, und der Elektrolyseur erklärt den gemeinsamen Wasserstoff-Speicher.", "The “Reserve” and “curtailed” legend no longer jumps, the “Show” button sits cleanly in its frame, wind texts fit the country, in Austria the offshore package is a wind package, and the electrolyser explains the shared hydrogen store.") },
    ],
  },
  {
    // Henrik, 2026-12-16: one big release note with everything from today,
    // German and English, scrollable when it is long. It covers the two
    // earlier entries of today, so a player who missed them sees each change
    // once (unseenNews drops covered entries).
    id: "2026-12-16c",
    date: L("16. Dezember 2026", "December 16, 2026"),
    headline: L("Großes Update", "Big update"),
    covers: ["2026-12-16b", "2026-12-16"],
    items: [
      { group: L("Neu heute Abend", "New tonight"), title: L("Zwischenfälle", "Incidents"), text: L("Ab Tag 2: Ein Sturm kappt eine Trasse, ein Kraftwerk fällt aus oder eine Stadt braucht plötzlich mehr Strom. Jeder Zwischenfall wird 1–2 Stunden vorher auf der Karte angesagt.", "From day 2: a storm cuts a line, a plant breaks down or a city suddenly needs more power. Each incident is announced on the map 1–2 hours ahead.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Blackout mit Vorwarnung", "Blackout with a warning"), text: L("Eine Stadt mit zu wenig Strom blinkt erst gelb, dann rot mit „Blackout in … h“. Notbremse: „Lastabwurf“ in der Info-Karte einer Industrie nimmt sie 3 Stunden vom Netz.", "A city short of power first flashes yellow, then red with “Blackout in … h”. Emergency brake: “Shed load” on an industry's info card takes it off the grid for 3 hours.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Elektrolyseur", "Electrolyser"), text: L("Macht aus Ökostrom-Überschuss Wasserstoff. Gaskraftwerke verbrennen ihn zuerst, ohne CO₂. Jedes Land startet mit einem. Taste E.", "Turns surplus green power into hydrogen. Gas plants burn it first, with no CO₂. Every country starts with one. Key E.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Herausforderung des Tages", "Daily challenge"), text: L("Jeden Tag ein Land und eine Karte, für alle gleich. Eigene Bestenliste und ein Ergebnis zum Teilen.", "One country and one map a day, the same for everyone. Its own leaderboard and a result to share.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Kampagne mit Sternen", "Campaign with stars"), text: L("Bis zu 3 Sterne je Land für deinen Bestwert. Ein Vorschlag zeigt das nächste Land, und Sterne bringen ein paar Extra-Teile zum Start.", "Up to 3 stars per country for your best score. A suggestion shows the next country, and stars bring a few extra pieces to start.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Abendangebote mit Haken", "Evening deals with a catch"), text: L("Jeden Abend eine starke Karte, die etwas kostet: Vorrat, CO₂-Budget oder weniger Leistung.", "Every evening one strong card that costs something: stock, CO₂ budget or less output.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("24-Stunden-Prognose", "24-hour forecast"), text: L("Wind und Sonne für die nächsten 24 Stunden, die Dunkelflaute in Grau. So lassen sich Speicher und Reserven planen.", "Wind and sun for the next 24 hours, the dark lull in gray. Plan storage and reserves with it.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Tagesrückblick", "Day review"), text: L("Am Abend: der Tag Stunde für Stunde, die schwierigste Stunde und ein Tipp.", "In the evening: the day hour by hour, the hardest hour and one tip.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Kohle abschalten", "Shut down coal"), text: L("Die Info-Karte eines Kohlekraftwerks hat jetzt einen Knopf „Abschalten“ und zeigt, wie viel es gestern lief.", "A coal plant's info card now has a “Shut down” button and shows how much it ran yesterday.") },
      { group: L("Neu heute Abend", "New tonight"), title: L("Länder neu abgestimmt", "Countries rebalanced"), text: L("Alle Länder sind jetzt ungefähr gleich schwer. Frankreich, Italien und Polen starten mit einem anderen Vorrat.", "All countries are now about equally hard. France, Italy and Poland start with a different stock.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Englisch", "English"), text: L("Das Spiel gibt es jetzt auch auf Englisch. Umschalten mit dem Knopf „English“ auf dem Startbildschirm oder im Menü.", "The game now speaks English too. Switch with the “Deutsch” button on the start screen or in the menu.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Gaskraftwerk", "Gas plant"), text: L("Flüssiggas (LNG), 3 GW: springt vor der Kohle ein und hat halb so viel CO₂. Jedes Land startet mit einem. Taste G.", "Liquefied gas (LNG), 3 GW: steps in before coal with half the CO₂. Every country starts with one. Key G.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Dunkelflaute an Tag 5", "Dark lull on day 5"), text: L("36 Stunden kaum Wind und Sonne, vorher angekündigt. Speicher und Reserven einplanen.", "36 hours with hardly any wind or sun, announced ahead. Plan storage and reserves.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Kleine Trassen tragen mehr", "Small lines carry more"), text: L("Eine kleine Trasse reicht für jede kleine Stadt. Zwei kleine lassen sich gegen eine HGÜ tauschen.", "One small line is enough for any small city. Trade two small lines for one HVDC.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Bauwerke verschieben", "Move buildings"), text: L("Ein eigenes Bauwerk anfassen und an den neuen Platz ziehen. Oder in der Info-Karte auf „Verschieben“ und dann auf den neuen Platz tippen.", "Grab one of your buildings and drag it to its new spot. Or tap “Move” on the info card, then tap the new spot.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Umspannwerk", "Substation"), text: L("Halbiert den Verlust auf langen Trassen und bindet Speicher daneben an.", "Halves the loss on long lines and connects storage next to it.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Exportweltmeister", "Export Champion"), text: L("Neuer Erfolg: Liefere an einem Tag die Hälfte des Export-Limits ins Ausland. Bronze für 1 Exporttag, Silber für 3, Gold für 5.", "New achievement: deliver half the export limit abroad in one day. Bronze for 1 export day, Silver for 3, Gold for 5.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Härtere Bewertung", "Tougher rating"), text: L("Die volle Punktzahl gibt es nur noch für eine richtig gute Woche. Jeder Teil zeigt, wo die vollen Punkte anfangen.", "Full points now only for a really good week. Each part shows where full points start.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Länder", "Countries"), text: L("Deutschland: Import aus Frankreich und Benelux. Österreich: Kohle in Voitsberg, Pumpspeicher im Gebirge lassen sich anschließen. Jedes Land startet mit einem eigenen Vorrat.", "Germany: imports from France and Benelux. Austria: coal in Voitsberg, and you can connect pumped storage in the mountains. Every country starts with its own stock.") },
      { group: L("Heute schon gekommen", "Earlier today"), title: L("Mehr Gefühl", "More feel"), text: L("Erfolge erscheinen groß über der Karte, mit Klang. Versorgungsringe und Strom auf den Trassen leuchten. Die Musik wechselt zwischen mehreren Stücken.", "Achievements show up big over the map, with sound. Supply rings and power on the lines glow. The music switches between several tracks.") },
    ],
  },
  {
    // Same day as the entry below, which was already live: a new id, so
    // players who saw that one still get this card.
    id: "2026-12-16b",
    date: L("16. Dezember 2026", "December 16, 2026"),
    items: [
      { title: L("Englisch", "English"), text: L("Das Spiel gibt es jetzt auch auf Englisch. Umschalten mit dem Knopf „English“ auf dem Startbildschirm oder im Menü.", "The game now speaks English too. Switch with the “Deutsch” button on the start screen or in the menu.") },
      { title: L("Verschieben per Ziehen", "Drag to move"), text: L("Ein eigenes Bauwerk anfassen und an den neuen Platz ziehen. Ein Hinweis oben auf der Karte sagt, was gerade passiert.", "Grab one of your buildings and drag it to its new spot. A hint at the top of the map says what is going on.") },
    ],
  },
  {
    id: "2026-12-16",
    date: L("16. Dezember 2026", "December 16, 2026"),
    items: [
      { title: L("Gaskraftwerk", "Gas plant"), text: L("Flüssiggas (LNG), 3 GW: springt vor der Kohle ein und hat halb so viel CO₂. Jedes Land startet mit einem. Taste G.", "Liquefied gas (LNG), 3 GW: steps in before coal with half the CO₂. Every country starts with one. Key G.") },
      { title: L("Dunkelflaute an Tag 5", "Dark lull on day 5"), text: L("36 Stunden kaum Wind und Sonne, vorher angekündigt. Speicher und Reserven einplanen.", "36 hours with hardly any wind or sun, announced ahead. Plan storage and reserves.") },
      { title: L("Kleine Trassen tragen mehr", "Small lines carry more"), text: L("Eine kleine Trasse reicht für jede kleine Stadt. Zwei kleine lassen sich gegen eine HGÜ tauschen.", "One small line is enough for any small city. Trade two small lines for one HVDC.") },
      { title: L("Bauwerke verschieben", "Move buildings"), text: L("Ein eigenes Bauwerk anfassen und an den neuen Platz ziehen. Oder in der Info-Karte auf „Verschieben“ und dann auf den neuen Platz tippen.", "Grab one of your buildings and drag it to its new spot. Or tap “Move” on the info card, then tap the new spot.") },
      { title: L("Umspannwerk", "Substation"), text: L("Halbiert den Verlust auf langen Trassen und bindet Speicher daneben an.", "Halves the loss on long lines and connects storage next to it.") },
      { title: L("Exportweltmeister", "Export Champion"), text: L("Neuer Erfolg: Liefere an einem Tag die Hälfte des Export-Limits ins Ausland. Bronze für 1 Exporttag, Silber für 3, Gold für 5.", "New achievement: deliver half the export limit abroad in one day. Bronze for 1 export day, Silver for 3, Gold for 5.") },
      { title: L("Härtere Bewertung", "Tougher rating"), text: L("Die volle Punktzahl gibt es nur noch für eine richtig gute Woche. Jeder Teil zeigt, wo die vollen Punkte anfangen.", "Full points now only for a really good week. Each part shows where full points start.") },
      { title: L("Länder", "Countries"), text: L("Deutschland: Import aus Frankreich und Benelux. Österreich: Kohle in Voitsberg, Pumpspeicher im Gebirge lassen sich anschließen. Jedes Land startet mit einem eigenen Vorrat.", "Germany: imports from France and Benelux. Austria: coal in Voitsberg, and you can connect pumped storage in the mountains. Every country starts with its own stock.") },
      { title: L("Mehr Gefühl", "More feel"), text: L("Erfolge erscheinen groß über der Karte, mit Klang. Versorgungsringe und Strom auf den Trassen leuchten. Die Musik wechselt zwischen mehreren Stücken.", "Achievements show up big over the map, with sound. Supply rings and power on the lines glow. The music switches between several tracks.") },
    ],
  },
];

/** Entries newer than the last one seen; none on a first visit or without storage. */
export function unseenNews(storage: StorageLike | null): NewsEntry[] {
  if (storage === null) return [];
  const seen = readText(storage, NEWS_KEY);
  if (seen === null) {
    const played = [SAVE_KEY, SETTINGS_KEY, HIGHSCORE_KEY].some((k) => readText(storage, k) !== null);
    if (!played) return [];
    return NEWS.slice(0, 1);
  }
  const fresh = NEWS.filter((e) => e.id > seen);
  const covered = new Set(fresh.flatMap((e) => e.covers ?? []));
  return fresh.filter((e) => !covered.has(e.id));
}

/** At page start: the entries to show (none on a first visit), and every
 * entry counts as seen from now on. */
export function takeUnseenNews(storage: StorageLike | null): NewsEntry[] {
  const news = unseenNews(storage);
  if (storage !== null && (news.length > 0 || readText(storage, NEWS_KEY) === null)) markNewsSeen(storage);
  return news;
}

/** Remember the newest entry as seen (one write; a failure is ignored, see above). */
export function markNewsSeen(storage: StorageLike | null): void {
  if (storage === null || NEWS.length === 0) return;
  writeText(storage, NEWS_KEY, NEWS[0].id);
}
