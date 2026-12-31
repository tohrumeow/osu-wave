import Foundation
import AVFoundation

final class RoomHits {
    static func store(_ data: Data, beside file: URL, map: Int) {
        let path = file.appendingPathExtension("hits-\(map)")
        guard !FileManager.default.fileExists(atPath: path.path) else { return }
        var events = Data(), active = false, last = -1
        String(decoding: data, as: UTF8.self).enumerateLines { line, stop in
            let row = line.trimmingCharacters(in: .whitespaces)
            if !active { active = row == "[HitObjects]"; return }
            if row.hasPrefix("[") || events.count >= 262144 { stop = true; return }
            guard !row.hasPrefix("//"), row.utf8.count <= 4096 else { return }
            let parts = row.split(separator: ",", maxSplits: 5, omittingEmptySubsequences: false)
            guard parts.count >= 5, let ms = Int(parts[2]), let flags = Int(parts[4]),
                  (0...86400000).contains(ms), ms >= last, (0...15).contains(flags) else { return }
            var packed = UInt32(ms << 4 | flags).bigEndian
            withUnsafeBytes(of: &packed) { events.append(contentsOf: $0) }
            last = ms
        }
        if !events.isEmpty { try? events.write(to: path, options: .atomic) }
    }

    static func choices(_ song: Song, in library: [Song], folder: URL) -> [Int:String] {
        guard let file = song.file else { return [:] }
        let audio = folder.appendingPathComponent(file)
        var candidates = [Int:String]()
        func add(_ row: Song) {
            let id = row.mapId ?? 0
            guard id >= 0, candidates[id] == nil else { return }
            let version = row.version?.trimmingCharacters(in:.whitespacesAndNewlines) ?? ""
            candidates[id] = version.isEmpty ? "#\(id)" : String(version.prefix(64)) + "  #\(id)"
        }
        add(song)
        for row in library where row.file == file {
            add(row)
            if candidates.count >= 256 { break }
        }
        if candidates[0] == nil { candidates[0] = "#0" }
        return candidates.filter { entry in
            let url = audio.appendingPathExtension("hits-\(entry.key)")
            guard let attrs = try? url.resourceValues(forKeys: [.fileSizeKey]), let n = attrs.fileSize else { return false }
            return n > 0 && n <= 262144 && n % 4 == 0
        }
    }

    private var path: URL?
    private var serial = 0
    private var samples = [AVAudioPlayer]()
    private var times = [Int]()
    private var previous = -1
    private var timer: Timer?
    private weak var player: Player?
    private var rate = 1.0
    var unavailable: ((Bool) -> Void)?
    func stop() {
        serial &+= 1
        timer?.invalidate()
        timer = nil
        times = []
        samples = []
        path = nil
        previous = -1
    }
    func follow(_ player: Player, map: Int, speed: Double, reschedule: Bool = false) {
        guard let file = player.current?.file else { stop(); return }
        self.player = player
        rate = max(0.25, min(2, speed))
        let next = Player.folder.appendingPathComponent(file).appendingPathExtension("hits-\(map)")
        if next == path {
            if reschedule {
                timer?.invalidate()
                timer = nil
            }
            if timer == nil && !times.isEmpty { tick() }
            return
        }
        stop()
        path = next
        let ticket = serial
        unavailable?(false)
        DispatchQueue.global(qos: .utility).async { [weak self] in
            var events = [Int]()
            if let handle = try? FileHandle(forReadingFrom: next) {
                defer { try? handle.close() }
                if let data = try? handle.read(upToCount: 262145), data.count <= 262144, data.count % 4 == 0 {
                    var value = 0
                    for (i, byte) in data.enumerated() {
                        value = (value << 8) | Int(byte)
                        if i % 4 == 3 { events.append(value); value = 0 }
                    }
                }
            }
            DispatchQueue.main.async { [weak self, events] in
                guard let self, self.path == next, self.serial == ticket else { return }
                guard !events.isEmpty else { self.unavailable?(true); return }
                self.samples = (0..<4).compactMap { i in
                    guard let url = Bundle.main.url(forResource: "room-hit\(i)", withExtension: "wav"),
                          let sound = try? AVAudioPlayer(contentsOf: url) else { return nil }
                    sound.prepareToPlay()
                    return sound
                }
                guard self.samples.count == 4 else { self.unavailable?(true); return }
                self.times = events
                self.tick()
            }
        }
    }
    private func tick() {
        timer = nil
        guard let player, player.playing, let file = player.current?.file,
              path?.deletingPathExtension().lastPathComponent == file else { previous = -1; return }
        let ms = Int(player.elapsed * 1000)
        let start = previous < 0 || ms < previous || ms - previous > 95 ? ms - 14 : previous
        var lo = 0, hi = times.count, mask = 0
        while lo < hi {
            let mid = (lo + hi) / 2
            if times[mid] >> 4 <= start { lo = mid + 1 } else { hi = mid }
        }
        while lo < times.count && times[lo] >> 4 <= ms { mask |= times[lo] | 1; lo += 1 }
        for i in 0..<4 where mask & (1 << i) != 0 {
            samples[i].volume = min(1, max(0, player.gain)) * 0.38
            samples[i].currentTime = 0
            samples[i].play()
        }
        previous = ms
        if lo < times.count {
            let wait = Double((times[lo] >> 4) - ms) / (rate * 1000)
            let next = Timer(timeInterval: min(0.15, max(0.005, wait)), repeats: false) { [weak self] _ in self?.tick() }
            timer = next
            RunLoop.main.add(next, forMode: .common)
        }
    }
}
