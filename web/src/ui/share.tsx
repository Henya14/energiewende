// "Netz teilen" (end card and menu) and the bar over a grid someone shared.
// Logic in src/game/share.ts, the picture in src/map/share_image.ts.
import { useEffect, useRef, useState } from "preact/hooks";
import { L } from "../i18n";
import type { GameApi } from "../game/api";
import { captionLine, encodeSnap, fileName, resultOf, sendShare, shareText, shareUrl, snapOf, type ShareDeps, type ShareOutcome, type SharePayload, type ShareResult } from "../game/share";
import * as Geo from "../sim/geo";
import type { Sim } from "../sim/sim";
import { canvasToPng, renderShareCanvas } from "../map/share_image";

/** The address shown under the picture, e.g. henya14.github.io/energiewende. */
export function shortAddress(href: string): string {
  try {
    const u = new URL(href);
    return (u.host + u.pathname).replace(/\/(index\.html)?$/, "");
  } catch {
    return "";
  }
}

/** Picture, text and link for `sim` (null when the picture cannot be made). */
export async function preparePayload(sim: Sim, result: ShareResult, href: string): Promise<SharePayload | null> {
  try {
    const url = shareUrl(href, await encodeSnap(snapOf(sim, result)));
    const addr = shortAddress(href);
    const sub = addr === "" ? "Energiewende" : `Energiewende · ${addr}`;
    const canvas = Geo.withCountry(sim.country, () => renderShareCanvas(sim, captionLine(sim.country, result), sub));
    if (canvas === null) return null;
    const file = await canvasToPng(canvas, fileName(sim.country, result));
    return file === null ? null : { file, text: shareText(sim.country, result), url };
  } catch {
    return null;
  }
}

/** What this browser offers for sharing. */
export function browserShareDeps(): ShareDeps {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  return {
    share: nav?.share !== undefined ? (d) => nav.share(d) : undefined,
    canShare: nav?.canShare !== undefined ? (d) => nav.canShare(d) : undefined,
    download: (file) => {
      const a = document.createElement("a");
      const href = URL.createObjectURL(file);
      a.href = href;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Some browsers start the download after click() returns.
      setTimeout(() => URL.revokeObjectURL(href), 10000);
    },
    copy: nav?.clipboard !== undefined ? (t) => nav.clipboard.writeText(t) : undefined,
  };
}

export function outcomeText(o: ShareOutcome | "busy" | "idle", copied: boolean): string {
  switch (o) {
    case "busy":
      return L("Bild wird gemacht …", "Making the picture …");
    case "shared":
      return L("Geteilt!", "Shared!");
    case "downloaded":
      return copied
        ? L("Bild geladen, Link kopiert: beides in die Nachricht einfügen.", "Picture downloaded, link copied: put both into your message.")
        : L("Bild geladen. Den Link gibt es hier nicht zum Kopieren.", "Picture downloaded. The link could not be copied here.");
    case "failed":
      return L("Teilen ging nicht.", "Sharing didn't work.");
    default:
      return "";
  }
}

/** "Netz teilen": picture and link of the game on the board. The picture is
 * made as soon as the button shows (phones allow the share menu only right
 * after a tap, so the tap must not wait for drawing). end: the end card's
 * rating. Taps while one share is running are ignored (no second menu). */
/** look: "big" green button (end card), "pick" a card like the other menu
 * entries, "top" a small button in the top bar. The top bar stays mounted
 * for the whole game, so there the picture is made fresh when the pointer
 * comes near (hover/focus), not only once. */
export function ShareButton({ game, end, look = "big" }: { game: GameApi; end?: { score: number; label: string; won: boolean }; look?: "big" | "pick" | "top" }) {
  const sim = game.sim;
  const [state, setState] = useState<ShareOutcome | "busy" | "idle">("idle");
  const [copied, setCopied] = useState(false);
  const ready = useRef<Promise<SharePayload | null> | null>(null);
  const busy = useRef(false);
  const prepare = (): void => {
    if (busy.current) return;
    ready.current = sim === null ? null : preparePayload(sim, resultOf(sim, end), location.href);
  };
  useEffect(prepare, [sim, end?.score]);
  if (sim === null) return null;
  const click = async (): Promise<void> => {
    if (busy.current || ready.current === null) return;
    busy.current = true;
    setState("busy");
    try {
      const p = await ready.current;
      if (p === null) {
        setState("failed");
        return;
      }
      const r = await sendShare(p, browserShareDeps());
      setCopied(r.copied);
      setState(r.outcome === "cancelled" ? "idle" : r.outcome);
    } finally {
      busy.current = false;
    }
  };
  const msg = outcomeText(state, copied);
  if (look === "top") {
    return (
      <span class="share-top">
        <button class="btn share-btn" data-tip={L("Bild und Link deines Netzes, z. B. für WhatsApp", "Picture and link of your grid, e.g. for WhatsApp")} onPointerEnter={prepare} onFocus={prepare} onClick={() => void click()} aria-busy={state === "busy"}>
          {L("Teilen", "Share")}
        </button>
        {msg !== "" && <span class={state === "failed" ? "share-pop danger" : "share-pop"}>{msg}</span>}
      </span>
    );
  }
  if (look === "pick") {
    return (
      <button class="pick share-pick" onClick={() => void click()} aria-busy={state === "busy"}>
        <span class="pick-title">{L("Netz teilen", "Share grid")}</span>
        <span class={state === "failed" ? "pick-text danger" : "pick-text"}>{msg !== "" ? msg : L("Bild und Link deines Netzes, z. B. für WhatsApp", "Picture and link of your grid, e.g. for WhatsApp")}</span>
      </button>
    );
  }
  return (
    <div class="share-row">
      <button class="btn big share-btn" onClick={() => void click()} aria-busy={state === "busy"}>
        {L("Netz teilen", "Share grid")}
      </button>
      {msg !== "" && <span class={state === "failed" ? "share-msg danger" : "share-msg"}>{msg}</span>}
    </div>
  );
}

/** Over a shared grid: what it is, and the way out. Not a dialog: the map
 * stays visible and can be zoomed and moved. */
export function SharedBar({ game }: { game: GameApi }) {
  const snap = game.shared;
  if (snap === null || snap === undefined) return null;
  const leave = (play: boolean): void => {
    // The code leaves the address bar: a reload then starts the game normally.
    if (typeof history !== "undefined") history.replaceState(null, "", location.pathname + location.search);
    game.leaveShared?.(play);
  };
  return (
    <div class="shared-bar" role="region" aria-label={L("Geteiltes Netz", "Shared grid")}>
      <div class="shared-text">
        <b>{L("Geteiltes Netz", "Shared grid")}</b>
        <span>{captionLine(snap.c, snap.r)}</span>
        <small>{L("Nur zum Anschauen: dein eigener Spielstand bleibt, wie er ist.", "Just for looking: your own game stays as it is.")}</small>
      </div>
      <div class="shared-buttons">
        <button class="btn big" onClick={() => leave(true)}>
          {L("Selbst spielen", "Play it yourself")}
        </button>
        <button class="btn" onClick={() => leave(false)}>
          {L("Zum Startbildschirm", "To the start screen")}
        </button>
      </div>
    </div>
  );
}
