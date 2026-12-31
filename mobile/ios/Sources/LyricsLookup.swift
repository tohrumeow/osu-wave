import SwiftUI

enum LyricsLookup {
    static func simplified(_ title: String) -> String {
        title.replacingOccurrences(of: #"(?i)\s*[\[(](?:tv size|short ver\.?|cut ver\.?|osu! edit|game ver\.?)[\])]\s*$"#,
                                  with:"",options:.regularExpression).trimmingCharacters(in:.whitespacesAndNewlines)
    }
    static func match(_ data: Data, artist: String, title: String) -> String? {
        func key(_ value: String) -> String { value.lowercased().split(whereSeparator: { $0.isWhitespace }).joined(separator:" ") }
        guard let rows = try? JSONSerialization.jsonObject(with:data) as? [[String:Any]] else { return nil }
        for row in rows {
            guard let band = row["artistName"] as? String, let name = row["trackName"] as? String,
                  key(artist) == key(band), key(title) == key(name) else { continue }
            var value = (row["syncedLyrics"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
            if value.isEmpty { value = (row["plainLyrics"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines) }
            if !value.isEmpty && value.count <= 50000 { return value }
        }
        return nil
    }
    static func find(artist: String,title: String) async throws -> String? {
        guard !artist.isEmpty, !title.isEmpty, artist.count <= 256, title.count <= 256 else { return nil }
        let alternate = simplified(title)
        let session = URLSession(configuration:.ephemeral)
        defer { session.invalidateAndCancel() }
        for name in (alternate.isEmpty || alternate == title ? [title] : [title,alternate]) {
            try Task.checkCancellation()
            var path = URLComponents(string:"https://lrclib.net/api/search")
            path?.queryItems = [URLQueryItem(name:"artist_name",value:artist),URLQueryItem(name:"track_name",value:name)]
            let query = path?.percentEncodedQuery?.replacingOccurrences(of:"+",with:"%2B")
            path?.percentEncodedQuery = query
            guard let url = path?.url else { continue }
            var request = URLRequest(url:url,timeoutInterval:8)
            request.setValue("osu!wave/3.0 (iOS)",forHTTPHeaderField:"User-Agent")
            let (bytes,response) = try await session.bytes(for:request)
            guard (response as? HTTPURLResponse)?.statusCode == 200,response.expectedContentLength <= 327680 else { continue }
            var data = Data()
            for try await byte in bytes {
                if data.count >= 327680 { return nil }
                data.append(byte)
            }
            if let value = match(data,artist:artist,title:name) { return value }
        }
        guard UserDefaults.standard.object(forKey:"lyricsBackup") as? Bool != false else {return nil}
        try Task.checkCancellation()
        var path=URLComponents(string:"https://api.lyrics.ovh")
        var allowed=CharacterSet.alphanumerics
        allowed.insert(charactersIn:"-._~")
        let parts=[artist,alternate.isEmpty ? title : alternate].compactMap{$0.addingPercentEncoding(withAllowedCharacters:allowed)}
        guard parts.count==2 else {return nil}
        path?.percentEncodedPath="/v1/"+parts.joined(separator:"/")
        guard let url=path?.url else {return nil}
        let (bytes,response)=try await session.bytes(for:URLRequest(url:url,timeoutInterval:6))
        guard (response as? HTTPURLResponse)?.statusCode==200 else {return nil}
        var data=Data()
        for try await byte in bytes {
            guard data.count<327680 else {return nil}
            data.append(byte)
        }
        guard let object=try? JSONSerialization.jsonObject(with:data) as? [String:String],
              let text=object["lyrics"]?.trimmingCharacters(in:.whitespacesAndNewlines), !text.isEmpty,text.count<=50000 else {return nil}
        return text
    }
}

struct FindLyricsButton: View {
    let artist: String
    let title: String
    @Binding var lyrics: String
    var matched: () -> Void
    @State private var searching = (UserDefaults.standard.object(forKey:"lyricsAuto") as? Bool) ?? true
    @State private var missed = false
    var body: some View {
        Button(searching ? L("Ищем…","Searching…") : missed ? L("Повторить поиск","Retry lookup") : L("Найти текст · LRCLIB","Find lyrics · LRCLIB")) {
            searching = true
        }.disabled(searching)
        .task(id:searching) {
            guard searching else { return }
            let value = try? await LyricsLookup.find(artist:artist,title:title)
            guard !Task.isCancelled, lyrics.isEmpty else { return }
            searching = false
            missed = value == nil
            if let value { lyrics = value; matched() }
        }
    }
}
