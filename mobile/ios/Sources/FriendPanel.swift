import SwiftUI
import WebKit

// The panel is local and disposable. Only the system session opens osu!.
struct FriendPanel: UIViewRepresentable {
    let owner: Int
    let code: String
    let join: (String) -> Void
    static let origin = "https://rooms.osuwave.app"

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.isOpaque = false
        if let file = Bundle.main.url(forResource: "RoomFriends", withExtension: "html"),
           let html = try? String(contentsOf: file, encoding: .utf8) {
            view.loadHTMLString(html, baseURL: URL(string: Self.origin + "/"))
        }
        return view
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        coordinator.active = false
        view.navigationDelegate = nil
        view.stopLoading()
        view.loadHTMLString("", baseURL: nil)
    }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate {
        let panel: FriendPanel
        var active = true
        private var started = false
        init(_ value: FriendPanel) { panel = value; super.init() }
        func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
            guard !started else { return }
            started = true
            let args: [String: Any] = ["ownerID": panel.owner, "roomCode": panel.code,
                                       "service": FriendPanel.origin, "russian": L("да", "no") == "да"]
            view.callAsyncJavaScript("init(ownerID,roomCode,service,russian)", arguments: args, in: nil, in: .page, completionHandler: nil)
        }
        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, active else { decisionHandler(.cancel); return }
            if !started && (url.absoluteString == FriendPanel.origin + "/" || url.absoluteString == "about:blank") {
                decisionHandler(.allow)
                return
            }
            decisionHandler(.cancel)
            guard action.targetFrame?.isMainFrame == true else { return }
            if panel.code.isEmpty, url.scheme == "wavejoin", url.host == "room",
               let code = RoomCode.parse(url.lastPathComponent), code == url.lastPathComponent {
                active = false
                panel.join(code)
            } else if url.absoluteString.hasPrefix("https://osu.ppy.sh/oauth/authorize?"),
                      URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "redirect_uri" })?.value == FriendPanel.origin + "/api/friends/callback",
                      let window = view.window {
                Task { [weak self, weak view] in
                    let result = try? await RoomWebLogin(window: window).authenticate(url)
                    guard self?.active == true else { return }
                    view?.callAsyncJavaScript("callback(resultURL)", arguments: ["resultURL": result?.absoluteString ?? ""], in: nil, in: .page, completionHandler: nil)
                }
            }
        }
    }
}
