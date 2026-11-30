#!/bin/zsh
# Crate photo watcher. Runs every 30 seconds from launchd (through the small
# "Crate Watcher" app so macOS can grant it iCloud Drive access).
# Reads iCloud Drive/Crate/inbox/<recordId>_<n>.jpg, asks Claude (Sonnet) what
# the record is, and writes iCloud Drive/Crate/results/<recordId>.json.
# Only ever touches the Crate folder in iCloud Drive.

set -u
setopt null_glob

APPDIR="${CRATE_APPDIR:-$HOME/Library/Application Support/Crate}"
source "$APPDIR/config.sh"            # sets CLAUDE (path to claude) and MODEL
BASE="${CRATE_BASE:-$HOME/Library/Mobile Documents/com~apple~CloudDocs/Crate}"
LOG="${CRATE_LOG:-$HOME/Library/Logs/Crate/watch.log}"
SETTLE=${CRATE_SETTLE:-30}                            # seconds with no new photo before reading a record
MAX_TRIES=2

mkdir -p "${LOG:h}" "$APPDIR/work" "$APPDIR/tries"
log() { print -r -- "$(date '+%Y/%m/%d %H:%M:%S') $*" >> "$LOG" }

if ! mkdir -p "$BASE/inbox" "$BASE/results" "$BASE/done" "$BASE/failed" 2>>"$LOG"; then
  log "cannot reach iCloud Drive/Crate (permission?)"
  exit 0
fi

# One run at a time. A lock older than 15 minutes is stale.
LOCK="$APPDIR/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  [[ -n $(find "$LOCK" -maxdepth 0 -mmin +15 2>/dev/null) ]] || exit 0
  rm -rf "$LOCK"; mkdir "$LOCK" || exit 0
fi
trap 'rm -rf "$LOCK"' EXIT

# Ask iCloud to download any photos that are still only in the cloud.
for f in "$BASE"/inbox/.*.icloud; do brctl download "$f" >/dev/null 2>&1; done

# Newest change time per record id.
typeset -A newest
for f in "$BASE"/inbox/*_*(.); do
  name=${f:t:r}; id=${name%_*}
  [[ $id =~ '^[A-Za-z0-9]+$' ]] || continue
  t=$(stat -f %c "$f")
  (( t > ${newest[$id]:-0} )) && newest[$id]=$t
done

read -r -d '' PROMPT <<'P'
The image files photo_1.jpg, photo_2.jpg and so on in the current folder are photos of ONE vinyl record: usually the back cover, a center label, and the runout (dead wax) area near the label. Open every one of them with the Read tool and read them carefully.

Then reply with ONLY a JSON object, no other text, no code fence, with exactly these keys:
  "artist": main artist as printed
  "title": album or single title
  "label": record label name
  "catno": catalog number exactly as printed on the label or spine
  "country": country of manufacture if printed (for example "Made in USA" gives "US"), else ""
  "year": year if printed, else ""
  "barcode": barcode digits only, else ""
  "runout": array of strings, the matrix or runout text etched or stamped in the dead wax, one string per side you can see, copied character for character as best you can
  "notes": a short note with anything else that helps identify the exact pressing (club edition, promo stamp, hype sticker, side letters), else ""
Use "" (or [] for runout) for anything you cannot read. Do not guess.
P

now=$(date +%s)
for id t in ${(kv)newest}; do
  (( now - t >= SETTLE )) || continue
  pending=("$BASE"/inbox/.${id}_*.icloud)
  (( ${#pending} )) && continue                                  # still downloading

  work="$APPDIR/work/$id"
  rm -rf "$work"; mkdir -p "$work"
  photos=("$BASE"/inbox/${id}_*(.on))
  i=0
  for f in $photos; do
    (( i++ ))
    sips -s format jpeg -s formatOptions 85 -Z 2000 "$f" --out "$work/photo_$i.jpg" >/dev/null 2>>"$LOG" || log "$id: could not convert ${f:t}"
  done
  log "$id: reading $i photo(s)"

  thumb=""
  if sips -s format jpeg -s formatOptions 60 -Z 360 "$work/photo_1.jpg" --out "$work/thumb.jpg" >/dev/null 2>&1; then
    thumb="data:image/jpeg;base64,$(base64 -i "$work/thumb.jpg" | tr -d '\n')"
  fi
  print -rn -- "$thumb" > "$work/thumb.txt"

  # Claude gets 5 minutes, then gives up.
  ( cd "$work" && perl -e 'alarm shift; exec @ARGV' 300 \
      "$CLAUDE" -p --model "$MODEL" --allowedTools Read --output-format text "$PROMPT" ) \
      > "$work/out.txt" 2> "$work/err.txt" < /dev/null
  rc=$?
  perl -0777 -ne 'print $1 if /(\{.*\})/s' "$work/out.txt" > "$work/read.json"
  at=$(date -u +%Y%m%dT%H%M%SZ)

  if jq -e 'type == "object"' "$work/read.json" >/dev/null 2>&1; then
    jq --arg id "$id" --arg at "$at" --rawfile thumb "$work/thumb.txt" --argjson n $i \
      '. + {id: $id, processedAt: $at, photos: $n, thumb: $thumb}' "$work/read.json" > "$work/result.json" \
      && mv -f "$work/result.json" "$BASE/results/$id.json"
    mkdir -p "$BASE/done/$id" && mv -f $photos "$BASE/done/$id/"
    rm -f "$APPDIR/tries/$id"
    log "$id: done ($(jq -r '[.artist, .title, .catno] | join(" / ")' "$work/read.json"))"
  else
    tries=$(( $(cat "$APPDIR/tries/$id" 2>/dev/null || print 0) + 1 ))
    print $tries > "$APPDIR/tries/$id"
    log "$id: try $tries failed (exit $rc): $(head -c 300 "$work/err.txt" "$work/out.txt" | tr '\n' ' ')"
    if (( tries >= MAX_TRIES )); then
      msg="Claude did not return a result (exit $rc). Check ~/Library/Logs/Crate/watch.log on the Mac."
      jq -n --arg id "$id" --arg at "$at" --arg error "$msg" --rawfile thumb "$work/thumb.txt" \
        '{id: $id, processedAt: $at, error: $error, thumb: $thumb}' > "$work/result.json" \
        && mv -f "$work/result.json" "$BASE/results/$id.json"
      mkdir -p "$BASE/failed/$id" && mv -f $photos "$BASE/failed/$id/"
      rm -f "$APPDIR/tries/$id"
    fi
  fi
  rm -rf "$work"
done

# Tidy up: results and finished photos older than 30 days.
find "$BASE/results" -name '*.json' -mtime +30 -delete 2>/dev/null
find "$BASE/done" "$BASE/failed" -mindepth 1 -maxdepth 1 -mtime +30 -exec rm -rf {} + 2>/dev/null
exit 0
