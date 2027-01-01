#!/bin/zsh
# Makes "Auto DJ.app" from this folder. Only needed after changing app/main.swift: everything in src/ is loaded live.
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"; app="${1:-$here/app/Auto DJ.app}"; tmp="$(mktemp -d)"; mkdir -p "$tmp/i.iconset" "$app/Contents/MacOS" "$app/Contents/Resources"
swiftc -O -o "$app/Contents/MacOS/Auto DJ" "$here/app/main.swift" &
swiftc -o "$tmp/icon" "$here/app/icon.swift"; "$tmp/icon" "$tmp/i.iconset"; iconutil -c icns -o "$app/Contents/Resources/icon.icns" "$tmp/i.iconset"; wait $!
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Auto DJ</string><key>CFBundleDisplayName</key><string>Auto DJ</string><key>CFBundleIdentifier</key><string>local.autodj</string>
<key>CFBundleExecutable</key><string>Auto DJ</string><key>CFBundleIconFile</key><string>icon</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>CFBundleVersion</key><string>1</string><key>LSMinimumSystemVersion</key><string>12.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.music</string><key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSDownloadsFolderUsageDescription</key><string>Your songs are in this folder.</string><key>NSDocumentsFolderUsageDescription</key><string>To play music you keep here.</string><key>NSDesktopFolderUsageDescription</key><string>To play music you keep here.</string><key>NSRemovableVolumesUsageDescription</key><string>To play music you keep here.</string>
<key>NSAppleEventsUsageDescription</key><string>To show the window where you choose music.</string>
<key>AutoDJFolder</key><string>$here</string><key>AutoDJNode</key><string>$(command -v node)</string>
</dict></plist>
P
codesign --force -s - "$app"; echo "Built $app"
