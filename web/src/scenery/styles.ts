// Visual style system: manages different aesthetics for the game scenery.
// Based on concept art designs in design/styles/: Pixel-Netz, Netzplan, Leitwarte,
// Skizzenbuch, Brettspiel, Holzfiguren, Solarfeld, Windpark, Hochspannung, Schaltplan

import type { Rgba } from "./colors";
import { hex } from "./colors";
import { LAYERS } from "./model";

/** A complete visual style with colors for day/night and all scenery layers. */
export interface Style {
  id: string;
  nameDE: string;
  nameEN: string;
  descriptionDE: string;
  descriptionEN: string;
  /** Layer colors: [night, day] for [sky_top, sky_mid, sky_low, tower]. */
  layers: readonly [Rgba, Rgba][];
  sky: {
    topNight: Rgba;
    topDay: Rgba;
    midNight: Rgba;
    midDay: Rgba;
    lowNight: Rgba;
    lowDay: Rgba;
    dusk: Rgba;
  };
  tower: {
    day: Rgba;
    moon: Rgba;
  };
}

/** All available visual styles, in order of presentation. */
export const STYLES: readonly Style[] = [
  {
    id: "pixel",
    nameDE: "Pixel-Netz",
    nameEN: "Pixel Net",
    descriptionDE: "16-Bit-Look zur Dämmerung",
    descriptionEN: "16-bit look at dusk",
    layers: [
      // Far layer
      [hex("#1b3253"), hex("#b7a46c")], // sea/coast
      // Mid layer
      [hex("#3c5640"), hex("#4f8cc9")], // land/river
      // Near layer
      [hex("#5a5048"), hex("#e6e1d3")], // mountain
    ],
    sky: {
      topNight: hex("#1b1e2c"),
      topDay: hex("#7c8396"),
      midNight: hex("#2c4f7c"),
      midDay: hex("#e4ddc4"),
      lowNight: hex("#4a9c94"),
      lowDay: hex("#b8973c"),
      dusk: hex("#52d86a"),
    },
    tower: {
      day: hex("#e4ddc4"),
      moon: hex("#f2ecd8"),
    },
  },

  {
    id: "netzplan",
    nameDE: "Netzplan",
    nameEN: "Network plan",
    descriptionDE: "Technische Zeichnung auf Zyanotypie",
    descriptionEN: "Engineering drawing on cyanotype",
    layers: [
      // Far layer
      [hex("#10305a"), hex("#eef4ff")],
      // Mid layer
      [hex("#1d4a80"), hex("#b9cdea")],
      // Near layer
      [hex("#173f70"), hex("#7fa0cc")],
    ],
    sky: {
      topNight: hex("#10305a"),
      topDay: hex("#eef4ff"),
      midNight: hex("#1d4a80"),
      midDay: hex("#b9cdea"),
      lowNight: hex("#8fb4e0"),
      lowDay: hex("#7fa0cc"),
      dusk: hex("#9cc3ef"),
    },
    tower: {
      day: hex("#eef4ff"),
      moon: hex("#b9cdea"),
    },
  },

  {
    id: "leitwarte",
    nameDE: "Leitwarte",
    nameEN: "Control room",
    descriptionDE: "Dunkles Bedienfeld des Netzoperators",
    descriptionEN: "Dark operator's control board",
    layers: [
      // Far layer
      [hex("#0a0e1a"), hex("#1a2238")],
      // Mid layer
      [hex("#0d1117"), hex("#161b22")],
      // Near layer
      [hex("#101418"), hex("#1c2128")],
    ],
    sky: {
      topNight: hex("#0a0e1a"),
      topDay: hex("#1a2238"),
      midNight: hex("#0d1117"),
      midDay: hex("#1c2128"),
      lowNight: hex("#0d1117"),
      lowDay: hex("#21262d"),
      dusk: hex("#2d333b"),
    },
    tower: {
      day: hex("#30363d"),
      moon: hex("#484f58"),
    },
  },

  {
    id: "skizze",
    nameDE: "Skizzenbuch",
    nameEN: "Sketchbook",
    descriptionDE: "Warm und handgezeichnet im Notizbuch",
    descriptionEN: "Warm and hand-drawn in notebook",
    layers: [
      // Far layer
      [hex("#4a3728"), hex("#e8d5c4")],
      // Mid layer
      [hex("#6b5444"), hex("#f0dcc8")],
      // Near layer
      [hex("#8b7355"), hex("#f5e6d3")],
    ],
    sky: {
      topNight: hex("#3a2820"),
      topDay: hex("#f4e4d0"),
      midNight: hex("#5a4a38"),
      midDay: hex("#f8ead8"),
      lowNight: hex("#7a6a58"),
      lowDay: hex("#fce8d0"),
      dusk: hex("#e8a477"),
    },
    tower: {
      day: hex("#f0dcc8"),
      moon: hex("#f8ead8"),
    },
  },

  {
    id: "brettspiel",
    nameDE: "Brettspiel",
    nameEN: "Board game",
    descriptionDE: "Spielbrett mit Holzfiguren unterm Schreibtischlicht",
    descriptionEN: "Board game with wooden pieces under desk lamp",
    layers: [
      // Far layer
      [hex("#2d2416"), hex("#d4a76a")],
      // Mid layer
      [hex("#483c2e"), hex("#e8c77f")],
      // Near layer
      [hex("#6b5d4f"), hex("#f0d699")],
    ],
    sky: {
      topNight: hex("#1a1410"),
      topDay: hex("#e8d4b0"),
      midNight: hex("#3d3228"),
      midDay: hex("#f4e0c0"),
      lowNight: hex("#5d5240"),
      lowDay: hex("#f8ead8"),
      dusk: hex("#d4a040"),
    },
    tower: {
      day: hex("#ebe7dd"),
      moon: hex("#f5f0e8"),
    },
  },

  {
    id: "holz",
    nameDE: "Holzfiguren",
    nameEN: "Wooden figures",
    descriptionDE: "Spielzeugkiste mit bunten Holzblöcken",
    descriptionEN: "Toybox with colorful wooden blocks",
    layers: [
      // Far layer
      [hex("#2a3f4a"), hex("#b8d4c8")],
      // Mid layer
      [hex("#3a5a6a"), hex("#d0e8dc")],
      // Near layer
      [hex("#4a7a8a"), hex("#e0f0f0")],
    ],
    sky: {
      topNight: hex("#1a2a35"),
      topDay: hex("#c8e0d8"),
      midNight: hex("#2a4a55"),
      midDay: hex("#e0f0f0"),
      lowNight: hex("#4a7a8a"),
      lowDay: hex("#e8f8f8"),
      dusk: hex("#7ab8c0"),
    },
    tower: {
      day: hex("#e8f8f8"),
      moon: hex("#f0feff"),
    },
  },

  {
    id: "solar",
    nameDE: "Solarfeld",
    nameEN: "Solar field",
    descriptionDE: "Erneuerbare Ressourcen: Solaranlagen in Reihen",
    descriptionEN: "Renewable resources: solar panels in rows",
    layers: [
      // Far layer
      [hex("#1a2a3a"), hex("#d4e4a0")],
      // Mid layer
      [hex("#2a3a50"), hex("#e8f0c0")],
      // Near layer
      [hex("#3a5a70"), hex("#f0f8e0")],
    ],
    sky: {
      topNight: hex("#0a1a2a"),
      topDay: hex("#d8f0a8"),
      midNight: hex("#1a3a4a"),
      midDay: hex("#e8f8c8"),
      lowNight: hex("#3a7a8a"),
      lowDay: hex("#f0f8e8"),
      dusk: hex("#b8d868"),
    },
    tower: {
      day: hex("#f8f8f0"),
      moon: hex("#fefef8"),
    },
  },

  {
    id: "wind",
    nameDE: "Windpark",
    nameEN: "Wind farm",
    descriptionDE: "Windkraftanlagen in landschaftlichem Blau",
    descriptionEN: "Wind turbines in scenic blue",
    layers: [
      // Far layer
      [hex("#1a3a5a"), hex("#a8c8e8")],
      // Mid layer
      [hex("#2a5a8a"), hex("#c0d8f0")],
      // Near layer
      [hex("#3a7aaa"), hex("#d8e8f8")],
    ],
    sky: {
      topNight: hex("#0a2a4a"),
      topDay: hex("#b0d0e8"),
      midNight: hex("#1a4a6a"),
      midDay: hex("#d0e0f0"),
      lowNight: hex("#4a8abc"),
      lowDay: hex("#e0f0f8"),
      dusk: hex("#7a9fd0"),
    },
    tower: {
      day: hex("#f0f0f0"),
      moon: hex("#f8f8f8"),
    },
  },

  {
    id: "hochspannung",
    nameDE: "Hochspannung",
    nameEN: "High voltage",
    descriptionDE: "Industrielle Stromtrassen und Masten",
    descriptionEN: "Industrial power lines and towers",
    layers: [
      // Far layer
      [hex("#1a2a3a"), hex("#c0c8d0")],
      // Mid layer
      [hex("#2a3a4a"), hex("#d0d8e0")],
      // Near layer
      [hex("#3a4a6a"), hex("#e0e8f0")],
    ],
    sky: {
      topNight: hex("#0a1a2a"),
      topDay: hex("#d0d8e0"),
      midNight: hex("#1a2a3a"),
      midDay: hex("#e0e8f0"),
      lowNight: hex("#3a5a7a"),
      lowDay: hex("#e8f0f8"),
      dusk: hex("#9aacb8"),
    },
    tower: {
      day: hex("#e0e8f0"),
      moon: hex("#f0f8f8"),
    },
  },

  {
    id: "schaltplan",
    nameDE: "Schaltplan",
    nameEN: "Circuit diagram",
    descriptionDE: "Elektronischer Schaltplan der Stromversorgung",
    descriptionEN: "Electronic circuit diagram of power supply",
    layers: [
      // Far layer
      [hex("#0d0f1a"), hex("#f0f2f8")],
      // Mid layer
      [hex("#1a1f2e"), hex("#e8eaf0")],
      // Near layer
      [hex("#252d40"), hex("#e0e2e8")],
    ],
    sky: {
      topNight: hex("#0a0d15"),
      topDay: hex("#f0f2f8"),
      midNight: hex("#15192a"),
      midDay: hex("#e8eaf0"),
      lowNight: hex("#252d40"),
      lowDay: hex("#d8dae0"),
      dusk: hex("#8a9cb0"),
    },
    tower: {
      day: hex("#f0f2f8"),
      moon: hex("#f8f9fc"),
    },
  },
];

