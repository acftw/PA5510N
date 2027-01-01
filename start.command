#!/bin/zsh
# Double-click to start PA5510N. Same as opening the PA5510N app.
cd "$(dirname "$0")"
[ -d "/Applications/PA5510N.app" ] || ./app/build.sh "/Applications/PA5510N.app"
open "/Applications/PA5510N.app"
