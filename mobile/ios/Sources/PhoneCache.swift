import Foundation

// Keep previews separate from the catalog, LAN library and cloud backups.
// Only the local, verified copy can become a permanent library entry.
enum PhoneCache {
    static let directory = "PhonePreviews"
    static let limit = 512 << 20
    static var root: URL { Player.folder.appendingPathComponent(directory, isDirectory: true) }
    static let fm = FileManager.default
    struct Entry: Codable {
        let track: RestoreTrack
        let name: String
        let bytes: Int
        var valid: Bool {
            track.valid && bytes > 0 && bytes <= limit &&
            ["mp3","wav","m4a","aac","flac","aiff"].contains { name == track.hash + "." + $0 }
        }
        var file: String { directory + "/" + track.hash + "/" + name }
        var song: Song {
            var result = track.reference
            result.file = file
            result.modes = track.modes
            return result
        }
    }
    static func entries() -> [Entry] {
        let dirs = (try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return dirs.compactMap { dir -> Entry? in
            guard let data = try? Data(contentsOf: dir.appendingPathComponent("track.json")),
                  let item = try? JSONDecoder().decode(Entry.self,from: data), item.valid,
                  item.track.hash == dir.lastPathComponent,
                  fm.fileExists(atPath: dir.appendingPathComponent(item.name).path) else { return nil }
            return item
        }.sorted { $0.track.title.localizedStandardCompare($1.track.title) == .orderedAscending }
    }
    static func store(_ archive: URL, track: RestoreTrack) throws -> Entry {
        defer { try? fm.removeItem(at: archive) }
        guard track.valid else { throw Catalog.Problem.invalid }
        var folder = root
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        var attrs = URLResourceValues()
        attrs.isExcludedFromBackup = true
        try folder.setResourceValues(attrs)
        let staging = folder.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at: staging, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: staging) }
        let report = Catalog.ImportReport()
        report.restore = track
        let rows = try Catalog.maps(archive,folder: staging,report: report,bundle: false)
        if report.lowSpace { throw Catalog.Problem.lowSpace }
        guard rows.count == 1, let name = rows.first?.file else { throw Catalog.Problem.invalid }
        var bytes = 0
        for url in try fm.contentsOfDirectory(at: staging,includingPropertiesForKeys: [.fileSizeKey]) {
            bytes += (try url.resourceValues(forKeys: [.fileSizeKey])).fileSize ?? 0
        }
        let entry = Entry(track: track,name: name,bytes: bytes)
        guard entry.valid else { throw Catalog.Problem.invalid }
        guard entries().reduce(bytes, { $0 + $1.bytes }) <= limit else { throw Catalog.Problem.lowSpace }
        try JSONEncoder().encode(entry).write(to: staging.appendingPathComponent("track.json"),options: .atomic)
        try fm.moveItem(at: staging,to: folder.appendingPathComponent(track.hash))
        return entry
    }
    static func stage(_ entry: Entry) throws -> URL {
        guard entry.valid else { throw Catalog.Problem.invalid }
        let scratch = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at: scratch,withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: scratch) }
        return try MirrorRestore.pack(Player.folder.appendingPathComponent(entry.file),track: entry.track,in: scratch)
    }
}
extension Song {
    var phonePreview: Bool { file?.hasPrefix(PhoneCache.directory + "/") == true }
}
