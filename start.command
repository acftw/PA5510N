#!/bin/zsh
# Double-click to start Auto DJ. Same as opening the Auto DJ app.
cd "$(dirname "$0")"
[ -d "/Applications/Auto DJ.app" ] || ./app/build.sh "/Applications/Auto DJ.app"
open "/Applications/Auto DJ.app"
