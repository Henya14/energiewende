#!/usr/bin/env bash
# Veröffentlicht den Web-Build des aktuellen HEAD auf GitHub Pages (Branch gh-pages).
#
# Ablauf: saubere Kopie von HEAD (git worktree, detached) -> Godot-Import -> Web-Export
# -> neuer Commit auf gh-pages, der nur den Build enthält -> Push.
# Uncommittete Änderungen im Arbeitsverzeichnis werden NICHT veröffentlicht,
# und das Arbeitsverzeichnis selbst wird nicht angefasst (kein Branch-Wechsel).
#
# Aufruf:  tools/publish_web.sh
# Optional: GODOT=/pfad/zu/godot  REMOTE=origin  DRY_RUN=1 (nur bauen, nicht pushen)
set -euo pipefail

GODOT="${GODOT:-godot}"
REMOTE="${REMOTE:-origin}"
PAGES_BRANCH="gh-pages"

if ! command -v "$GODOT" >/dev/null 2>&1; then
	echo "Fehler: Godot nicht gefunden ($GODOT). Mit GODOT=/pfad/zu/godot setzen." >&2
	exit 1
fi

REPO_ROOT="$(git rev-parse --show-toplevel)"
GIT_COMMON_DIR="$(git -C "$REPO_ROOT" rev-parse --path-format=absolute --git-common-dir)"
REV="$(git -C "$REPO_ROOT" rev-parse --verify HEAD)"
SHORT="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"

if [ -n "$(git -C "$REPO_ROOT" status --porcelain --untracked-files=no)" ]; then
	echo "Hinweis: uncommittete Änderungen werden nicht veröffentlicht, nur HEAD $SHORT."
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ew-publish.XXXXXX")"
SRC="$WORK/src"
OUT="$WORK/out"
cleanup() {
	git -C "$REPO_ROOT" worktree remove --force "$SRC" >/dev/null 2>&1 || true
	git -C "$REPO_ROOT" worktree prune >/dev/null 2>&1 || true
	rm -rf "$WORK"
}
trap cleanup EXIT

# 1. Saubere Kopie von HEAD
git -C "$REPO_ROOT" worktree add --detach "$SRC" "$REV" >/dev/null

# 2. Import (Schriften usw.) und Web-Export.
#    Die Spieldateien tragen den Commit im Namen (ew-<commit>.pck usw.):
#    GitHub Pages lässt Browser Dateien 10 Minuten zwischenspeichern, und mit
#    festen Namen lud ein Browser nach einem Update die neue Seite mit der alten
#    index.pck (Probespiel: der Trassen-Fix war online, aber nicht zu sehen).
#    index.html ist eine Kopie der exportierten Seite und zeigt auf genau diese Namen.
NAME="ew-$SHORT"
"$GODOT" --headless --path "$SRC" --import
mkdir -p "$OUT"
"$GODOT" --headless --path "$SRC" --export-release "Web" "$OUT/$NAME.html"

# Godot meldet nicht jeden Exportfehler über den Exit-Code: Dateien selbst prüfen.
missing=""
for f in "$NAME.html" "$NAME.js" "$NAME.wasm" "$NAME.pck"; do
	if [ ! -s "$OUT/$f" ]; then
		missing="$missing $f"
	fi
done
if [ -n "$missing" ]; then
	echo "Fehler: Export unvollständig, es fehlt:$missing" >&2
	exit 1
fi
if ! grep -q "\"executable\":\"$NAME\"" "$OUT/$NAME.html"; then
	echo "Fehler: $NAME.html zeigt nicht auf $NAME.* (Godot-Format geändert?)" >&2
	exit 1
fi
mv "$OUT/$NAME.html" "$OUT/index.html"
touch "$OUT/.nojekyll"

# 2b. Die Neufassung (web/, TypeScript) unter /neu/ daneben, bis sie die
#     Godot-Fassung ersetzt. Die Pakete kommen aus dem eigenen web/node_modules
#     (kein Download beim Veröffentlichen); fehlen sie: vorher `npm ci` in web/.
#     Vite hängt einen Inhalts-Hash an jede Datei, darum gilt dasselbe wie oben:
#     eine alte /neu/index.html findet höchstens 10 Minuten lang alte Dateien.
if [ ! -d "$REPO_ROOT/web/node_modules" ]; then
	echo "Fehler: web/node_modules fehlt. Einmal 'npm ci' in web/ ausführen." >&2
	exit 1
