#!/usr/bin/env bash
# Refresh data/game-data.js from the public community datasets (needs git and python3).
#   tools/update-data.sh                 # fetch/refresh sources into .sources/ and rebuild
#   ZZZ_SOURCES=/some/dir tools/update-data.sh --today 2027-01-15
# Extra arguments are passed to tools/build_game_data.py.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${ZZZ_SOURCES:-.sources}"
mkdir -p "$SRC"

# fetch <url> <dir> [sparse paths...]: shallow, blob-less clone (or fast-forward if present)
fetch() {
  local url="$1" name="$2" dir="$SRC/$2"; shift 2
  if [ -d "$dir/.git" ]; then
    git -C "$dir" pull --ff-only --quiet
  elif [ "$#" -gt 0 ]; then
    git clone --depth 1 --filter=blob:none --sparse --quiet "$url" "$dir"
    git -C "$dir" sparse-checkout set "$@"
  else
    git clone --depth 1 --filter=blob:none --quiet "$url" "$dir"
  fi
  echo "  $name: $(git -C "$dir" log -1 --format='%h %cs')"
}

echo "Fetching sources into $SRC"
fetch https://github.com/EnkaNetwork/API-docs api-docs store/zzz tooltip-data/zzz/EN
fetch https://github.com/Genshin-Optimizer/zzz-hakushin-data zzz-hakushin-data
fetch https://github.com/GachaPoint/GachaPoint-Data gachapoint-data
fetch https://github.com/natanarcosta/zzz-calc zzz-calc src/data

python3 tools/build_game_data.py --enka "$SRC/api-docs" --hakushin "$SRC/zzz-hakushin-data" \
  --gacha "$SRC/gachapoint-data" --calc "$SRC/zzz-calc" "$@"
echo "Done. Next: review data/meta.js for new agents, teams and challenge info (see README)."
