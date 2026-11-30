# Crate

Batch catalog a vinyl collection into Discogs. Scan barcodes, review pressings, add with grades and folders.

Plain HTML, CSS and JavaScript. No build step. Hosted on GitHub Pages.

Your Discogs token is stored only in the browser on each device (localStorage) and is never part of this repo.

## Label photos (phase 2)

For records without a barcode match:

1. In Review, tap **Label photos**. Crate opens the **Crate Photos** shortcut with the record's id. The shortcut saves `iCloud Drive/Crate/inbox/<id>_<n>.jpg`.
2. On the Mac, a launchd job (`mac/crate-watch.sh`, run every 30s through a small "Crate Watcher" app so macOS can grant iCloud Drive access) waits 30s after the last photo, runs `claude -p --model sonnet` on the photos, and writes `iCloud Drive/Crate/results/<id>.json` with artist, title, label, catno, country, year, barcode, runout and a small thumbnail.
3. In Crate, tap **Import photo results** and select the files in `Crate/results`. Crate searches Discogs with them and checks runouts.

Install on the Mac: `curl -fsSL https://mooseaudio.github.io/crate/mac/install.sh | zsh`. Remove: `.../mac/uninstall.sh`. Log: `~/Library/Logs/Crate/watch.log`.
