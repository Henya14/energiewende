import { h, render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import "../fonts.css";
import "./style_guide.css";
import { L, lang } from "../i18n";
import { CARD_ICONS } from "../game/hud_text";
import { Camera } from "../map/camera";
import { MapView } from "../map/map_view";
import { Scenery } from "../scenery/scenery";
import { getStyleName, PICKABLE_STYLES } from "../scenery/styles";
import { UPGRADES } from "../sim/config";
import { CardIcon } from "../ui/card_icon";
import { useUiStyleArt } from "../ui/style_art";
import "../ui/style_themes.css";
import { guideSheets, type GuideSheet } from "./style_guide_data";
import { makeStyleGuideFixture, setGuideIncident, type GuideIncident } from "./style_guide_fixture";

type GuideView = {
  view: MapView;
  scenery: Scenery;
  fixture: ReturnType<typeof makeStyleGuideFixture>;
};

function MapPreview({ style, hour, incident }: { style: string; hour: number; incident: GuideIncident }) {
  const stage = useRef<HTMLDivElement>(null);
  const mapCanvas = useRef<HTMLCanvasElement>(null);
  const sceneryCanvas = useRef<HTMLCanvasElement>(null);
  const guide = useRef<GuideView | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const host = stage.current, canvas = mapCanvas.current, background = sceneryCanvas.current;
    if (!host || !canvas || !background) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError(L("Karten-Vorschau konnte nicht gestartet werden.", "Could not start the map preview."));
      return;
    }
    const fixture = makeStyleGuideFixture();
    const view = new MapView();
    view.sim = fixture.sim;
    const camera = new Camera();
    view.camera = camera;
    const scenery = new Scenery(background);
    guide.current = { view, scenery, fixture };
    const resize = () => {
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      camera.resize(w, h, dpr);
      scenery.resize(w, h, dpr);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    let frame = 0, last = performance.now();
    const draw = (now: number) => {
      const delta = Math.min((now - last) / 1000, 0.1);
      last = now;
      scenery.frame(delta, fixture.sim);
      view.update(delta);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      view.draw(ctx);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      guide.current = null;
    };
  }, []);

  useEffect(() => {
    guide.current?.view.setStyle(style);
    guide.current?.scenery.setStyle(style);
  }, [style]);
  useEffect(() => {
    if (!guide.current) return;
    guide.current.fixture.sim.hourTotal = hour;
    guide.current.fixture.sim.nextSpawnAt = hour + 3;
    setGuideIncident(guide.current.fixture.sim, guide.current.fixture.targets, incident);
    guide.current.fixture.sim.revision += 1;
  }, [hour, incident]);
  useEffect(() => {
    if (!guide.current) return;
    const { sim, targets } = guide.current.fixture;
    setGuideIncident(sim, targets, incident);
  }, [incident]);

  return (
    <div ref={stage} class="map-preview">
      <canvas ref={sceneryCanvas} class="map-background" aria-hidden="true" />
      <canvas ref={mapCanvas} class="map-board" aria-label={L("Beispielkarte mit allen Kartentypen", "Example map with all map piece types")} />
      {error && <p class="map-error" role="alert">{error}</p>}
    </div>
  );
}

function SheetGallery({ style, sheet }: { style: string; sheet: GuideSheet }) {
  const [failed, setFailed] = useState(false);
  const url = `${import.meta.env.BASE_URL}styles/${style}/${sheet.file}`;
  useEffect(() => setFailed(false), [url]);
  return (
    <section class="sheet" aria-label={sheet.title}>
      <div class="section-title">
        <div><h3>{sheet.title}</h3><span class="status">{sheet.status}</span></div>
        <a href={url} target="_blank" rel="noreferrer">{L("Ganzes Bild öffnen ↗", "Open full sheet ↗")}</a>
      </div>
      <img class="sheet-preload" src={url} alt="" onError={() => setFailed(true)} />
      {failed ? <p role="alert">{L("Das Bild konnte nicht geladen werden.", "The image could not be loaded.")}</p> :
        <div class="asset-grid">
          {sheet.items.map((name, i) => (
            <figure class="asset" key={`${sheet.file}-${i}`}>
              <div class="asset-image" role="img" aria-label={`${i + 1}. ${name}`}
                style={{ backgroundImage: `url("${url}")`, backgroundPosition: `${(i % 4) * 100 / 3}% ${Math.floor(i / 4) * 50}%` }} />
              <figcaption><span>{String(i + 1).padStart(2, "0")}</span> {name}</figcaption>
            </figure>
          ))}
        </div>}
    </section>
  );
}

