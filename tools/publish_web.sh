#!/usr/bin/env bash
# Veröffentlicht den Web-Build des aktuellen HEAD auf GitHub Pages (Branch gh-pages).
#
# Ablauf: saubere Kopie von HEAD (git worktree, detached) -> Godot-Import -> Web-Export
# -> neuer Commit auf gh-pages, der nur den Build enthält -> Push.
# Uncommittete Änderungen im Arbeitsverzeichnis werden NICHT veröffentlicht,
# und das Arbeitsverzeichnis selbst wird nicht angefasst (kein Branch-Wechsel).
#
# Aufruf:  tools/publish_web.sh
# Optional: GODOT=/pfad/zu/godot  REMOTE=origin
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

# 2. Import (Schriften usw.) und Web-Export
"$GODOT" --headless --path "$SRC" --import
mkdir -p "$OUT"
"$GODOT" --headless --path "$SRC" --export-release "Web" "$OUT/index.html"

# Godot meldet nicht jeden Exportfehler über den Exit-Code: Dateien selbst prüfen.
missing=""
for f in index.html index.js index.wasm index.pck; do
	if [ ! -s "$OUT/$f" ]; then
		missing="$missing $f"
	fi
done
if [ -n "$missing" ]; then
	echo "Fehler: Export unvollständig, es fehlt:$missing" >&2
	exit 1
fi
touch "$OUT/.nojekyll"

# 3. Aktuellen Stand von gh-pages holen (falls es den Branch schon gibt)
parent="$(git -C "$REPO_ROOT" ls-remote "$REMOTE" "refs/heads/$PAGES_BRANCH" | cut -f1)"
if [ -n "$parent" ]; then
	git -C "$REPO_ROOT" fetch --no-tags --quiet "$REMOTE" \
		"+refs/heads/$PAGES_BRANCH:refs/remotes/$REMOTE/$PAGES_BRANCH"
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

# 5. Push ohne --force: Hat jemand gh-pages inzwischen verändert, lehnt GitHub
#    den Push ab (kein Fast-Forward), statt fremde Stände zu überschreiben.
git push "$REMOTE" "$commit:refs/heads/$PAGES_BRANCH"
unset GIT_DIR

echo "Veröffentlicht: $msg"
echo "GitHub Pages baut jetzt neu (dauert meist 1-2 Minuten)."
