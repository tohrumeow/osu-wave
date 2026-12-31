import SwiftUI
import WebKit

enum OfficialMaps {
    static func allowed(_ url: URL, download: Bool) -> Bool {
        guard url.scheme == "https", let host = url.host?.lowercased(), url.user == nil,
              url.password == nil, url.port == nil || url.port == 443 else { return false }
        if !download { return host == "osu.ppy.sh" }
        guard host.hasSuffix(".ppy.sh"), url.path.range(of: "^/d/[1-9][0-9]{0,9}$", options: .regularExpression) != nil,
              let query = url.query, query.utf8.count < 8192,
              let items = URLComponents(url: url,resolvingAgainstBaseURL: false)?.queryItems else { return false }
        return ["cs","fs"].allSatisfy { key in items.contains { $0.name == key && $0.value?.isEmpty == false } }
            && items.contains { $0.value?.lowercased().contains(".osz") == true }
    }
    static func fetch(_ url: URL) async throws -> URL {
        guard allowed(url,download: true) else { throw Catalog.Problem.invalid }
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        let client = URLSession(configuration: config)
        defer { client.finishTasksAndInvalidate() }
        let (temp,response) = try await client.download(for: URLRequest(url: url,timeoutInterval: 30),delegate: MirrorLimits())
        defer { try? FileManager.default.removeItem(at: temp) }
        guard response.url == url, (response as? HTTPURLResponse)?.statusCode == 200,
              let size = try temp.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 256 << 20 else { throw Catalog.Problem.invalid }
        let handle = try FileHandle(forReadingFrom: temp)
        defer { try? handle.close() }
        guard try handle.read(upToCount: 4) == Data([80,75,3,4]) else { throw Catalog.Problem.invalid }
        try Task.checkCancellation()
        try FileManager.default.createDirectory(at: PCTransport.staging,withIntermediateDirectories: true)
        let result = PCTransport.staging.appendingPathComponent(UUID().uuidString + ".osz")
        try FileManager.default.moveItem(at: temp,to: result)
        return result
    }
}

private struct MapSite: UIViewRepresentable {
    let site: WKWebView
    let start: URL
    let offer: (URL) -> Void
    let failure: () -> Void
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        site.navigationDelegate = context.coordinator
        site.allowsBackForwardNavigationGestures = true
        site.load(URLRequest(url: start))
        return site
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    final class Coordinator: NSObject, WKNavigationDelegate {
        let parent: MapSite
        init(_ parent: MapSite) { self.parent = parent }
        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if action.targetFrame?.isMainFrame == false { decisionHandler(.allow); return }
            if OfficialMaps.allowed(url,download: true) { decisionHandler(.cancel); parent.offer(url); return }
            guard OfficialMaps.allowed(url,download: false) else { decisionHandler(.cancel); return }
            if action.targetFrame == nil { decisionHandler(.cancel); view.load(action.request); return }
            decisionHandler(.allow)
        }
        func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if response.isForMainFrame, let url = response.response.url {
                if OfficialMaps.allowed(url,download: true) { decisionHandler(.cancel); parent.offer(url); return }
                if !OfficialMaps.allowed(url,download: false) || !response.canShowMIMEType {
                    decisionHandler(.cancel); parent.failure(); return
                }
            }
            decisionHandler(.allow)
        }
        func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            if (error as NSError).code != NSURLErrorCancelled { parent.failure() }
        }
    }
}

struct PhoneMaps: View {
    let start: URL
    let receive: ([URL]) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var site = WKWebView()
    @State private var offer: URL?
    @State private var downloading: URL?
    @State private var failed = false
    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button { site.goBack() } label: { Image(systemName: "chevron.left").frame(width: 44,height: 44) }
                Text("osu.ppy.sh").bold()
                Spacer()
                if downloading != nil { ProgressView() }
                Link(destination: site.url.flatMap { OfficialMaps.allowed($0,download: false) ? $0 : nil } ?? start) {
                    Image(systemName: "safari").frame(width: 44,height: 44)
                }
                Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 44,height: 44) }
            }.padding(.horizontal,8)
            if failed { Text(PCText.how).font(.footnote).padding() }
            MapSite(site: site,start: start,offer: { if downloading == nil { offer = $0 } },failure: { failed = true })
        }
        .confirmationDialog(PCText.saveone + " .osz?",isPresented: Binding(get: { offer != nil },set: { if !$0 { offer = nil } }),
                            titleVisibility: .visible,presenting: offer) { url in
            Button(PCText.saveone) { downloading = url }
        }
        .task(id: downloading) {
            guard let downloading else { return }
            defer { self.downloading = nil }
            do {
                let staged = try await OfficialMaps.fetch(downloading)
                guard !Task.isCancelled else { try? FileManager.default.removeItem(at: staged); return }
                receive([staged])
                dismiss()
            } catch { failed = true }
        }
    }
}
