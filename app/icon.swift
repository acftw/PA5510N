// Draws the app's picture: a record and a play mark, in the colours of decks A and B.
import Cocoa
let out = CommandLine.arguments[1]
for (n, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
  let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r); let s = CGFloat(px) / 1024
  func rect(_ x: CGFloat, _ y: CGFloat, _ d: CGFloat) -> NSRect { NSRect(x: (x - d / 2) * s, y: (y - d / 2) * s, width: d * s, height: d * s) }
  func fill(_ p: NSBezierPath, _ c: NSColor) { c.setFill(); p.fill() }
  let blue = NSColor(red: 0.345, green: 0.663, blue: 0.816, alpha: 1), red = NSColor(red: 0.941, green: 0.408, blue: 0.427, alpha: 1), dark = NSColor(white: 0.12, alpha: 1)
  fill(NSBezierPath(roundedRect: rect(512, 512, 824), xRadius: 185 * s, yRadius: 185 * s), dark)
  fill(NSBezierPath(ovalIn: rect(512, 512, 640)), NSColor(white: 0.04, alpha: 1))
  for d in [560, 480, 400] as [CGFloat] { let p = NSBezierPath(ovalIn: rect(512, 512, d)); p.lineWidth = 6 * s; NSColor(white: 0.2, alpha: 1).setStroke(); p.stroke() }
  for (c, a) in [(blue, 90), (red, 270)] as [(NSColor, CGFloat)] { let p = NSBezierPath(); p.move(to: NSPoint(x: 512 * s, y: 512 * s)); p.appendArc(withCenter: NSPoint(x: 512 * s, y: 512 * s), radius: 150 * s, startAngle: a, endAngle: a + 180); fill(p, c) }
  let t = NSBezierPath(); t.move(to: NSPoint(x: 472 * s, y: 440 * s)); t.line(to: NSPoint(x: 472 * s, y: 584 * s)); t.line(to: NSPoint(x: 592 * s, y: 512 * s)); t.close(); fill(t, .white)
  try! r.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/icon_\(n).png"))
}
