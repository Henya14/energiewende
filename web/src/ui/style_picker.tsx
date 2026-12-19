// Style picker overlay: select between available visual styles for the scenery.

import { L, lang } from "../i18n";
import type { GameApi } from "../game/api";
import { PICKABLE_STYLES, getStyleDescription, getStyleName } from "../scenery/styles";
import { Sheet, titleSize, textSize } from "./overlays";

function StyleCard({
  styleId,
  isSelected,
  onSelect,
}: {
  styleId: string;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const style = PICKABLE_STYLES.find((s) => s.id === styleId);
  if (!style) return null;

  const currentLang = lang() as "de" | "en";
  const name = getStyleName(style, currentLang);
  const description = getStyleDescription(style, currentLang);

  return (
    <button
      class={isSelected ? "pick on" : "pick"}
      style={{ minHeight: "120px" }}
      data-style-id={styleId}
      onClick={onSelect}
      aria-pressed={isSelected}
    >
      <img class="style-preview" src={`${import.meta.env.BASE_URL}styles/preview-${styleId}.jpg`} alt="" />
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
  );
}

export function StylesSheet({ game }: { game: GameApi }) {
  const currentStyle = game.settings.style;
  const first = game.overlay.kind === "styles" && game.overlay.first === true;
  const w = 640;

  return (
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
          />
        ))}
      </div>
      {first
        ? <button class="btn big on" data-first-style onClick={() => game.finishStylePick()}>{L("Diesen Stil wählen", "Use this style")}</button>
        : <button class="btn big" onClick={() => game.showOverlay({ kind: "menu" })}>{L("Zurück", "Back")}</button>}
    </Sheet>
  );
}
