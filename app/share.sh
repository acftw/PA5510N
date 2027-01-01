#!/bin/zsh
# Makes a copy of Auto DJ to give to someone: one app with its code and Node inside, and none of your songs, library or notes.
# usage: app/share.sh <output folder>
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"; out="${1:?where to?}"; app="$out/Auto DJ.app"; tmp="$(mktemp -d)"; res="$app/Contents/Resources"
[ -e "$app" ] && { echo "$app is already there"; exit 1; }
mkdir -p "$app/Contents/MacOS" "$res/app/stems"
for a in arm64 x86_64; do nice swiftc -O -target $a-apple-macos12.0 -o "$tmp/$a" "$here/app/main.swift"; done
lipo -create -output "$app/Contents/MacOS/Auto DJ" "$tmp/arm64" "$tmp/x86_64"
cp "/Applications/Auto DJ.app/Contents/Resources/icon.icns" "$res/"; cp "$(command -v node)" "$res/node"; chmod 755 "$res/node"
cd "$here"; cp index.html style.css package.json serve.mjs "$res/app/"; cp -R src "$res/app/src"; cp stems/server.mjs stems/worker.py "$res/app/stems/"
sed -i '' "s|Run stems/setup.sh once, then restart Auto DJ.|Choose Set Up Vocal Splitting in the Auto DJ menu at the top of the screen.|" "$res/app/src/main.js"
cat > "$res/app/stems/setup.sh" <<'S'
#!/bin/sh
# Downloads Demucs, Whisper and their models into this folder, for splitting songs and reading their words.
set -e
cd "$(dirname "$0")"
rm -f .ready; PATH="$PWD/tools:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v uv >/dev/null; then curl -LsSf https://astral.sh/uv/install.sh -o uv-install.sh; UV_UNMANAGED_INSTALL="$PWD/tools" sh uv-install.sh; fi
[ -x env/bin/python ] || uv venv env --python 3.12
uv pip install --python env/bin/python demucs==4.1.0 mlx-whisper==0.4.3 numpy
export HF_HOME="$PWD/model"
env/bin/python -c "from demucs.pretrained import get_model; get_model('htdemucs')"
env/bin/python -c "from huggingface_hub import snapshot_download; snapshot_download('mlx-community/whisper-large-v3-turbo-q4')"
touch .ready
S
find "$res/app" -name .DS_Store -delete
sed -e '/AutoDJFolder/d' "$here/app/build.sh" | sed -n '/^<?xml/,/^<\/dict><\/plist>/p' | sed "s|<string>local.autodj</string>|<string>local.autodj.shared</string>|; s|^</dict></plist>|<key>AutoDJPort</key><string>4466</string><key>AutoDJBuild</key><string>$(date +%Y%m%d%H%M%S)</string>\n</dict></plist>|" > "$app/Contents/Info.plist"
sed -i '' "s|Your songs are in this folder.|To play music you keep here.|" "$app/Contents/Info.plist"
plutil -lint "$app/Contents/Info.plist"; codesign --force -s - "$app"; codesign --verify --strict "$app"; echo "Built $app"
