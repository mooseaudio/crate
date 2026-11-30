#!/bin/zsh
# Removes the Crate photo watcher. Your iCloud Drive/Crate folder is left alone.
LABEL="com.mooseaudio.crate.watch"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/Library/Application Support/Crate"
print "Crate watcher removed. iCloud Drive/Crate was not touched."
