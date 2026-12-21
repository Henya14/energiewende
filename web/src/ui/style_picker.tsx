// Style picker overlay: select between available visual styles for the scenery.

import { useEffect, useRef, useState } from "preact/hooks";
import { L, lang } from "../i18n";
import type { GameApi } from "../game/api";
import { PICKABLE_STYLES, getStyleDescription, getStyleName } from "../scenery/styles";
import { Sheet, titleSize, textSize } from "./overlays";

function StyleCard({
  styleId,
  isSelected,
  onSelect,
  onZoom,
}: {
  styleId: string;
  isSelected: boolean;
  onSelect: () => void;
  onZoom: () => void;
}) {
  const style = PICKABLE_STYLES.find((s) => s.id === styleId);
  if (!style) return null;

  const currentLang = lang() as "de" | "en";
  const name = getStyleName(style, currentLang);
  const description = getStyleDescription(style, currentLang);

  return (
    <div class={isSelected ? "pick style-card on" : "pick style-card"}>
      {/* Henrik, 2026-12-21: the picture opens large, the text below picks the style. */}
      <button class="style-zoom" data-style-zoom={styleId} onClick={onZoom} aria-label={L(`${name}: Bild vergrößern`, `${name}: enlarge the picture`)}>
        <img class="style-preview" src={`${import.meta.env.BASE_URL}styles/preview-${styleId}.jpg`} alt="" />
        <svg class="style-lens" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="12.5" cy="12.5" r="6" />
          <path d="M17 17l5 5M12.5 10v5M10 12.5h5" />
        </svg>
      </button>
      <button class="style-take" data-style-id={styleId} onClick={onSelect} aria-pressed={isSelected}>
        <span class="pick-title" style={{ fontSize: titleSize(name, 160) + "px" }}>
          {name}
        </span>
        <span class="pick-text" style={{ fontSize: textSize(description, 160) + "px" }}>
          {description}
        </span>
        {isSelected && (
          <span class="pick-foot">
            <span style={{ color: "var(--ok)" }}>✓ {L("Ausgewählt", "Selected")}</span>
          </span>
        )}
      </button>
    </div>
  );
}

/** One style's picture as large as the screen allows: of the phone game on an
 * upright phone. Arrows go to the next style, so they can be compared. */
function StyleLarge({ styleId, show, onSelect, onClose }: { styleId: string; show: (id: string) => void; onSelect: () => void; onClose: () => void }) {
  const at = PICKABLE_STYLES.findIndex((s) => s.id === styleId);
  const style = PICKABLE_STYLES[at];
  const go = (by: number): void => show(PICKABLE_STYLES[(at + by + PICKABLE_STYLES.length) % PICKABLE_STYLES.length].id);
  const take = useRef<HTMLButtonElement>(null);
  useEffect(() => take.current?.focus(), []);
  useEffect(() => {
    // Before the game's own keys: Esc closes the picture, not the picker below it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  const name = getStyleName(style, lang() as "de" | "en");
  const src = `${import.meta.env.BASE_URL}styles/large-${styleId}`;
  return (
    <div class="ov style-large" role="dialog" aria-modal="true" aria-label={name} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <picture key={styleId}>
        <source media="(orientation: portrait) and (max-width: 700px)" srcset={`${src}-phone.jpg`} />
        <img src={`${src}.jpg`} alt={L(`Das Spiel im Stil ${name}`, `The game in the style ${name}`)} onClick={onClose} />
      </picture>
      <div class="style-large-bar">
        <span>
        <button class="btn" onClick={() => go(-1)} aria-label={L("Voriger Stil", "Previous style")}>‹</button>
        <strong>{name}</strong>
        <button class="btn" onClick={() => go(1)} aria-label={L("Nächster Stil", "Next style")}>›</button>
        </span>
        <span>
        <button class="btn" onClick={onClose}>{L("Zurück", "Back")}</button>
        <button class="btn on" ref={take} onClick={onSelect}>{L("Auswählen", "Select")}</button>
        </span>
      </div>
    </div>
  );
}

export function StylesSheet({ game }: { game: GameApi }) {
  const currentStyle = game.settings.style;
  const first = game.overlay.kind === "styles" && game.overlay.first === true;
  const w = 640;
  const [large, setLarge] = useState<string | null>(null);

  return (
    <>
    <Sheet
      title={first ? L("Wähle deinen Stil", "Choose your style") : L("Spielstil", "Visual style")}
      body={first
        ? L("So soll dein Spiel aussehen. Du kannst den Stil jederzeit ändern: am Computer oben rechts, am Handy im Menü.",
          "This is how your game will look. You can change the style at any time: at the top right on a computer, in the menu on a phone.")
        : L("Wähle einen Stil für Karte und Oberfläche.", "Choose a style for the map and interface.")}
      width={w}
    >
      <div
        style={{
          display: "grid",
          // Two by two: all four in one look, also on a phone.
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: "12px",
          marginBottom: "20px",
        }}
      >
        {PICKABLE_STYLES.map((style) => (
          <StyleCard
            key={style.id}
            styleId={style.id}
            isSelected={style.id === currentStyle}
            onSelect={() => {
              game.setStyle(style.id);
            }}
            onZoom={() => setLarge(style.id)}
          />
        ))}
      </div>
      {first
        ? <button class="btn big on" data-first-style onClick={() => game.finishStylePick()}>{L("Diesen Stil wählen", "Use this style")}</button>
        : <button class="btn big" onClick={() => game.showOverlay({ kind: "menu" })}>{L("Zurück", "Back")}</button>}
    </Sheet>
    {large !== null && <StyleLarge styleId={large} show={setLarge} onClose={() => setLarge(null)} onSelect={() => { game.setStyle(large); setLarge(null); }} />}
    </>
  );
}
