#!/usr/bin/env bash
# Build the uploadable bundle for extensions.gnome.org.
# Produces voice-hold@griffit.gmail.com.shell-extension.zip in the repo root.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$REPO/extension"
SCHEMA="schemas/org.gnome.shell.extensions.voice-hold.gschema.xml"
DOMAIN="voice-hold"
ZIP="$REPO/voice-hold@griffit.gmail.com.shell-extension.zip"

# The .po files are compiled by `gnome-extensions pack` itself (--podir).
# For an in-place install (a symlink to extension/), compile them by hand:
#   msgfmt extension/po/fr.po -o extension/locale/fr/LC_MESSAGES/voice-hold.mo
PODIR=()
[ -d "$SRC/po" ] && PODIR=(--podir=po --gettext-domain="$DOMAIN")

gnome-extensions pack "$SRC" \
  --extra-source=accelLabel.js \
  --extra-source=accentColor.js \
  --extra-source=apiKeys.js \
  --extra-source=cloudPage.js \
  --extra-source=dictation.js \
  --extra-source=engine.js \
  --extra-source=holdMachine.js \
  --extra-source=hud.js \
  --extra-source=hudEffects.js \
  --extra-source=hudGeometry.js \
  --extra-source=hudPlacement.js \
  --extra-source=history.js \
  --extra-source=media.js \
  --extra-source=modes.js \
  --extra-source=modesPage.js \
  --extra-source=paste.js \
  --extra-source=pasteKeys.js \
  --extra-source=sounds.js \
  --extra-source=systemFont.js \
  --extra-source=keyHook.js \
  --extra-source=memoryText.js \
  --extra-source=modelState.js \
  --extra-source=panelIndicator.js \
  --extra-source=setup.js \
  --extra-source=speechModels.js \
  --extra-source=setupPage.js \
  --extra-source=textSink.js \
  --extra-source=usage.js \
  --extra-source=usagePage.js \
  --extra-source=vocabLearn.js \
  --extra-source=vocabPage.js \
  --extra-source=wakeControl.js \
  --extra-source=wakeRules.js \
  --extra-source=welcome.js \
  --extra-source=LICENSE \
  "${PODIR[@]}" \
  --schema="$SCHEMA" \
  --out-dir="$REPO" \
  --force

# `gnome-extensions pack` flattens --extra-source files, so the icons/
# and sounds/ directories and commands/ (the optional voice commands, imported as
# ./commands/*.js) are added afterwards with their paths preserved.
( cd "$SRC" && zip -r -q "$ZIP" icons sounds commands )

echo "Built: $ZIP"
