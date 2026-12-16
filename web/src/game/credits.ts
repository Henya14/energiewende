// menu.gd CREDITS for the web build: [heading, lines]. The Godot build named
// the Godot Engine here; the browser build is made with Preact and Vite.
export interface CreditsSection {
  heading: string;
  lines: readonly string[];
}

export const CREDITS: readonly CreditsSection[] = [
  { heading: "Spiel", lines: ["Henrik Élő: Idee, Spieldesign und Programmierung, mit Claude (Anthropic)"] },
  {
    heading: "Schriften",
    lines: [
      "Fraunces – The Fraunces Project Authors, SIL Open Font License 1.1 (Google Fonts)",
      "Nunito – The Nunito Project Authors, SIL Open Font License 1.1 (Google Fonts)",
    ],
  },
  { heading: "Klänge und Musik", lines: ["Alle Geräusche und die Hintergrundmusik werden im Spiel erzeugt (prozedural, keine Aufnahmen)."] },
  {
    heading: "Bibliotheken",
    lines: [
      "Preact – MIT-Lizenz. © 2015-present Jason Miller",
      "Vite – MIT-Lizenz. © 2019-present VoidZero Inc. and Vite contributors",
    ],
  },
];
