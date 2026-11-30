#!/bin/zsh
# Installs the Crate photo watcher on this Mac. Run it in Terminal on the Mac
# that should read your label photos (it must stay on and logged in):
#   curl -fsSL https://mooseaudio.github.io/crate/mac/install.sh | zsh
# Safe to run again; it replaces the previous install.

set -e
SITE="https://mooseaudio.github.io/crate/mac"
APPDIR="$HOME/Library/Application Support/Crate"
APP="$APPDIR/Crate Watcher.app"
LABEL="com.mooseaudio.crate.watch"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

say() { print -r -- "==> $*" }
die() { print -r -- "!! $*" >&2; exit 1 }

CLAUDE=$(command -v claude || true)
[[ -z $CLAUDE && -x $HOME/.local/bin/claude ]] && CLAUDE=$HOME/.local/bin/claude
[[ -n $CLAUDE ]] || die "Claude Code is not installed. Install it, run 'claude' once to log in, then run this again."
command -v jq >/dev/null || die "jq is missing (it ships with macOS 15 and later)."
say "Using Claude at $CLAUDE"

say "Checking that Claude is logged in (a one line test)…"
reply=$("$CLAUDE" -p --model sonnet "Reply with just the word ready" < /dev/null 2>&1 || true)
[[ $reply == *ready* ]] || die "Claude did not answer. Run 'claude' in Terminal, log in with your Max account, then run this again. It said: $reply"

mkdir -p "$APPDIR" "$HOME/Library/Logs/Crate" "$HOME/Library/LaunchAgents"
say "Downloading the watcher script"
curl -fsSL "$SITE/crate-watch.sh" -o "$APPDIR/crate-watch.sh"
chmod +x "$APPDIR/crate-watch.sh"
print -r -- "CLAUDE=${(q)CLAUDE}
MODEL=sonnet
export PATH=${(q)CLAUDE:h}:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" > "$APPDIR/config.sh"

say "Building the Crate Watcher helper app"
rm -rf "$APP"
osacompile -o "$APP" -e 'try' \
  -e 'do shell script "/bin/zsh " & quoted form of ((POSIX path of (path to home folder)) & "Library/Application Support/Crate/crate-watch.sh")' \
  -e 'end try'
/usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$APP/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.mooseaudio.crate.watcher" "$APP/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string com.mooseaudio.crate.watcher" "$APP/Contents/Info.plist"
codesign --force --deep --sign - "$APP" 2>/dev/null

say "Scheduling it every 30 seconds"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$APP/Contents/MacOS/applet</string></array>
  <key>StartInterval</key><integer>30</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/Crate/launchd.log</string>
</dict>
</plist>
P
launchctl bootstrap "gui/$(id -u)" "$PLIST"

say "Done. If macOS asks whether Crate Watcher may access iCloud Drive, click Allow."
say "Log: ~/Library/Logs/Crate/watch.log"
say "To remove it later: curl -fsSL $SITE/uninstall.sh | zsh"
