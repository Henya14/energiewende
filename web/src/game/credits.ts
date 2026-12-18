// menu.gd CREDITS for the web build: [heading, lines]. The Godot build named
// the Godot Engine here; the browser build is made with Preact and Vite.
import { L } from "../i18n";

export interface CreditsSection {
  heading: string;
  lines: readonly string[];
}

export const CREDITS: readonly CreditsSection[] = [
  { heading: L("Spiel", "Game"), lines: [L("Henrik Élő: Idee, Spieldesign und Programmierung, mit Claude (Anthropic)", "Henrik Élő: idea, game design and programming, with Claude (Anthropic)")] },
  {
    heading: L("Schriften", "Fonts"),
    lines: [
      "Fraunces – The Fraunces Project Authors, SIL Open Font License 1.1 (Google Fonts)",
      "Nunito – The Nunito Project Authors, SIL Open Font License 1.1 (Google Fonts)",
    ],
  },
  {
    heading: L("Klänge und Musik", "Sound and music"),
    lines: __BLESSING__
      ? [
          L("Geräusche und Hintergrundmusik werden im Spiel erzeugt (prozedural).", "Sounds and background music are generated in the game (procedural)."),
          L("Aufnahmen beim Segen, alle CC0 von freesound.org: Kargyraa von Hjaarlmarch, Höhlengesang von ItsThatRoboGuy, Oud von hammondman", "Recordings in the blessing, all CC0 from freesound.org: kargyraa by Hjaarlmarch, cave singing by ItsThatRoboGuy, oud by hammondman"),
        ]
      : [L("Alle Geräusche und die Hintergrundmusik werden im Spiel erzeugt (prozedural, keine Aufnahmen).", "All sounds and the background music are generated in the game (procedural, no recordings).")],
  },
  {
    heading: L("Bibliotheken", "Libraries"),
    lines: [
      L("Preact – MIT-Lizenz. © 2015-present Jason Miller", "Preact – MIT License. © 2015-present Jason Miller"),
      L("Vite – MIT-Lizenz. © 2019-present VoidZero Inc. and Vite contributors", "Vite – MIT License. © 2019-present VoidZero Inc. and Vite contributors"),
    ],
  },
];