function CurrentCards({ style }: { style: string }) {
  const art = useUiStyleArt(style);
  return (
    <section ref={art.root} class="sheet ew-root guide-cards" data-style={style}>
      <div class="section-title">
        <div><h3>{L("Abendkarten im Spiel", "Evening cards in the game")}</h3>
          <span class="status live">{L("Alle Karten · vereinfachte Vorschau", "All cards · simplified preview")}</span></div>
      </div>
      {art.failed && <p role="alert">{L("Stilgrafiken konnten nicht geladen werden.", "Style artwork could not be loaded.")}</p>}
      <div class="card-grid">
        {UPGRADES.map((upgrade) => (
          <div class="game-card" key={upgrade.id}>
            <div class="card-top"><strong>{upgrade.title}</strong><CardIcon icon={CARD_ICONS[upgrade.id] ?? ""} cardId={upgrade.id} /></div>
            <p>{upgrade.text}</p>
            {upgrade.catchText && <small>{upgrade.catchText}</small>}
          </div>
        ))}
      </div>
    </section>
  );
}

type InterfaceView = "hud" | "menu" | "evening";
type GuideSection = "map" | "interface" | "cards" | "artwork";

function InterfacePreview({ style, view }: { style: string; view: InterfaceView }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const currentStyle = useRef(style);
  currentStyle.current = style;
  const sendStyle = () => {
    frame.current?.contentWindow?.postMessage({ type: "style-guide:set-style", style: currentStyle.current }, window.location.origin);
  };
  useEffect(sendStyle, [style, view]);
  return (
    <iframe ref={frame} class="interface-frame" title={L("Spieloberfläche im ausgewählten Stil", "Game interface in the selected style")}
      src={`./?scenario=${view === "evening" ? "upgrade&hours=20&endday=1" : "play"}&styleguide=1${view === "menu" ? "&menu=1" : ""}`}
      onLoad={sendStyle} />
  );
}