fi
ln -s "$REPO_ROOT/web/node_modules" "$SRC/web/node_modules"
(cd "$SRC/web" && npx vite build --logLevel warn --outDir "$OUT/neu" --emptyOutDir)
if [ ! -s "$OUT/neu/index.html" ]; then
	echo "Fehler: Neufassung nicht gebaut (neu/index.html fehlt)." >&2
	exit 1
fi

# 3. Aktuellen Stand von gh-pages holen (falls es den Branch schon gibt)
parent="$(git -C "$REPO_ROOT" ls-remote "$REMOTE" "refs/heads/$PAGES_BRANCH" | cut -f1)"
if [ -n "$parent" ]; then
	git -C "$REPO_ROOT" fetch --no-tags --quiet "$REMOTE" \
		"+refs/heads/$PAGES_BRANCH:refs/remotes/$REMOTE/$PAGES_BRANCH"
fi

# 3b. Die Dateien der Vorversion bleiben eine Version lang liegen: Ein Browser
#     mit der bis zu 10 Minuten alten index.html findet so noch seine Dateien.
#     Ältere Stände fallen weg, damit gh-pages nicht mit jeder Version wächst.
if [ -n "$parent" ]; then
	# Auch der alte feste Name "index" (vor dieser Umstellung) zählt als Vorversion.
	prev="$(git -C "$REPO_ROOT" show "$parent:index.html" 2>/dev/null | grep -o '"executable":"[A-Za-z0-9_-]*"' | head -1 | sed 's/.*:"\(.*\)"/\1/' || true)"
	if [ -n "$prev" ] && [ "$prev" != "$NAME" ]; then
		git -C "$REPO_ROOT" ls-tree --name-only "$parent" | grep "^$prev\." | grep -v -e "^index\.html\$" -e "^$prev\.html\$" | while read -r f; do
			git -C "$REPO_ROOT" show "$parent:$f" > "$OUT/$f"
		done || true # no files of the previous version: nothing to keep
	fi
	# Dasselbe für die Neufassung: die Dateien der Vorversion in neu/assets
	# bleiben liegen (Vite-Namen enthalten einen Hash, es gibt keine Konflikte).
	git -C "$REPO_ROOT" ls-tree -r --name-only "$parent" -- neu/assets 2>/dev/null | while read -r f; do
		if [ ! -e "$OUT/$f" ]; then
			git -C "$REPO_ROOT" show "$parent:$f" > "$OUT/$f"
		fi
	done || true
fi

# 4. Commit nur aus dem Build bauen: eigener Index, Build-Ordner als Work-Tree.
#    Lokale Branches und das Arbeitsverzeichnis bleiben unberührt.
export GIT_DIR="$GIT_COMMON_DIR"
export GIT_WORK_TREE="$OUT"
export GIT_INDEX_FILE="$WORK/pages.index"
cd "$OUT"
git add --all --force -- .
tree="$(git write-tree)"
unset GIT_WORK_TREE GIT_INDEX_FILE

if [ -n "$parent" ] && [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then
	echo "gh-pages ist schon auf diesem Stand, nichts zu tun."
	exit 0
fi

msg="Web-Build von $SHORT ($REV)"
if [ -n "$parent" ]; then
	commit="$(git commit-tree "$tree" -p "$parent" -m "$msg")"
else
	commit="$(git commit-tree "$tree" -m "$msg")"
fi

# Probelauf: Build nach build/publish-preview kopieren statt pushen.
if [ -n "${DRY_RUN:-}" ]; then
	rm -rf "$REPO_ROOT/build/publish-preview"
	cp -R "$OUT" "$REPO_ROOT/build/publish-preview"
	echo "Probelauf: nichts gepusht. Build liegt in build/publish-preview ($msg)."
	exit 0
fi

# 5. Push ohne --force: Hat jemand gh-pages inzwischen verändert, lehnt GitHub
#    den Push ab (kein Fast-Forward), statt fremde Stände zu überschreiben.
git push "$REMOTE" "$commit:refs/heads/$PAGES_BRANCH"
unset GIT_DIR

echo "Veröffentlicht: $msg"
echo "GitHub Pages baut jetzt neu (dauert meist 1-2 Minuten)."
