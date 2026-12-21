import { L } from "../i18n";

export interface GuideSheet {
  file: string;
  title: string;
  status: string;
  items: readonly string[];
}

/** Labels describe the requested cells; generated sheets can differ from them. */
export function guideSheets(): GuideSheet[] {
  const partial = L("Teilweise auf der Karte", "Partly used on the map");
  const interfacePartial = L("Teilweise in der Oberfläche", "Partly used in the interface");
  const draft = L("Nur Entwurf – nicht im Spiel", "Draft only – not in the game");
  return [
    { file: "map.png", title: L("1 · Kartenobjekte", "1 · Map pieces"), status: partial, items: [
      L("Industrie", "Industry"), L("Wohnhäuser", "Homes"), L("Kohlekraftwerk", "Coal plant"), L("Gaskraftwerk", "Gas plant"),
      L("Atomkraftwerk", "Nuclear plant"), L("Speicher", "Battery"), L("Umspannwerk", "Substation"), L("Elektrolyseur", "Electrolyser"),
      L("Grenzpunkt", "Border crossing"), L("Windturm", "Wind tower"), L("Rotor", "Rotor"), L("Solarmodul", "Solar panel"),
    ] },
    { file: "states.png", title: L("2 · Leitungen und Zustände", "2 · Lines and states"), status: partial, items: [
      L("Dach-Solar", "Rooftop solar"), L("Solar bei Nacht", "Solar at night"), L("Kleine Leitung", "Small line"), L("Mittlere Leitung", "Middle line"),
      L("HGÜ-Leitung", "HVDC line"), L("Strompunkt", "Power dot"), L("Blitz", "Lightning"), L("Baupunkt", "Build token"),
      L("Leitungsbruch", "Broken line"), L("Kraftwerksausfall", "Plant outage"), L("Bedarfsspitze", "Demand spike"), L("Häuser ohne Strom", "Unpowered homes"),
    ] },
    { file: "03-symbols.png", title: L("3 · Symbole", "3 · Symbols"), status: interfacePartial, items: [
      L("Auswählen", "Select"), L("Abreißen", "Demolish"), L("Rückgängig", "Undo"), L("Hilfe", "Help"),
      L("Statistik", "Chart"), L("Pokal", "Trophy"), L("Menü", "Menu"), L("Ökostrom", "Green power"),
      L("Uhr", "Clock"), L("Wind-Upgrade", "Wind upgrade"), L("Tag", "Day"), L("Nacht", "Night"),
    ] },
    { file: "04-interface-and-medals.png", title: L("4 · Oberfläche und Medaillen", "4 · Interface and medals"), status: interfacePartial, items: [
      L("Großes Panel", "Large panel"), L("Karte", "Card"), L("Zahlenfeld", "Number tile"), L("Warnfeld", "Warning tile"),
      L("Knopf", "Button"), L("Hauptknopf", "Main button"), L("Menüzeile", "Menu row"), L("Namensschild", "Nameplate"),
      L("Warnschild", "Warning plate"), L("Bronze", "Bronze"), L("Silber", "Silver"), L("Gold", "Gold"),
    ] },
    { file: "05-night-numbers-weather.png", title: L("5 · Nacht und Wetter", "5 · Night and weather"), status: draft, items: [
      L("Häuser bei Nacht", "Homes at night"), L("Industrie bei Nacht", "Industry at night"), L("Kohle aus", "Coal shut down"), L("Gas ohne Flamme", "Gas without flame"),
      L("Strompreis", "Power price"), L("CO₂", "CO₂"), L("Wasserstofftank", "Hydrogen tank"), L("Wind", "Wind"),
      L("Windstille", "Still turbine"), L("Stecker getrennt", "Unplugged cable"), L("Weltstromnetz", "World grid"), L("Forschung", "Research"),
    ] },
    { file: "06-evening-cards.png", title: L("6 · Abendkarten", "6 · Evening cards"), status: interfacePartial, items: [
      L("Größere Rotoren", "Longer blades"), L("Solarforschung", "Improved solar"), L("Heiße Leitung", "Hot cable"), L("Supraleiter", "Superconductor"),
      L("Gasturbine", "Gas turbine"), L("Offener Speicher", "Open battery"), L("Kohle-Deal", "Coal deal"), L("Billig-Module", "Cheap solar"),
      L("Offshore-Paket", "Offshore wind"), L("Speicher-Leasing", "Battery lease"), L("Gas-Vertrag", "Gas contract"), L("Genehmigung", "Building permit"),
    ] },
    { file: "07-countries-and-modes.png", title: L("7 · Länder und Spielmodi", "7 · Countries and game modes"), status: interfacePartial, items: [
      L("Deutschland", "Germany"), L("Österreich", "Austria"), L("Dänemark", "Denmark"), L("Frankreich", "France"),
      L("Italien", "Italy"), L("Großbritannien", "Britain"), L("Polen", "Poland"), L("Kalender", "Calendar"),
      L("Sternepfad", "Star path"), L("Schloss", "Padlock"), L("Spanien", "Spain"), L("Kohlewende", "Coal transition"),
    ] },
  ];
}
