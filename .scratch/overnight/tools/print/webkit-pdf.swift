// Print a page the way Safari's engine would, to a PDF.
//   swiftc -O webkit-pdf.swift -o /tmp/webkit-pdf
//   /tmp/webkit-pdf <url> <out.pdf> <a4|letter> <margin in mm>
import AppKit
import WebKit

let args = CommandLine.arguments
let mm = 72.0 / 25.4
let size = args[3] == "letter" ? NSSize(width: 612, height: 792)
  : NSSize(width: 210 * mm, height: 297 * mm)
let margin = (Double(args[4]) ?? 0) * mm

final class Printer: NSObject, WKNavigationDelegate {
  let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1100, height: 800))
  let window = NSWindow(
    contentRect: NSRect(x: -4000, y: 0, width: 1100, height: 800),
    styleMask: [.borderless], backing: .buffered, defer: false)
  func start() {
    window.contentView = view
    view.navigationDelegate = self
    view.load(URLRequest(url: URL(string: args[1])!))
  }
  func webView(_ v: WKWebView, didFinish _: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + (args.count > 5 ? Double(args[5])! : 1.2)) { self.go() }
  }
  func go() {
    let info = NSPrintInfo()
    info.paperSize = size
    info.topMargin = margin
    info.bottomMargin = margin
    info.leftMargin = margin
    info.rightMargin = margin
    info.horizontalPagination = .automatic
    info.verticalPagination = .automatic
    info.isHorizontallyCentered = false
    info.isVerticallyCentered = false
    info.jobDisposition = .save
    info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] =
      URL(fileURLWithPath: args[2])
    let op = view.printOperation(with: info)
    op.showsPrintPanel = false
    op.showsProgressPanel = false
    op.view?.frame = NSRect(origin: .zero, size: size)
    op.runModal(
      for: window, delegate: self,
      didRun: #selector(done(_:success:info:)), contextInfo: nil)
  }
  @objc func done(_: NSPrintOperation, success: Bool, info: UnsafeMutableRawPointer?) {
    print(success ? args[2] : "failed")
    exit(success ? 0 : 1)
  }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let p = Printer()
p.start()
DispatchQueue.main.asyncAfter(deadline: .now() + 25) { print("timeout"); exit(2) }
app.run()