/** The original game plus the three generated map-and-background styles. */
export const PICKABLE_STYLES: readonly Style[] = [
  {
    id: "original",
    nameDE: "Original",
    nameEN: "Original",
    descriptionDE: "Das bisherige Spielbrett",
    descriptionEN: "The original game board",
    layers: LAYERS.map((layer) => [hex(layer.night), hex(layer.day)]),
    sky: {
      topNight: hex("#121a2e"), topDay: hex("#7fa7c9"),
      midNight: hex("#2a3550"), midDay: hex("#cfe0e6"),
      lowNight: hex("#2f3a54"), lowDay: hex("#dde7e4"), dusk: hex("#e8a477"),
    },
    tower: { day: hex("#eef1f2"), moon: hex("#e9e4cf") },
  },
  { ...STYLES[3], id: "cosy", nameDE: "Gemütliches Abendrot", nameEN: "Cosy sunset",
    descriptionDE: "Warme 16-Bit-Landschaft", descriptionEN: "Warm 16-bit landscape",
    layers: [
      [hex("#3b3159"), hex("#8f86a8")],
      [hex("#2a2547"), hex("#6c7471"), ],
      [hex("#1c1b35"), hex("#4f6450")],
    ],
    tower: { day: hex("#f6ead2"), moon: hex("#efe6cc") },
  },
  { ...STYLES[0], id: "minimal", nameDE: "Minimales Pixelnetz", nameEN: "Minimal pixel grid",
    descriptionDE: "Klare Retro-Pixelgrafik", descriptionEN: "Clean retro pixel art",
    layers: [
      [hex("#344b59"), hex("#a3bda5")],
      [hex("#263d50"), hex("#609a98")],
      [hex("#1b3045"), hex("#31536b")],
    ],
    tower: { day: hex("#f5ead1"), moon: hex("#e8ecd8") },
  },
  { ...STYLES[1], id: "swiss", nameDE: "Schweizer Netzplan", nameEN: "Swiss transit plan",
    descriptionDE: "Technische Netzplan-Grafik", descriptionEN: "Technical transit-map graphics" },
];

export function isPickableStyle(id: string): boolean {
  return PICKABLE_STYLES.some((style) => style.id === id);
}

/** Get a style by ID, including legacy scenery styles. */
export function getStyle(id: string): Style {
  return PICKABLE_STYLES.find((s) => s.id === id) ?? STYLES.find((s) => s.id === id) ?? PICKABLE_STYLES[0];
}

/** Get the name in the current language (de or en). */
export function getStyleName(style: Style, lang: "de" | "en"): string {
  return lang === "de" ? style.nameDE : style.nameEN;
}

/** Get the description in the current language (de or en). */
export function getStyleDescription(style: Style, lang: "de" | "en"): string {
  return lang === "de" ? style.descriptionDE : style.descriptionEN;
}
