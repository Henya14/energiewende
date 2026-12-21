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
import { SAVE_KEY, SETTINGS_KEY, playedOldVersion, readText, writeText, type StorageLike } from "./storage";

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
  /** The drawing above the items (ui/balance_picture.tsx). */
  picture?: "balance";
}

/** Newest first. Add a new entry on top for the next update. */
export const NEWS: readonly NewsEntry[] = [
  {
    // Henrik, 2026-12-20/21: Germany is the first level and was the hardest for
    // newcomers; 100 points must be reachable; playing it safe is no third star.
    id: "2026-12-21a",
    date: L("21. Dezember 2026", "December 21, 2026"),
    headline: L("Die neue Kampagne", "The new campaign"),
    picture: "balance",
    items: [
      { title: L("Alle fangen neu an", "Everyone starts afresh"), text: L("Alle Länder sind neu ausbalanciert, alte Spielstände passen nicht mehr dazu. Laufende Spiele, Bestwerte und Sterne beginnen deshalb bei null. Deine Einstellungen bleiben.", "Every country has a new balance, and old games no longer fit it. Running games, best scores and stars therefore start from zero. Your settings stay.") },
      { title: L("Neu: Spanien, das Finale", "New: Spain, the finale"), text: L("Träge Atomkraft, Hitzewelle, Pumpspeicher, Dunkelflaute, spätes Abendessen und zwei Inseln, die ein Seekabel brauchen: alles in einer Woche. Spanien öffnet sich, sobald jedes andere Land mindestens einen Stern hat. Einen Stern gibt es nur für ein gewonnenes Spiel mit genug Punkten. In der Herausforderung des Tages kommt Spanien nicht vor.", "Sluggish nuclear power, a heat wave, pumped storage, a dark lull, late dinner and two islands that need a subsea cable: all in one week. Spain opens as soon as every other country has at least one star. A star only comes from a won game with enough points. Spain is never the daily challenge.") },
      { title: L("Deutschland ist leichter", "Germany is easier"), text: L("In der Dunkelflaute brauchen Wohngebiete in Deutschland nur noch 5 % mehr Strom statt 20 %, und du startest mit einem Speicher und einer kleinen Trasse mehr.", "In the dark lull, residential areas in Germany need only 5 % more power instead of 20 %, and you start with one more storage and one more small line.") },
      { title: L("Österreich ist etwas leichter", "Austria is a little easier"), text: L("Auch hier startest du mit einem Speicher mehr, und in der Dunkelflaute brauchen Wohngebiete 20 % mehr Strom statt 30 %.", "Here, too, you start with one more storage, and in the dark lull residential areas need 20 % more power instead of 30 %.") },
      { title: L("Eine Karte zu jedem Land", "A card for every country"), text: L("Vor dem Spiel steht kurz da, was in diesem Land anders ist und worauf du achten solltest. Du kannst sie für jedes Land abschalten und mit „?“ neben dem Ländernamen wieder öffnen.", "Before the game, a card says briefly what is different in this country and what to watch out for. You can switch it off for each country and open it again with the “?” next to the country's name.") },
      { title: L("Ein Rundgang für den Anfang", "A tour for the start"), text: L("Das allererste Spiel in Deutschland beginnt mit sieben kurzen Schritten: Bauteile, Strompreis, Wetter und mehr. Über „?“ und „Rundgang zeigen“ kannst du ihn jederzeit ansehen.", "The very first game in Germany begins with seven short steps: parts, power price, weather and more. You can see it any time with “?” and “Show the tour”.") },
      { title: L("Hinweise im richtigen Moment", "Hints at the right moment"), text: L("Am ersten Tag erklärt eine Karte die Dunkelflaute, am zweiten kommt eine Erinnerung. In der Dunkelflaute schaltest du wartende Gaskraftwerke mit einem Knopf ein, und nach viel Umbauen steht da, wann der Strompreis wieder einen Windpark zulässt.", "On day one a card explains the dark lull, on day two comes a reminder. In the dark lull one button switches on waiting gas plants, and after a lot of rebuilding a note says when the power price allows a wind farm again.") },
      { title: L("Neue Reihenfolge der Kampagne", "New campaign order"), text: L("Von leicht nach schwer: Deutschland, Polen, Frankreich, Italien, Österreich, Großbritannien, Dänemark, Spanien. Auf dem Startbildschirm stehen sie jetzt so nummeriert. Bis auf das Finale ist jedes Land frei wählbar.", "From easy to hard: Germany, Poland, France, Italy, Austria, Great Britain, Denmark, Spain. The start screen now numbers them that way. Every country except the finale can be played at any time.") },
      { title: L("Deine Punkte beim Spielen", "Your points while playing"), text: L("Oben steht jetzt, wie viele Punkte es gäbe, wenn alles so bleibt und du die Woche schaffst, und wie viel bis zum nächsten Stern fehlt. Fahr mit der Maus darauf oder tippe es an, dann siehst du, woher die Punkte kommen.", "The top now shows how many points you would get if everything stays as it is and you last the week, and how far the next star is. Hover over it or tap it to see where the points come from.") },
      { title: L("Größere Trassen", "Bigger lines"), text: L("Jede Stufe trägt doppelt so viel wie die davor: klein 4,5 GW, mittel 9 statt 6, HGÜ 18 statt 8. Zwei Trassen gegen die nächstgrößere zu tauschen lohnt sich jetzt. Supraleiter bringen +6 statt +3 GW, automatische Verbindungen bleiben bei 6 GW.", "Every step carries twice as much as the one before: small 4.5 GW, middle 9 instead of 6, HVDC 18 instead of 8. Trading two lines for the next bigger one now pays off. Superconductors bring +6 instead of +3 GW, automatic links stay at 6 GW.") },
      { title: L("Neue Orte sind immer erreichbar", "New towns can always be reached"), text: L("Jeder neue Ort bringt jetzt eine kleine Trasse mit, nicht nur jeder dritte. Neue Orte kommen näher an ihrem echten Platz und nicht mehr hinter einem Berg, etwa Villach, Nizza und Grenoble. Dafür liegt das Solarfeld in Oberkärnten jetzt etwas weiter westlich.", "Every new town now brings a small line, not just every third. New towns come up closer to their real place and no longer behind a mountain, such as Villach, Nice and Grenoble. For that, the solar field in Upper Carinthia moved a little to the west.") },
      { title: L("Dänemark, Polen, Großbritannien, Frankreich", "Denmark, Poland, Great Britain, France"), text: L("Dänemark startet mit zwei HGÜ mehr und einem Gaskraftwerk weniger, und der Strompreis fällt schneller. Polen hat ein größeres CO₂-Budget. In Großbritannien brauchen Wohngebiete in der Dunkelflaute 20 % mehr Strom statt 5 %. Frankreich startet mit einem Windpark weniger.", "Denmark starts with two more HVDC lines and one gas plant less, and its power price falls faster. Poland has a bigger CO₂ budget. In Great Britain, residential areas need 20 % more power in the dark lull instead of 5 %. France starts with one wind farm less.") },
      { title: L("Italiens Solarfelder liegen an Land", "Italy's solar fields are on land"), text: L("Die Solarfelder auf Sizilien und im Salento lagen zum großen Teil im Meer. Sie sind jetzt kleiner und liegen weiter im Land, mit mindestens so viel Platz zum Bauen wie vorher.", "The solar fields in Sicily and Salento lay largely in the sea. They are now smaller and further inland, with at least as much room to build as before.") },
      { title: L("Volle Ökostrom-Punkte je Land", "Full green points per country"), text: L("Bisher überall ab 90 % Ökostrom. Jetzt in Polen schon ab 75 %, Dänemark und Österreich ab 93 %, Spanien ab 94 %, Italien, Großbritannien und Frankreich ab 95 %. In Deutschland bleibt es bei 90 %.", "So far from 90 % green power everywhere. Now from 75 % in Poland, Denmark and Austria from 93 %, Spain from 94 %, Italy, Great Britain and France from 95 %. In Germany it stays at 90 %.") },
      { title: L("Kleine Lücken kosten nichts", "Small gaps cost nothing"), text: L("Die Punkte für die Versorgung bleiben voll, solange höchstens 0,5 % des Stroms gefehlt hat. Für die vollen Export-Punkte reichen jetzt 10 GWh am Tag statt 15.", "The supply points stay full as long as at most 0.5 % of the power was missing. Full export points now need 10 GWh a day instead of 15.") },
      { title: L("Sterne brauchen mehr Punkte", "Stars need more points"), text: L("Der dritte Stern kommt später: Deutschland 92 statt 87, Polen 90 statt 75, Italien 88 statt 85, Österreich 90 statt 88, Großbritannien 92 statt 90, Dänemark 95 statt 88. In Dänemark und Polen gibt es den ersten Stern jetzt ab 40 statt 35 Punkten und den zweiten ab 60 statt 55. Wer die alten Kohlekraftwerke bis nach der Dunkelflaute laufen lässt, gewinnt sicher, aber ohne dritten Stern.", "The third star comes later: Germany 92 instead of 87, Poland 90 instead of 75, Italy 88 instead of 85, Austria 90 instead of 88, Great Britain 92 instead of 90, Denmark 95 instead of 88. In Denmark and Poland the first star now needs 40 points instead of 35 and the second 60 instead of 55. Keeping the old coal plants until after the dark lull wins safely, but without the third star.") },
      { title: L("Schweizer Netzplan: Linien bis zur Mitte", "Swiss transit plan: lines to the middle"), text: L("Im Stil Schweizer Netzplan laufen einzelne Trassen jetzt gerade auf die Mitte der Orte zu, statt schräg daran vorbei.", "In the Swiss transit plan style, single lines now run straight to the middle of the places instead of past them at a slant.") },
      { title: L("Stile groß ansehen", "See the styles large"), text: L("Bei der Auswahl des Stils öffnet ein Klick auf das Bild es groß, und du kannst die Stile durchblättern.", "When you pick a style, a click on its picture opens it large, and you can page through the styles.") },
    ],
  },
  {
    // Henrik, 2026-12-19: three new looks, picked once on the first visit.
    id: "2026-12-19b",
    date: L("19. Dezember 2026", "December 19, 2026"),
    headline: L("Such dir deinen Stil aus", "Pick your style"),
    items: [
      { title: L("Drei neue Stile", "Three new styles"), text: L("Gemütliches Abendrot, Minimales Pixelnetz und Schweizer Netzplan. Original bleibt.", "Cosy sunset, Minimal pixel grid and Swiss transit plan. Original stays.") },
      { title: L("Ausprobieren und wählen", "Try and choose"), text: L("Beim ersten Start klickst du dich durch und nimmst, was dir gefällt.", "On your first start you click through them and keep the one you like.") },
      { title: L("Jederzeit wechseln", "Switch at any time"), text: L("Am Computer oben rechts, am Handy im Menü.", "At the top right on a computer, in the menu on a phone.") },
      { title: L("Tag und Nacht", "Day and night"), text: L("Sonne, Mond, Wolken und Windräder bewegen sich im Hintergrund.", "Sun, moon, clouds and turbines move in the background.") },
      { title: L("Fehler behoben", "Bug fixed"), text: L("Auf einer Trasse mit nur Kohlestrom lief manchmal eine grüne Kugel.", "A green ball sometimes ran along a line that carried only coal power.") },
      { title: L("Weniger Ruckeln", "Less stutter"), text: L("Der erste Klick und der Stilwechsel reagieren schneller.", "The first click and switching styles respond faster.") },
    ],
  },
  {
    // Henrik and Sven, 2026-12-19: the price was hidden on the left, new areas came as a surprise.
    id: "2026-12-19a",
    date: L("19. Dezember 2026", "December 19, 2026"),
    headline: L("Alles Wichtige im Blick", "Everything important in view"),
    items: [
      { title: L("Das Wichtigste oben", "The key numbers on top"), text: L("Strompreis, Ökostrom, CO₂-Budget und Wasserstoff stehen jetzt groß über der Karte und werden rot, wenn du aufpassen musst. Auch abends bei der Auswahl. Export, Speicher und mehr klappst du mit „Details“ auf; das bleibt so, wie du es lässt.", "Power price, green power, CO₂ budget and hydrogen now stand large above the map and turn red when you need to watch out. Also in the evening while you pick. Export, storage and more unfold with “Details”, which stays the way you leave it.") },
      { title: L("Sehen, was morgen kommt", "See what comes tomorrow"), text: L("Neue Gebiete der nächsten 24 Stunden stehen mit Uhrzeit und Bedarf auf der Karte, auf der Abendkarte und in der Vorschau. Sie kommen jetzt auch nachts und mittags und halten mehr Abstand voneinander.", "New areas of the next 24 hours are shown with their hour and demand on the map, on the evening card and in the forecast. They now also come at night and at noon, and keep more distance from each other.") },
      { title: L("Neue Preise", "New prices"), text: L("Der Strompreis startet bei 20 statt 25 ct/kWh und fällt schneller. Ein Windpark kostet 4 ct statt 5, ein Gaskraftwerk 2,5 statt 1,5 und ein Kohlekraftwerk 3 statt 2.", "The power price starts at 20 instead of 25 ct/kWh and falls faster. A wind farm costs 4 ct instead of 5, a gas plant 2.5 instead of 1.5 and a coal plant 3 instead of 2.") },
      { title: L("Gas und Kohle warten auch", "Gas and coal have to wait too"), text: L("Am Limit von 45 ct/kWh lassen sich auch Gas- und Kohlekraftwerke nicht mehr bauen. Trassen, Umspannwerke und Speicher gehen immer.", "At the limit of 45 ct/kWh gas and coal plants can no longer be built either. Lines, substations and storage always work.") },
      { title: L("Lange Trassen kosten mehr", "Long lines cost more"), text: L("Der Preis einer Trasse hängt jetzt von ihrer Länge ab. Dafür bringt jede Abendlieferung eine kleine Trasse mehr.", "The price of a line now depends on its length. In return every evening delivery brings one more small line.") },
      { title: L("Abreißen gibt etwas zurück", "Demolishing gives something back"), text: L("Wer abreißt, senkt den Strompreis um die Hälfte dessen, was der Bau gekostet hat.", "Demolishing lowers the power price by half of what the building added.") },
      { title: L("Preis-Vorschau", "Price preview"), text: L("Die Info-Karte zeigt, wie der Strompreis in den nächsten 24 Stunden fällt und wann dein Bauwerk passt.", "The info card shows how the power price falls over the next 24 hours and when your building fits.") },
      { title: L("Alle Gaskraftwerke auf einmal", "All gas plants at once"), text: L("Mit einem Knopf gehen alle Gaskraftwerke an oder in Bereitschaft.", "One button switches all gas plants on or to standby.") },
      { title: L("Drei Sterne sind schwerer", "Three stars are harder"), text: L("Der dritte Stern braucht jetzt mehr Punkte: Deutschland 87, Österreich 88, Dänemark 88, Frankreich 97, Italien 85, Großbritannien 90. Polen bleibt bei 75. Das gilt auch für alte Bestwerte, also kann ein dritter Stern wegfallen.", "The third star now needs more points: Germany 87, Austria 88, Denmark 88, France 97, Italy 85, Great Britain 90. Poland stays at 75. That also counts for old best scores, so a third star can go away.") },
    ],
  },
  {
    // Henrik, 2026-12-18: building only in the morning was dull; the evening card was too long.
    id: "2026-12-18d",
    date: L("18. Dezember 2026", "December 18, 2026"),
    headline: L("Der Strompreis folgt dem Wetter", "The power price follows the weather"),
    items: [
      { title: L("Den ganzen Tag bauen", "Build all day long"), text: L("Der Strompreis fällt jetzt jede Stunde statt nur um Mitternacht: bei viel Wind und Sonne schnell, in der Flaute langsam. Ist etwas zu teuer, steht dabei, in wie vielen Stunden es etwa wieder geht.", "The power price now falls every hour instead of only at midnight: fast with much wind and sun, slowly in a lull. When something is too dear, the game says in about how many hours it will fit.") },
      { title: L("Kürzere Abendkarte", "A shorter evening card"), text: L("Der Abend kommt in kurzen Schritten: erst der Tag und was deine Forschung gebracht hat, dann die Auswahl für morgen. Dein Forschungsziel bestimmt, was du am nächsten Abend bekommst.", "The evening comes in short steps: first the day and what your research brought, then the picks for tomorrow. Your research goal decides what you get the next evening.") },
      { title: L("Trassen am Limit aufwerten", "Upgrade lines at the limit"), text: L("Auch bei 45 ct/kWh kannst du eine Trasse größer machen, so wie du eine neue bauen kannst.", "At 45 ct/kWh you can now make a line bigger, just as you can build a new one.") },
      { title: L("Fehler am 3. Abend behoben", "Bug on the 3rd evening fixed"), text: L("Am 3. und 4. Abend konnte die Abendkarte fehlen, und das Spiel ging nicht weiter. Das ist behoben, auch für gespeicherte Spiele.", "On the 3rd and 4th evening the evening card could be missing and the game did not go on. That is fixed, also for saved games.") },
      { title: L("Statistik", "Statistics"), text: L("Wer der Statistik zugestimmt hat, sendet jetzt auch die gewählte Forschung, den Strompreis im Spiel und zu welcher Spielzeit gebaut wird. Ausschalten geht im Menü.", "If you agreed to the statistics, they now also include the research you pick, the power price in the game and at what game time you build. You can switch them off in the menu.") },
    ],
  },
  {
    // Ben and Henrik, 2026-12-18: less luck with the cards.
    id: "2026-12-18c",
    date: L("18. Dezember 2026", "December 18, 2026"),
    headline: L("Forschung statt Kartenglück", "Research instead of lucky cards"),
    items: [
      { title: L("Dein Forschungsziel", "Your research goal"), text: L("Jeden Abend wählst du zusätzlich zu den Karten ein Ziel: Gasturbinen, Speichertechnik, Supraleiter, Hochtemperaturseile, Rotoren oder Solarforschung. Alle stehen offen da, nichts wird gezogen.", "Every evening, on top of the cards, you pick a goal: gas turbines, storage technology, superconductors, high-temp cables, rotors or solar research. All of them are on the table, nothing is drawn.") },
      { title: L("Am nächsten Abend ist es fertig", "Done the next evening"), text: L("Tagsüber zeigt ein Balken neben dem Tag, wie weit die Forschung ist.", "During the day a bar beside the day shows how far the research is.") },
      { title: L("Du entscheidest, was daraus wird", "You decide what comes of it"), text: L("Supraleiter zum Beispiel: alle HGÜ-Trassen +3 GW oder eine neue HGÜ-Trasse. Du kannst das Ergebnis auch für einen späteren Abend aufheben.", "Superconductors for example: +3 GW for all HVDC lines, or one new HVDC line. You can also keep the result for a later evening.") },
      { title: L("Nicht mehr unter den Karten", "No longer among the cards"), text: L("Supraleiter, Hochtemperaturseile, Größere Rotoren und Solarforschung gibt es nur noch über die Forschung.", "Superconductors, high-temp cables, bigger rotors and solar research now come only from research.") },
    ],
    picture: "balance",
  },
  {
    // Henrik and Sven, 2026-12-18: the power price as a brake on building.
    id: "2026-12-18b",
    date: L("18. Dezember 2026", "December 18, 2026"),
    headline: L("Der Strompreis ist da", "The power price is here"),
    items: [
      { title: L("Bauen treibt den Preis", "Building pushes the price"), text: L("Jeder Bau macht den Strom teurer, ein Windpark zum Beispiel um 5 ct/kWh. Danach fällt er wieder. Bei 45 ct/kWh ist erst mal Schluss mit Wind, Sonne und Abschalten. Trassen, Speicher, Gas und Kohle gehen immer.", "Every build makes power dearer, a wind farm by 5 ct/kWh for example. Then it falls again. At 45 ct/kWh wind, sun and shutdowns have to wait. Lines, storage, gas and coal always work.") },
      { title: L("Kohle abschalten kostet auch", "Shutting down coal counts too"), text: L("Ein altes Kraftwerk abzuschalten hebt den Preis um 5 ct/kWh. Alles sofort umstellen geht nicht mehr.", "Shutting down an old plant raises the price by 5 ct/kWh. Switching everything at once no longer works.") },
      { title: L("Weniger am Start, jeden Tag mehr", "Less at the start, more every day"), text: L("Du startest mit weniger Bauteilen. Dafür kommt jeden Abend eine Lieferung, zusätzlich zu den Karten.", "You start with fewer pieces. In return a delivery comes every evening, on top of the cards.") },
      { title: L("Gas ohne Kartenglück", "Gas without lucky cards"), text: L("Am 3. und 4. Abend kommt je ein Gaskraftwerk mit der Lieferung. So hat vor der Dunkelflaute jeder welche, egal welche Karten kamen.", "On the 3rd and 4th evening the delivery brings a gas plant each. So everyone has some before the dark lull, whatever the cards were.") },
      { title: L("Import wächst mit", "Import grows along"), text: L("Die Nachbarländer liefern jeden Tag mehr: in Deutschland je Grenzpunkt 5 GWh mehr als am Vortag. In der Dunkelflaute hilft das jetzt wirklich, und in Deutschland brauchen Wohngebiete dann 20 % mehr Strom statt 30 %.", "The neighbouring countries deliver more every day: in Germany 5 GWh more per border point than the day before. In the dark lull that now really helps, and in Germany residential areas need 20 % more power then instead of 30 %.") },
      { title: L("Pumpspeicher fassen doppelt", "Pumped storage holds double"), text: L("Speicher in Österreichs Bergen fassen doppelt so viel wie im Tal, nicht mehr dreimal so viel.", "Storage in Austria's mountains holds twice as much as in the valley, no longer three times.") },
      { title: L("Industrie arbeitet am Tag", "Industry works by day"), text: L("Industrie braucht tagsüber viel und nachts wenig. Wohngebiete brauchen morgens etwas, abends gegen 19 Uhr am meisten und nachts um 4 am wenigsten.", "Industry needs a lot by day and little at night. Residential areas need some in the morning, most around 19:00 and least at 4:00 at night.") },
      { title: L("Kraftwerke bleiben stehen", "Power plants stay put"), text: L("Kohle- und Gaskraftwerke lassen sich nicht mehr von Stadt zu Stadt tragen: Verschieben geht nicht, und abgerissen kommen sie nicht in den Vorrat zurück.", "Coal and gas plants can no longer be carried from town to town: they cannot be moved, and demolished ones do not come back to your stock.") },
      { title: L("Geteilte Trassen zählen einmal", "Split lines count once"), text: L("Ein Umspannwerk teilt eine Trasse in zwei Stücke. Sie kommt erst in den Vorrat zurück, wenn beide weg sind. Vorher gab es sie schon nach dem ersten zurück, und das zweite lief gratis weiter.", "A substation splits a line into two pieces. It comes back to your stock only when both are gone. Before, it came back after the first, and the second went on for free.") },
    ],
  },
  {
    // Sven, 2026-12-17/18, step 2; the play statistics showed games lost on
    // day 5 with 100 % green power and 10 to 12 storage units.
    id: "2026-12-18a",
    date: L("18. Dezember 2026", "December 18, 2026"),
    headline: L("Die Dunkelflaute ist wieder schaffbar", "The dark lull can be beaten again"),
    items: [
      { title: L("Mildere Dunkelflaute", "A milder dark lull"), text: L("Sie war zu hart: In Deutschland brauchten Wohngebiete 90 % mehr Strom, und das Spiel hat es nicht gesagt. Jetzt sind es 30 %, auch die anderen Länder sind milder, und Wetterbericht, Warnung und Tipp nennen die Zahl.", "It was too hard: in Germany residential areas needed 90 % more power, and the game never said so. Now it is 30 %, the other countries are milder too, and the weather report, the warning and the tip name the number.") },
      { title: L("Vorschau für den Bedarf", "A preview of the demand"), text: L("Am Rechner steht unter Wind und Sonne jetzt der Bedarf der nächsten 24 Stunden: Industrie, Wohngebiete und die höchste Stunde.", "On a computer the demand of the next 24 hours now sits below wind and sun: industry, residential areas and the highest hour.") },
      { title: L("Statistik am Ende", "Stats at the end"), text: L("Nach dem Spiel zeigt „Statistik“ jeden Tag als Balken und die Woche in Zahlen. Abgeregelter Strom steht jetzt auch in Prozent da.", "After the game “Stats” shows every day as a bar and the week in numbers. Curtailed power is now shown in percent too.") },
      { title: L("Speicher verlieren etwas", "Storage loses a little"), text: L("Jeder Speicher verliert 0,5 % seines Inhalts pro Stunde. Strom ewig aufheben geht nicht mehr.", "Every storage unit loses 0.5 % of its content per hour. Keeping power forever no longer works.") },
      { title: L("Mehr Platz für Wasserstoff", "More room for hydrogen"), text: L("Jeder weitere Elektrolyseur bringt 60 GWh Wasserstoff-Speicher mit.", "Every further electrolyser brings 60 GWh of hydrogen storage.") },
      { title: L("Weniger Strukturhilfe", "Less transition aid"), text: L("Ein altes Kraftwerk abzuschalten bringt 1 kleine Trasse und 1 Windpark statt 2 und 1, in Polen das Doppelte. Dafür ist Polens CO₂-Budget größer.", "Shutting down an old plant pays 1 small line and 1 wind farm instead of 2 and 1, double in Poland. In return Poland's CO₂ budget is bigger.") },
      { title: L("Aufgeräumt", "Tidied up"), text: L("Die Kampagne hat auf dem Startbildschirm einen eigenen Tab, die Tausch-Knöpfe zeigen die Trassen, große polnische Städte heißen auf Deutsch, und das Solargebiet Oberrhein ist größer.", "The campaign has its own tab on the start screen, the trade buttons show the lines, and the Upper Rhine solar zone is bigger.") },
    ],
  },
  {
    // Tester Sven: "show off my setup for a country's map" (Instagram, WhatsApp).
    // Henrik, 2026-12-17: picture and link together (share.ts).
    id: "2026-12-17i",
    date: L("17. Dezember 2026", "December 17, 2026"),
    headline: L("Zeig dein Netz", "Show off your grid"),
    items: [
      { title: L("Netz teilen", "Share your grid"), text: L("Am Ende der Woche und im Menü gibt es jetzt „Netz teilen“: ein Bild deiner Karte mit Land, Tag, Punkten und Ökostrom-Anteil, dazu ein Link. Auf dem Handy geht das Teilen-Menü auf, etwa für WhatsApp. Am Laptop wird das Bild geladen und der Link kopiert.", "At the end of the week and in the menu there is now \u201cShare grid\u201d: a picture of your map with country, day, points and green share, plus a link. On a phone the share menu opens, for WhatsApp for example. On a laptop the picture is downloaded and the link copied.") },
      { title: L("Geteilte Netze anschauen", "Look at shared grids"), text: L("Wer den Link öffnet, sieht dein Netz auf der Karte und kann hineinzoomen. Nur zum Anschauen: der eigene Spielstand bleibt, wie er ist. Mit „Selbst spielen“ geht es im selben Land los.", "Whoever opens the link sees your grid on the map and can zoom in. Just for looking: their own game stays as it is. \u201cPlay it yourself\u201d starts a game in the same country.") },
    ],
  },
  {
    // Sven, 2026-12-17 (feedback and WhatsApp): rewards at once, gas on/off,
    // lines back, the dark lull less of a gamble, Atomausstieg, two bugs.
    id: "2026-12-17h",
    date: L("17. Dezember 2026", "December 17, 2026"),
    headline: L("Sven hat gesprochen", "Sven has spoken"),
    items: [
      { title: L("Belohnungen sofort", "Rewards at once"), text: L("Wer einen Erfolg schafft, bekommt die Belohnung sofort in den Vorrat, nicht erst am Abend. Dafür sind die Erfolge seit heute schwerer.", "Reach an achievement and its reward goes into your stock at once, not in the evening. In return the achievements are harder since today.") },
      { title: L("Gaskraftwerke ein- und ausschalten", "Switch gas plants on and off"), text: L("In der Info-Karte eines Gaskraftwerks: „Einschalten“ lässt es vor dem Speicher laufen, damit der für den Abend voll bleibt. „Auf Bereitschaft“ (wie bisher) lässt es erst laufen, wenn der Speicher leer ist.", "On a gas plant's info card: “Switch on” runs it before the storage, so that stays full for the evening. “Standby” (as before) runs it only when the storage is empty.") },
      { title: L("Import vor dem Speicher", "Import before the storage"), text: L("Strom aus dem Ausland wird jetzt vor dem Speicher genutzt. Der Speicher bleibt länger voll.", "Power from abroad is now used before the storage. The storage stays full for longer.") },
      { title: L("Trassen zurücktauschen", "Trade lines back"), text: L("Neue Knöpfe: 1 HGÜ → 2 mittlere und 1 mittlere → 2 kleine Trassen.", "New buttons: 1 HVDC → 2 middle and 1 middle → 2 small lines.") },
      { title: L("Dunkelflaute ohne Glücksspiel", "Dark lull without the gamble"), text: L("Bis zur Dunkelflaute bietet jeder Abend +2 Speicher oder +1 Gaskraftwerk an.", "Until the dark lull every evening offers +2 storage or +1 gas plant.") },
      { title: L("Etwas weniger am Start", "A little less at the start"), text: L("Weil die Belohnungen jetzt sofort kommen, starten Österreich, Dänemark und Frankreich mit einem Speicher weniger, und die Dunkelflaute ist überall etwas kälter.", "Because rewards now come at once, Austria, Denmark and France start with one storage less, and the dark lull is a bit colder everywhere.") },
      { title: L("Atomausstieg in Frankreich", "Nuclear phase-out in France"), text: L("Frankreich hat keine Kohle, dafür jetzt den Atomausstieg: AKW abschalten gegen Strukturhilfe, eins pro Tag. Bronze für eins, Silber für alle, Gold für alle bis Ende Tag 4. Wer es wagt.", "France has no coal, so it now has the nuclear phase-out: shut down a nuclear plant for transition aid, one a day. Bronze for one, silver for all, gold for all by the end of day 4. If you dare.") },
      { title: L("Weiter immer weiter", "On and On"), text: L("Das Gold für die ganze Woche heißt jetzt „Weiter immer weiter“.", "The gold for the whole week is now called “On and On”.") },
      { title: L("Behoben", "Fixed"), text: L("Zurück auf der Karte während der Abendkarten gehen Hover und Klick wieder. Eine Leitung, die der Sturm gekappt hat, kann man erst nach dem Sturm abreißen.", "Back on the map during the evening cards, hover and click work again. A line cut by the storm can only be torn down after the storm.") },
    ],
  },
  {
    // Henrik, 2026-12-17: Denmark's wind gold came with 4 wind farms, and the
    // coal badge did not fit countries with two plants (or none).
    id: "2026-12-17g",
    date: L("17. Dezember 2026", "December 17, 2026"),
    headline: L("Erfolge, die zu jedem Land passen", "Achievements that fit every country"),
    items: [
      { title: L("Gold kommt nach Silber", "Gold comes after silver"), text: L("Rückenwind Gold heißt jetzt 6 Windparks, 2 davon auf See. Speicherkraft Gold heißt 4 Speicher, einer davon auf See (in Österreich im Gebirge). Abreißen und auf See neu bauen reicht nicht mehr.", "Tailwind gold now means 6 wind farms, 2 of them at sea. Storage Power gold means 4 storage units, one at sea (in Austria in the mountains). Tearing down and rebuilding at sea is no longer enough.") },
      { title: L("Nur was am Netz ist, zählt", "Only what is on the grid counts"), text: L("Parks und Speicher zählen für Erfolge nur, wenn ihr Strom eine Stadt erreicht. Irgendwo hinstellen und wieder abreißen bringt nichts mehr.", "Farms and storage count for achievements only when their power reaches a city. Dropping them anywhere and tearing them down again earns nothing any more.") },
      { title: L("Kohleausstieg mit Frist", "Coal phase-out with a deadline"), text: L("Bronze: ein altes Kohlekraftwerk abschalten. Silber: alle. Gold: alle bis Ende Tag 4, vor der Dunkelflaute (Polen: Tag 5). Nach dem ersten Abschalten sagt dir das Spiel die Frist, und im Erfolge-Fenster steht, wenn sie vorbei ist.", "Bronze: shut down one old coal plant. Silver: all of them. Gold: all of them by the end of day 4, before the dark lull (Poland: day 5). After the first shutdown the game tells you the deadline, and the achievements window says when it is over.") },
      { title: L("Frankreich ohne Kohle-Erfolg", "France without the coal badge"), text: L("Frankreich hat keine alten Kohlekraftwerke, darum gibt es dort den Kohleausstieg nicht: 18 statt 21 Erfolge.", "France has no old coal plants, so it has no coal phase-out badge: 18 instead of 21 achievements.") },
      { title: L("Parks auf See verbinden sich wieder", "Farms at sea link up again"), text: L("Windparks und Speicher auf See verbinden sich wieder kostenlos miteinander. Nur zwischen zwei Inseln braucht es weiter die HGÜ-Trasse. Dänemark wird dadurch leichter, dafür ist die Dunkelflaute dort wieder kälter.", "Wind farms and storage at sea link to each other for free again. Only between two islands do you still need the HVDC line. That makes Denmark easier, so its dark lull is colder again.") },
      { title: L("Trassen machen Platz", "Lines make room"), text: L("Taucht eine neue Stadt direkt auf einer Trasse auf, macht die Trasse einen Bogen um sie, statt mitten durch zu laufen. Eine neue Trasse wird nicht mehr auf eine alte gelegt.", "When a new city comes up right on a line, the line bends around it instead of running through it. A new line is no longer laid on top of an old one.") },
    ],
  },
  {
    // Henrik, 2026-12-17: "every country at least a coin flip, harder for
    // smart players, and not luck". Measured with a smarter, fair bot.
    id: "2026-12-17f",
    date: L("17. Dezember 2026", "December 17, 2026"),
    headline: L("Weniger Glück, mehr Können", "Less luck, more skill"),
    items: [
      { title: L("Die Dunkelflaute ist überall gleich", "The dark lull is the same for everyone"), text: L("Bisher war sie je nach Spiel mal schwach, mal dreimal so stark. Jetzt ist sie in jedem Spiel gleich stark, und kälter: Wohnungen brauchen in ihr mehr Strom. Wer Speicher und Reserven plant, kommt durch.", "Until now it was weak in one game and three times as strong in another. Now it is equally strong in every game, and colder: homes need more power during it. Plan storage and reserves and you get through.") },
      { title: L("Faire Zwischenfälle", "Fair incidents"), text: L("Stürme, Ausfälle und Bedarfsspitzen werden 2 Stunden früher angekündigt und kommen nie in der Dunkelflaute. Ein Sturm trifft nie die einzige Trasse einer Stadt.", "Storms, outages and demand peaks are announced 2 hours earlier and never come during the dark lull. A storm never hits a city's only line.") },
      { title: L("Keine neue Stadt in der Dunkelflaute", "No new city during the dark lull"), text: L("Ein neues Gebiet, das in die Dunkelflaute fallen würde, kommt erst danach.", "A new area that would arrive during the dark lull comes after it.") },
      { title: L("Frankreich: keine Revision am Tag 5", "France: no maintenance on day 5"), text: L("Kein Atomkraftwerk geht am Tag der Dunkelflaute in Revision. Dafür sind Frankreichs Sterne höher: ★ ab 60, ★★ ab 78, ★★★ ab 92 Punkten, weil es ohne Kohle viele Punkte leicht bekommt.", "No nuclear plant goes into maintenance on the dark-lull day. In return France's stars are higher: ★ from 60, ★★ from 78, ★★★ from 92 points, because without coal it earns many points easily.") },
      { title: L("Knapper Vorrat", "Tighter stock"), text: L("Nur jedes dritte neue Gebiet bringt eine Trasse mit, und es gibt kein Gaskraftwerk mehr zum Start. In Deutschland, Polen und Italien ist das CO₂-Budget kleiner: alle Kohle durchlaufen lassen geht nicht mehr.", "Only every third new area brings a line, and there is no gas plant at the start any more. Germany, Poland and Italy have a smaller CO₂ budget: running all the coal all week no longer works.") },
      { title: L("Dänemark: kein Gratis-Kabel übers Meer", "Denmark: no free cable across the sea"), text: L("Ein Umspannwerk verbindet sich nicht mehr kostenlos über Wasser. Übers Meer geht nur die HGÜ-Trasse. Dafür ist die Dunkelflaute in Dänemark milder, und die Sterne sind niedriger: ★ ab 35, ★★ ab 55, ★★★ ab 75 Punkten.", "A substation no longer links for free across water. Only the HVDC line crosses the sea. In return the dark lull in Denmark is milder, and the stars are lower: ★ from 35, ★★ from 55, ★★★ from 75 points.") },
    ],
  },
  {
    // Henrik, 2026-12-17: again one big release note with everything from
    // today. It covers today's four earlier entries (unseenNews drops them).
    // Grouped by what the player meets (Henrik: "New tonight" / "Earlier
    // today" said when we built it, not what changed for the player).
    id: "2026-12-17e",
    date: L("17. Dezember 2026", "December 17, 2026"),
    headline: L("Großes Update", "Big update"),
    covers: ["2026-12-17d", "2026-12-17c", "2026-12-17b", "2026-12-17"],
    items: [
      // Henrik: players did not get these two from the card. Say what happens,
      // with numbers, and what to do about it.
      { group: L("Ein härterer Start", "A harder start"), title: L("Alte Kohlekraftwerke laufen mit", "Old coal plants keep running"), text: L(`Solange ein Kohlekraftwerk am Netz ist, liefert es immer ${Rules.coalBaseText()} seiner Leistung, zum Beispiel ${8 * Config.COAL_BASE_SHARE} von 8 GW, auch wenn Wind und Sonne genug hätten. Dein Ökostrom deckt nur den Rest. Darum startest du unter 100 % Öko. Mehr Öko gibt es nur, wenn du Kraftwerke abschaltest (nächster Punkt).`, `As long as a coal plant is on the grid, it always supplies ${Rules.coalBaseText()} of its power, for example ${8 * Config.COAL_BASE_SHARE} of 8 GW, even when wind and sun would be enough. Your green power only covers the rest. That is why you start below 100 % green. You only get more green power by shutting plants down (next point).`) },
      { group: L("Ein härterer Start", "A harder start"), title: L("Abschalten: vorher planen", "Shutting down: plan ahead"), text: L(`Rechtsklick auf ein altes Kohlekraftwerk schaltet es ab. Dafür gibt es Strukturhilfe (+${Config.COAL_SHUTDOWN_REWARD.line_small} kleine Trassen, +${Config.COAL_SHUTDOWN_REWARD.wind} Windpark) und mehr Öko. Aber die Trassen vom Spielstart, die es mit den Städten verbinden, verschwinden mit ihm. Bau also vorher eigene Leitungen und genug Wind, Sonne oder Speicher, sonst fehlt den Städten Strom. Pro Tag geht nur ein Kraftwerk, und die alten Trassen kannst du nicht vorher abreißen, um sie zu behalten.`, `Right-click an old coal plant to shut it down. That pays transition aid (+${Config.COAL_SHUTDOWN_REWARD.line_small} small lines, +${Config.COAL_SHUTDOWN_REWARD.wind} wind farm) and raises your green share. But the lines from the start of the game that connect it to the cities go with it. So first build your own lines and enough wind, sun or storage, or the cities run short. Only one plant per day, and you cannot demolish the old lines beforehand to keep them.`) },
      { group: L("Ein härterer Start", "A harder start"), title: L("Belohnungen kommen am Abend", "Rewards arrive in the evening"), text: L(`Ein Erfolg leuchtet sofort auf, seine Belohnung kommt aber erst am Abend, höchstens ${Config.REWARDS_PER_EVENING} pro Abend. Nur mehr CO₂-Budget gibt es sofort. Was noch wartet, steht bei den Erfolgen.`, `An achievement lights up at once, but its reward only arrives in the evening, at most ${Config.REWARDS_PER_EVENING} per evening. Only more CO₂ budget comes at once. What is still waiting is listed with the achievements.`) },
      { group: L("Ein härterer Start", "A harder start"), title: L("Sterne nur für Siege", "Stars only for wins"), text: L("Kampagnen-Sterne gibt es nur noch für gewonnene Spiele, nicht für verlorene mit vielen Punkten.", "Campaign stars now come only from won games, not from lost ones with many points.") },
      { group: L("Bauen", "Building"), title: L("Neu: die mittlere Trasse", "New: the middle line"), text: L("6 GW, zwischen klein und HGÜ (Taste M). Mit dem größeren Werkzeug auf eine Trasse klicken wertet sie eine Stufe auf. Tauschen geht Stufe für Stufe: 2 kleine gegen 1 mittlere, 2 mittlere gegen 1 HGÜ.", "6 GW, between small and HVDC (key M). Click a line with the bigger tool to upgrade it one step. Trading goes step by step: 2 small for 1 middle, 2 middle for 1 HVDC.") },
      { group: L("Bauen", "Building"), title: L("Knick selbst wählen", "Choose the bend"), text: L("Beim Ziehen einer Trasse durch die gewünschte Ecke ziehen, oder F drücken: der Knick wechselt die Seite.", "When dragging a line, drag through the corner you want, or press F: the bend switches sides.") },
      { group: L("Bauen", "Building"), title: L("Umspannwerke lohnen sich", "Substations pay off"), text: L("Trassen zu einem Umspannwerk tragen 1 GW mehr, Gas- und Kohlekraftwerke daneben verbinden sich von selbst. Kostenlose automatische Verbindungen sind jetzt so stark wie eine mittlere Trasse.", "Lines to a substation carry 1 GW more, and gas and coal plants next to one connect by themselves. Free automatic connections are now as strong as a middle line.") },
      { group: L("Bauen", "Building"), title: L("Ordentlichere Kabel", "Tidier cables"), text: L("Parks in einer Reihe verbinden sich nur mit dem Nachbarn. Zwei Trassen zwischen denselben Punkten liegen eng gebündelt statt übereinander.", "Parks in a row connect only to their neighbour. Two lines between the same points lie closely bundled instead of on top of each other.") },
      { group: L("Bauen", "Building"), title: L("Offshore-Paket", "Offshore package"), text: L("Es bringt 3 Windparks ohne HGÜ-Trasse und kostet 2 kleine Trassen. In Österreich heißt es Wind-Paket.", "It brings 3 wind farms without an HVDC line and costs 2 small lines. In Austria it is called the wind package.") },
      { group: L("Wetter", "Weather"), title: L("Dunkelflaute", "Dark lull"), text: L("Sie dauert jetzt 24 statt 36 Stunden und ist schwächer. Sie wird mittags am Tag davor angesagt, so kannst du die Speicher noch mit Sonne füllen. Dafür gibt es an Tag 3 und 6 kurze Windflauten, und während der Dunkelflaute keinen Hitzetag mehr.", "It now lasts 24 hours instead of 36 and is weaker. It is announced at noon the day before, so you can still fill storage with sun. Instead there are short wind dips on days 3 and 6, and no more hot days during the lull.") },
      { group: L("Länder und Karten", "Countries and maps"), title: L("Platz in den Zonen", "Room in the zones"), text: L("In Italien, Österreich, Dänemark, Frankreich, Großbritannien und Polen liegt keine Stadt mehr mitten in einer Wind- oder Solarzone. Italien hat eine Offshore-Zone vor Trapani. Österreichs Solarzone in Kärnten liegt jetzt im Tal statt auf den Bergen, und seine Gold-Erfolge brauchen kein Meer mehr.", "In Italy, Austria, Denmark, France, Great Britain and Poland no city sits inside a wind or solar zone any more. Italy has an offshore zone off Trapani. Austria's solar zone in Carinthia now lies in the valley instead of on the mountains, and its gold achievements no longer need the sea.") },
      { group: L("Länder und Karten", "Countries and maps"), title: L("Feinschliff Balance", "Balance touch-ups"), text: L("Großbritannien startet härter, Italien macht weniger Überschuss, Toulouse braucht etwas weniger Strom, Westjütland weht etwas schwächer, Polen hat mehr CO₂-Budget. Neue Gebiete zählen in der ersten Stunde noch nicht als unterversorgt und bringen nur jedes zweite Mal eine Trasse.", "Great Britain starts harder, Italy makes less surplus, Toulouse needs a bit less power, West Jutland is a bit less windy, Poland has more CO₂ budget. New areas do not count as undersupplied in their first hour and bring a line only every second time.") },
      { group: L("Besser zu sehen", "Easier to see"), title: L("Speicher und Erfolge im Blick", "Storage and achievements in view"), text: L("Oben steht, wie voll alle Speicher sind, ob sie laden und wie lange sie reichen. Die Erfolge haben einen eigenen Knopf oben rechts, und die Kampagne erklärt sich in drei Schritten.", "The top bar shows how full all storage is, whether it charges and how long it lasts. Achievements have their own button at the top right, and the campaign explains itself in three steps.") },
      { group: L("Besser zu sehen", "Easier to see"), title: L("Ruhigere Karte", "Calmer map"), text: L("Kraftwerksnamen erscheinen erst beim Drüberfahren, Anklicken oder mit dem passenden Werkzeug. Grenzpunkte heißen Import/Export: sie liefern bei Mangel und nehmen Überschuss ab. Volle Trassen sind gut rot zu sehen, und der Strom fließt im Spieltempo.", "Plant names appear only on hover, on click or with the matching tool. Border points are called import/export: they deliver when power is short and take surplus. Full lines show clearly in red, and power flows at the game speed.") },
      { group: L("Besser zu sehen", "Easier to see"), title: L("Richtig beschriftet", "Labelled right"), text: L("Gas und Atomkraft heißen im Strommix einer Stadt nicht mehr „Kohle“. Die Öko-Anzeige zeigt abends und am Ende den ganzen Tag statt 0 %. Dazu viele kleine Korrekturen an Texten und Knöpfen.", "Gas and nuclear are no longer called “coal” in a city's power mix. The green meter shows the whole day in the evening and at the end instead of 0 %. Plus many small fixes to texts and buttons.") },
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
    const played = playedOldVersion(storage) || [SAVE_KEY, SETTINGS_KEY, HIGHSCORE_KEY].some((k) => readText(storage, k) !== null);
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