function App() {
  const [style, setStyle] = useState("original");
  const [hour, setHour] = useState(12);
  const [incident, setIncident] = useState<GuideIncident>("none");
  const [section, setSection] = useState<GuideSection>("map");
  const [interfaceView, setInterfaceView] = useState<InterfaceView>("hud");
  const [sheetIndex, setSheetIndex] = useState(0);
  const sheets = guideSheets();
  const selected = PICKABLE_STYLES.find((s) => s.id === style);
  const name = selected ? getStyleName(selected, lang()) : style;
  return (
    <main>
      <header class="intro">
        <a href="./">{L("← Zum Spiel", "← Back to game")}</a>
        <p class="eyebrow">ENERGIEWENDE / STYLE LAB</p>
        <h1>{L("Spielstile vergleichen", "Explore the game styles")}</h1>
        <p>{L("Eine sichere Vorschau aller Kartenobjekte und der kuratierten Entwürfe. Änderungen hier beeinflussen deinen Spielstand und deinen gewählten Spielstil nicht.",
          "A safe preview of the map pieces and curated artwork. Changes here do not affect your game save or selected style.")}</p>
      </header>
      <nav class="comparison-controls" aria-label={L("Stilvergleich", "Style comparison")}>
        <div class="control-row">
          <span class="control-label">{L("Stil", "Style")}</span>
          <div class="style-controls" role="group" aria-label={L("Spielstil wählen", "Select visual style")}>
            {PICKABLE_STYLES.map((s) => (
              <button key={s.id} type="button" class={style === s.id ? "style-button selected" : "style-button"}
                aria-pressed={style === s.id} onClick={() => setStyle(s.id)}>{getStyleName(s, lang())}</button>
            ))}
          </div>
        </div>
        <div class="control-row">
          <span class="control-label">{L("Ansicht", "View")}</span>
          <div class="view-controls" role="group" aria-label={L("Vorschau wählen", "Select preview")}>
            {([
              ["map", L("Karte", "Map")],
              ["interface", L("Spieloberfläche", "Game interface")],
              ["cards", L("Abendkarten", "Evening cards")],
              ["artwork", L("Bildtafeln", "Artwork")],
            ] as const).map(([id, label]) => (
              <button key={id} type="button" class={section === id ? "view-button selected" : "view-button"}
                aria-pressed={section === id} onClick={() => setSection(id)}>{label}</button>
            ))}
          </div>
        </div>
      </nav>
      {section === "map" && <section class="preview-section">
        <div class="section-title"><div><p class="eyebrow">{L("LIVE-VORSCHAU", "LIVE PREVIEW")}</p>
          <h2>{L("Die Karte", "The map")} <span> / {name}</span></h2></div>
          <span class="status live">{L("Echter Spiel-Renderer", "Actual game renderer")}</span></div>
        <p>{L("Alle elf Kartentypen, drei Leitungen, volle und leere Zustände sowie animierter Strom. Die Positionen sind nur Beispiele.",
          "All eleven map piece types, three line types, charged and unpowered states, and animated power. Positions are illustrative.")}</p>
        <div class="preview-controls">
          <label>{L("Tageszeit", "Time of day")}
            <select value={hour} onChange={(e) => setHour(Number(e.currentTarget.value))}>
              <option value={5}>{L("Morgendämmerung", "Dawn")}</option>
              <option value={6}>{L("Sonnenaufgang", "Sunrise")}</option>
              <option value={8}>{L("Morgen", "Morning")}</option>
              <option value={12}>{L("Tag", "Day")}</option>
              <option value={17}>{L("Später Nachmittag", "Late afternoon")}</option>
              <option value={18}>{L("Abend", "Evening")}</option>
              <option value={19}>{L("Sonnenuntergang", "Sunset")}</option>
              <option value={23}>{L("Nacht", "Night")}</option>
            </select>
          </label>
          <label>{L("Zwischenfall", "Incident")}
            <select value={incident} onChange={(e) => setIncident(e.currentTarget.value as GuideIncident)}>
              <option value="none">{L("Keiner", "None")}</option><option value="storm">{L("Leitungsbruch", "Broken line")}</option>
              <option value="outage">{L("Kraftwerksausfall", "Plant outage")}</option><option value="spike">{L("Bedarfsspitze", "Demand spike")}</option>
            </select>
          </label>
        </div>
        <MapPreview style={style} hour={hour} incident={incident} />
        <p class="note">{L("Warnringe und Energiefluss bleiben spielgesteuert. Die Karte ist eine isolierte Vorschau, kein Spielstand.",
          "Warning rings and power flow remain game-drawn. This is an isolated preview, not a saved game.")}</p>
      </section>}
      {section === "interface" && <section class="sheet">
        <div class="section-title"><div><p class="eyebrow">{L("ECHTE SPIELOBERFLÄCHE", "ACTUAL GAME INTERFACE")}</p>
          <h2>{L("HUD, Menü und Abend", "HUD, menu and evening")}</h2></div>
          <span class="status live">{L("Isolierte Spielvorschau", "Isolated game preview")}</span></div>
        <p class="interface-note">{L("Dies ist die echte Spieloberfläche mit dem ausgewählten Stil. Die Vorschau speichert kein Spiel. Im Abenddialog zeigt „Weiter“ die Karten.",
          "This is the actual game interface in the selected style. The preview does not save a game. In the evening dialog, select “Next” to see the cards.")}</p>
        <div class="style-controls">
          {(["hud", "menu", "evening"] as const).map((view) => <button type="button" class={interfaceView === view ? "style-button selected" : "style-button"}
            aria-pressed={interfaceView === view} onClick={() => setInterfaceView(view)} key={view}>
            {view === "hud" ? "HUD" : view === "menu" ? L("Menü", "Menu") : L("Abendkarten", "Evening cards")}
          </button>)}
        </div>
        <InterfacePreview style={style} view={interfaceView} />
      </section>}
      {section === "cards" && <CurrentCards style={style} />}
      {section === "artwork" && <>
      <section class="gallery-heading">
        <p class="eyebrow">{L("KURATIERTE ENTWÜRFE", "CURATED ARTWORK")}</p>
        <h2>{L("Die komplette Sammlung", "The complete collection")}</h2>
        {style === "original"
          ? <p>{L("Der Originalstil wird vom Spiel gezeichnet und hat keine generierten Bildtafeln. Die Karte und die Abendkarten oben zeigen den tatsächlichen Originalstil.",
            "The original style is drawn by the game and has no generated sprite sheets. The map and cards above show the actual original appearance.")}</p>
          : <p>{L("Alle sieben Originaltafeln als einzelne Felder. Beschriftungen zeigen die beauftragte Reihenfolge; die generierten Bilder können davon abweichen. Magenta ist der Quellhintergrund. Entwürfe sind keine Vorschau auf eine bereits integrierte Oberfläche.",
            "All seven source sheets, shown cell by cell. Labels describe the requested order; generated images may differ. Magenta is the source background. Drafts are not a preview of an already integrated interface.")}</p>}
      </section>
      <div class="preview-controls">
        <label>{L("Bildtafel", "Sheet")}
          <select value={sheetIndex} onChange={(e) => setSheetIndex(Number(e.currentTarget.value))}>
            {sheets.map((sheet, i) => <option value={i} key={sheet.file}>{sheet.title}</option>)}
            <option value={sheets.length}>{L("8–9 · Hintergründe", "8–9 · Backgrounds")}</option>
            <option value={sheets.length + 1}>{L("10 · Kartentextur", "10 · Map terrain")}</option>
          </select>
        </label>
      </div>
      {style !== "original" && (sheetIndex < sheets.length
        ? <SheetGallery key={`${style}-${sheets[sheetIndex].file}`} style={style} sheet={sheets[sheetIndex]} />
        : sheetIndex === sheets.length ? <section class="sheet">
          <div class="section-title"><div><h3>{L("8–9 · Hintergründe", "8–9 · Backgrounds")}</h3>
            <span class="status">{L("Tag im Spiel · Nachtbild nur Entwurf", "Day in game · night image is draft only")}</span></div></div>
          <div class="background-grid">
            {[["background.png", L("Tag · wird im Spiel eingefärbt", "Day · tinted in the game")],
              ["09-background-night-16x10.png", L("Nacht · ungenutzter Entwurf", "Night · unused draft")]].map(([file, label]) => (
              <figure key={file}><img src={`${import.meta.env.BASE_URL}styles/${style}/${file}`} alt={label} loading="lazy"
                onError={(e) => { e.currentTarget.alt = L("Bild konnte nicht geladen werden", "Image could not be loaded"); }} />
                <figcaption>{label}</figcaption></figure>
            ))}
          </div>
        </section> : <section class="sheet">
          <div class="section-title"><div><h3>{L("Kartentextur", "Map terrain")}</h3>
            <span class="status live">{L("Im Spiel", "In the game")}</span></div></div>
          {style === "cosy" ? <div class="background-grid"><figure>
            <img src={`${import.meta.env.BASE_URL}styles/cosy/terrain.jpg`} alt={L("Generierte Geländetextur für den gemütlichen Stil", "Generated terrain texture for the Cosy style")} />
            <figcaption>{L("Wird auf die Landflächen jedes Landes zugeschnitten.", "Clipped to each country's land, including islands.")}</figcaption>
          </figure></div> : <p>{L("Dieser Stil zeichnet das Gelände ohne generierte Textur.", "This style draws its terrain without a generated texture.")}</p>}
        </section>)}
      </>}
    </main>
  );
}

document.documentElement.lang = lang();
const root = document.getElementById("app");
if (!root) throw new Error("Style guide root not found");
render(<App />, root);
