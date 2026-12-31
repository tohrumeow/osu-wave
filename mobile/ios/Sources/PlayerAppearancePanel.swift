import SwiftUI
import WebKit

struct PlayerAppearancePanel: View {
    @State private var community = false
    @AppStorage("waveOrigin") private var origin = 0
    @AppStorage("liveContour") private var wave = false
    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Button(L("Сообщество", "Community")) { community = true }
                Spacer()
                MarkerButton()
            }
            WinterControls()
            Picker(L("Визуализатор","Visualizer"),selection:$wave) {
                Text("Bars").tag(false)
                Text("Wave").tag(true)
            }.pickerStyle(.segmented)
            Picker(L("Направление","Direction"),selection:$origin) {
                Text(L("Слева","Left")).tag(0)
                Text(L("Центр","Center")).tag(1)
                Text(L("Справа","Right")).tag(2)
            }.pickerStyle(.segmented)
        }.sheet(isPresented:$community) {
            NavigationStack {
                CommunityPage()
                    .navigationTitle(L("Сообщество","Community"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button("OK") { community = false } }
            }.preferredColorScheme(.dark)
        }
    }
}

private struct CommunityPage: UIViewRepresentable {
    final class Coordinator: NSObject, WKNavigationDelegate {
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if action.navigationType == .linkActivated, let url = action.request.url,
               url.absoluteString.range(of: #"^https://github\.com/[A-Za-z0-9-]+/[A-Za-z0-9._-]+/releases/tag/[A-Za-z0-9._%+-]+$"#,options:.regularExpression) != nil {
                UIApplication.shared.open(url)
            }
            let initial = action.navigationType == .other && (action.request.url?.absoluteString == "https://tohrumeow.github.io/osu-wave/site/" || action.request.url?.absoluteString == "about:blank")
            decisionHandler(initial ? .allow : .cancel)
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate = context.coordinator
        web.isOpaque = false
        if let page = Bundle.main.url(forResource:"Community",withExtension:"html"),
           let validator = Bundle.main.url(forResource:"manifest",withExtension:"js"),
           let html = try? String(contentsOf:page,encoding:.utf8),
           let script = try? String(contentsOf:validator,encoding:.utf8) {
            let code = html.replacingOccurrences(of:"/*MANIFEST*/",with:script)
                           .replacingOccurrences(of:"__SYSTEM__",with:"iOS")
                           .replacingOccurrences(of:"__LANG__",with:L("ru","en"))
            web.loadHTMLString(code,baseURL:URL(string:"https://tohrumeow.github.io/osu-wave/site/"))
        }
        return web
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.navigationDelegate = nil
        web.stopLoading()
    }
}
