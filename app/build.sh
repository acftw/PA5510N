#!/bin/zsh
# Makes "PA5510N.app" from this folder. Only needed after changing app/main.swift: everything in src/ is loaded live.
# The bundle id stays local.autodj: the library belongs to it.
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"; app="${1:-$here/app/PA5510N.app}"; tmp="$(mktemp -d)"; mkdir -p "$tmp/i.iconset" "$app/Contents/MacOS" "$app/Contents/Resources"
swiftc -O -o "$app/Contents/MacOS/PA5510N" "$here/app/main.swift" &
draw() { local from=icon; [ $1 -le 64 ] && from=icon-small; sips -z $1 $1 "$here/logo/$from.png" --out "$tmp/i.iconset/$2.png" >/dev/null; } # too small for the grooves: plain shapes
for s in 16 32 128 256 512; do draw $s icon_${s}x$s; draw $((s*2)) icon_${s}x$s@2x; done
iconutil -c icns -o "$app/Contents/Resources/icon.icns" "$tmp/i.iconset"; wait $!
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>PA5510N</string><key>CFBundleDisplayName</key><string>PA5510N</string><key>CFBundleIdentifier</key><string>local.autodj</string>
<key>CFBundleExecutable</key><string>PA5510N</string><key>CFBundleIconFile</key><string>icon</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>CFBundleVersion</key><string>1</string><key>LSMinimumSystemVersion</key><string>12.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.music</string><key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSDownloadsFolderUsageDescription</key><string>Your songs are in this folder.</string><key>NSDocumentsFolderUsageDescription</key><string>To play music you keep here.</string><key>NSDesktopFolderUsageDescription</key><string>To play music you keep here.</string><key>NSRemovableVolumesUsageDescription</key><string>To play music you keep here.</string>
<key>NSAppleEventsUsageDescription</key><string>To show the window where you choose music.</string>
<key>AutoDJFolder</key><string>$here</string><key>AutoDJNode</key><string>$(command -v node)</string>
</dict></plist>
P
codesign --force -s - "$app"; echo "Built $app"
