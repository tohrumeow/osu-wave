import SwiftUI
import AVFoundation
import MediaPlayer
import UniformTypeIdentifiers

private extension Playlist {
    var displayName: String { desktopLikes == true ? PCText.favorites : name }
}

final class Player: NSObject, ObservableObject {
    @Published var current: Song?
    @Published var playing = false
    @Published var error = ""
    @Published var artwork: UIImage?
    @Published private(set) var originalBG: URL?
    private var systemArt: MPMediaItemArtwork?
    private var artID = UUID()
    weak var room: ListeningRoom?
    @Published private(set) var following = false
    @Published private(set) var canSkip = true
    private var saved: Song?
    private var deck: GuestDeck?
    var elapsed: Double { (following ? deck : audio)?.elapsed ?? 0 }
    var length: Double { (following ? deck : audio)?.length ?? 0 }

    func allowSkip(_ value: Bool) {
        canSkip = value
        let commands = MPRemoteCommandCenter.shared()
        commands.nextTrackCommand.isEnabled = value
        commands.previousTrackCommand.isEnabled = value
    }
    func beginFollowing() {
        guard !following else { return }
        pause()
        saved = current
        beforeRoom = (speed,preserve)
        following = true
        allowSkip(false)
        clearGuest()
    }
    func clearGuest() {
        guard following, deck != nil || current != nil else { return }
        deck = nil
        current = nil
        playing = false
        refreshArt()
        publish()
    }
    func endFollowing() {
        guard following else { return }
        clearGuest()
        following = false
        if let beforeRoom {
            (speed,preserve) = beforeRoom
            self.beforeRoom = nil
            guestRateEnabled = false
        }
        allowSkip(true)
        current = saved
        saved = nil
        refreshArt()
        publish()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    func sync(_ song: Song, _ frame: RoomFrame, position: Double, held: Bool) throws {
        guard following, let file = song.file else { return }
        let changed = current?.file != file || deck == nil
        if changed {
            clearGuest()
            deck = try GuestDeck(Self.folder.appendingPathComponent(file), duration: frame.duration)
            deck?.configure(mix, volume: gain)
            current = song
            refreshArt()
        }
        guard let deck else { return }
        if held && !changed && !playing { return }
        if try deck.sync(frame, position: held ? deck.elapsed : position, held: held) || changed {
            playing = deck.playing
            publish()
        }
    }
    private var trackHits: RoomHits?
    @Published private(set) var localHitID = -1
    func chooseLocalHits(_ id: Int) {
        guard localOptions, let file = current?.file, id >= -1 else { return }
        let key = "trackHits." + file
        if id == -1 { UserDefaults.standard.removeObject(forKey:key) }
        else { UserDefaults.standard.set(id,forKey:key) }
        syncLocalHits()
    }
    func syncLocalHits() {
        var id = -1
        if localOptions, let file = current?.file {
            id = UserDefaults.standard.object(forKey:"trackHits." + file) as? Int ?? -1
        }
        if localHitID != id { localHitID = id }
        guard playing, id >= 0, localOptions else {
            trackHits?.stop()
            trackHits = nil
            return
        }
        if trackHits == nil { trackHits = RoomHits() }
        trackHits?.follow(self,map:id,speed:speed,reschedule:true)
    }
    @Published private(set) var segmentStart = 0.0
    @Published private(set) var segmentEnd = 0.0
    @Published private(set) var savedRate: Double?
    private var originalRate: (Double,Bool)?
    private var segmentClock: Timer?
    var localOptions: Bool {
        current?.file != nil && current?.phonePreview != true && !following && room?.wire == nil && connectCommand == nil
    }
    private func restoreTrackOptions() {
        trackHits?.stop()
        trackHits = nil
        segmentClock?.invalidate()
        segmentClock = nil
        segmentStart = 0
        segmentEnd = 0
        if let originalRate {
            speed = originalRate.0
            preserve = originalRate.1
        }
        originalRate = nil
        savedRate = nil
    }
    private func readTrackOptions(_ file: String) {
        guard localOptions else { return }
        let prefs = UserDefaults.standard
        let rate = prefs.double(forKey: "trackRate." + file)
        if (0.25...2.0).contains(rate) {
            originalRate = (speed,preserve)
            speed = rate
            savedRate = rate
            preserve = prefs.bool(forKey: "trackPitch." + file)
        }
        if let pair = prefs.array(forKey: "trackAB." + file) as? [Double], pair.count == 2,
           pair[0] >= 0, pair[1] >= pair[0]+1, pair[1] <= length {
            segmentStart = pair[0]
            segmentEnd = pair[1]
        }
    }
    func saveTrackRate(_ enabled: Bool) {
        guard localOptions, let file = current?.file else { return }
        let prefs = UserDefaults.standard
        if enabled {
            // Keep the rate used before editing this song, including a global mod.
            if originalRate == nil { originalRate = entryRate }
            savedRate = speed
            prefs.set(speed,forKey: "trackRate." + file)
            prefs.set(preserve,forKey: "trackPitch." + file)
        } else {
            prefs.removeObject(forKey: "trackRate." + file)
            prefs.removeObject(forKey: "trackPitch." + file)
            savedRate = nil
            if let originalRate { setRate(originalRate.0,preserve: originalRate.1) }
            originalRate = nil
        }
    }
    func roomControlsChanged() {
        if localOptions, let file = current?.file, let audio {
            restoreTrackOptions()
            entryRate = (speed,preserve)
            readTrackOptions(file)
            if elapsed < segmentStart || elapsed >= segmentEnd {
                segmentStart = 0
                segmentEnd = 0
            }
            audio.setRate(speed,preserve:preserve)
            updateNowPlaying()
        }
        scheduleLoop()
        syncLocalHits()
    }
    private var entryRate = (1.0,true)
    func setLoop(_ a: Double, _ b: Double) -> Bool {
        guard localOptions, let file = current?.file, a.isFinite, b.isFinite,
              a >= 0, b >= a+1, b <= length else { return false }
        UserDefaults.standard.set([a,b],forKey: "trackAB." + file)
        segmentStart = a
        segmentEnd = b
        seek(a)
        return true
    }
    func clearLoop() {
        guard localOptions, let file = current?.file else { return }
        UserDefaults.standard.removeObject(forKey: "trackAB." + file)
        segmentStart = 0
        segmentEnd = 0
        scheduleLoop()
    }
    private func scheduleLoop() {
        segmentClock?.invalidate()
        segmentClock = nil
        guard playing, segmentEnd > 0, localOptions, let audio else { return }
        let delay = max(0.03,(segmentEnd-elapsed)/speed)
        let timer = Timer(timeInterval: delay,repeats: false) { [weak self,weak audio] _ in
            guard let self, let audio, self.audio === audio, self.playing,
                  self.segmentEnd > 0, self.localOptions else { return }
            if self.elapsed + 0.015 < self.segmentEnd { self.scheduleLoop() }
            else { self.seek(self.segmentStart) }
        }
        RunLoop.main.add(timer,forMode: .common)
        segmentClock = timer
    }
    func seek(_ seconds: Double) {
        guard !following, seconds.isFinite else { return }
        if segmentEnd > 0 && (seconds < segmentStart || seconds >= segmentEnd) {
            segmentStart = 0
            segmentEnd = 0
        }
        recap.seek()
        do { try audio?.move(to: seconds,play: playing) }
        catch { playing = false; self.error = L("Аудиовыход недоступен", "Audio output unavailable") }
        publish()
    }

    func refreshArt() {
        let token = UUID()
        artID = token
        originalBG = nil
        systemArt = nil
        artwork = nil
        guard let file = current?.file else { return }
        let url = Self.folder.appendingPathComponent(file)
        DispatchQueue.global(qos: .utility).async {
            guard let image = Art.cover(for: url) else { return }
            let bg = Art.background(for: url)
            let square = Art.systemCover(image)
            DispatchQueue.main.async {
                guard self.artID == token else { return }
                self.artwork = image
                self.originalBG = bg
                self.systemArt = MPMediaItemArtwork(boundsSize: square.size) { _ in square }
                self.updateNowPlaying()
            }
        }
    }
    var connectCommand: ((Bool) -> Void)? { didSet { syncLocalHits() } }
    weak var streamOutput: PCStreamOutput?
    // A pending resume belongs to one deck only. Never change user gain when
    // the OS is already attenuating audio for a notification.
    private weak var interruptedOutput: AnyObject?
    private var connectPlaying = false
    var interruptConnect: ((Bool) -> Void)?
    func cancelResume() { interruptedOutput = nil }
    func restoreCommands() {
        cancelResume()
        interruptConnect = nil
        connectPlaying = false
        connectCommand = nil
        streamOutput = nil
        updateNowPlaying()
    }
    func connectInfo(_ song: PCSong, _ elapsed: Double, _ length: Double, _ playing: Bool) {
        connectPlaying = playing
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [
            MPMediaItemPropertyTitle: song.title, MPMediaItemPropertyArtist: song.artist,
            MPMediaItemPropertyPlaybackDuration: length,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: elapsed,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0
        ]
    }
    private var audio: GuestDeck?
    let recap = Recap()
    private var listenerID:Int { room?.profile?.id ?? 0 }
    @Published var shuffled = false
    @Published var repeatOne = false
    @Published var repeatAll = false
    func setRepeat(all: Bool, one: Bool) {
        repeatAll = all
        repeatOne = one && !all
        if all || one { shuffled = false }
    }
    private(set) var lengths = UserDefaults.standard.dictionary(forKey: "localSongLengths") as? [String:Int] ?? [:]
    private(set) var plays = UserDefaults.standard.dictionary(forKey: "localPlayCounts") as? [String:Int] ?? [:]
    func restoreCounts(_ counts: [String:Int]) {
        plays.merge(counts) { max($0, $1) }
        UserDefaults.standard.set(plays, forKey: "localPlayCounts")
    }
    @Published var gain: Float = 1 { didSet { applyMix() } }
    @Published var mix = PlaybackMix.restore() {
        didSet {
            applyMix()
            if let data = try? JSONEncoder().encode(mix) { UserDefaults.standard.set(data,forKey: "playbackEQ") }
        }
    }
    private func applyMix() {
        audio?.configure(mix, volume: gain)
        deck?.configure(mix, volume: gain)
        streamOutput?.configure(mix, volume: gain)
    }
    @Published private(set) var guestRateEnabled = false
    @Published var rateForAll = true
    private var beforeRoom: (Double,Bool)?
    private var singleRateFile: String?
    var phone: Bool { UIDevice.current.userInterfaceIdiom == .phone }
    var canChangeRate: Bool { !following || guestRateEnabled }
    func followRate(_ frame: RoomFrame?, allowed: Bool) {
        guard following else { return }
        if guestRateEnabled != allowed { guestRateEnabled = allowed }
        guard let frame else { return }
        if speed != frame.rate { speed = frame.rate }
        if preserve != frame.preserve { preserve = frame.preserve }
    }
    @Published private(set) var speed = 1.0
    @Published private(set) var preserve = true
    var mod: WaveMod? {
        WaveMod.allCases.first { $0.rate == speed && ($0.preserve == preserve || speed == 1) }
    }
    func apply(_ mod: WaveMod) { setRate(mod.rate,preserve: mod.preserve) }
    func setRate(_ value: Double, preserve: Bool) {
        guard canChangeRate, connectCommand == nil, value.isFinite else { return }
        let rate = max(0.25,min(2,(value*100).rounded()/100))
        if following {
            guard room?.wire?.canRequestRate == true else { return }
            speed = rate
            self.preserve = preserve
            room?.wire?.requestRate(rate,preserve: preserve,all: rateForAll)
            return
        }
        singleRateFile = room?.wire?.host == true && !rateForAll ? current?.file : nil
        speed = rate
        self.preserve = preserve
        audio?.setRate(speed,preserve: preserve)
        if savedRate != nil && localOptions { saveTrackRate(true) }
        publish()
    }
    private(set) var queue: [Song] = []
    private var requests = 0
    func enqueueForRoom(_ song: Song) -> String {
        guard !following, let file = song.file, song.phonePreview != true, current != nil, queue.indices.contains(index) else { return "missing" }
        let pos = index + 1 + requests
        guard requests < 32, pos <= queue.count else { return "busy" }
        if queue[index..<pos].contains(where: { $0.file == file }) { return "duplicate" }
        if let n = queue[pos...].firstIndex(where:{ $0.file == file }) { queue.remove(at:n) }
        queue.insert(song,at:pos)
        requests += 1
        room?.wire?.pulse()
        return "added"
    }
    func chooseQueued(_ position: Int) {
        guard !following, connectCommand == nil, queue.indices.contains(position) else { return }
        requests = 0
        index = position
        load()
    }
    private var index = 0
    // Share only the next contiguous run of public maps.
    func roomPage(_ page: Int, full: Bool = false) -> RoomPage? {
        guard let song = current, let first = song.sharedTrack, queue.indices.contains(index), !following else { return nil }
        if full {
            let tracks = queue.compactMap { $0.sharedTrack }
            guard !tracks.isEmpty else { return nil }
            let start = (0...((tracks.count-1)/4)).contains(page) ? page*4 : 0
            return RoomPage(start: start, total: tracks.count, items: Array(tracks.dropFirst(start).prefix(4)))
        }
        if repeatOne { return RoomPage(start: 0,total: 1,items: [first]) }
        guard !shuffled else { return nil }
        var end = index+1
        while end < queue.count, let id = queue[end].setId, (1...2147483647).contains(id) { end += 1 }
        let count = end-index-1
        guard count > 0 else { return nil }
        let start = (0...((count-1)/4)).contains(page) ? page*4 : 0
        let slice = queue[(index+1+start)..<min(end,index+5+start)]
        let result = RoomPage(start: start, total: count, items: slice.compactMap { $0.sharedTrack })
        return result.valid ? result : nil
    }

    static var folder: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Wave", isDirectory: true)
    }

    override init() {
        super.init()
        let controls = MPRemoteCommandCenter.shared()
        func bind(_ command: MPRemoteCommand, _ action: @escaping (Player) -> Void) {
            command.isEnabled = true
            command.addTarget { [weak self] _ in
                DispatchQueue.main.async { if let self { action(self) } }
                return .success
            }
        }
        bind(controls.playCommand) { $0.resume() }
        bind(controls.pauseCommand) { $0.pause() }
        bind(controls.nextTrackCommand) { $0.skip(1) }
        bind(controls.previousTrackCommand) { $0.skip(-1) }
        NotificationCenter.default.addObserver(self, selector: #selector(route),
            name: AVAudioSession.routeChangeNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted),
            name: AVAudioSession.interruptionNotification, object: nil)
    }

    @objc private func route(_ note: Notification) {
        if note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
            DispatchQueue.main.async { self.pause() }
        }
    }
    @objc private func interrupted(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        let flags = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let output: AnyObject? = self.connectCommand != nil ? self.streamOutput as AnyObject? :
                (self.following ? self.deck : self.audio)
            if type == .began {
                guard self.interruptedOutput == nil, let output,
                      (self.connectCommand != nil ? self.connectPlaying : self.playing) else { return }
                if let interrupt = self.interruptConnect { interrupt(false) }
                else { self.pause() }
                self.interruptedOutput = output
            } else if type == .ended {
                defer { self.cancelResume() }
                guard let pending = self.interruptedOutput, pending === output,
                      AVAudioSession.InterruptionOptions(rawValue: flags).contains(.shouldResume) else { return }
                if let interrupt = self.interruptConnect { interrupt(true) }
                else { self.resume() }
            }
        }
    }

    func start(_ rows: [Song], at offset: Int) {
        guard !following else { room?.open = true; return }
        requests = 0
        queue = rows.filter { $0.file != nil }
        index = rows.prefix(offset).filter { $0.file != nil }.count
        load()
    }

    private func load() {
        cancelResume()
        guard queue.indices.contains(index), let file = queue[index].file else { return }
        restoreTrackOptions()
        recap.finish(false,account:listenerID)
        audio?.pause()
        audio = nil
        current = nil
        systemArt = nil
        playing = false
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        do {
            let source = try GuestDeck(Self.folder.appendingPathComponent(file))
            source.onFinish = { [weak self, weak source] in
                guard let self, let source, self.audio === source else { return }
                self.finished()
            }
            audio = source
            if let singleRateFile, singleRateFile != file {
                self.singleRateFile = nil
                speed = 1
                preserve = true
            }
            current = queue[index]
            entryRate = (speed,preserve)
            readTrackOptions(file)
            source.setRate(speed, preserve: preserve)
            source.configure(mix,volume: gain)
            if segmentEnd > 0 { try source.move(to: segmentStart,play: false) }
            recap.start(queue[index],length:length,account:listenerID,segment:segmentEnd > 0)
            lengths[file] = Int(length)
            UserDefaults.standard.set(lengths, forKey: "localSongLengths")
            plays[file, default: 0] += 1
            UserDefaults.standard.set(plays, forKey: "localPlayCounts")
            refreshArt()
            resume()
        } catch { self.error = L("Не удалось открыть аудио", "Could not open audio"); publish() }
    }
    func stopPreviews() {
        guard !following, queue.contains(where: { $0.phonePreview }) else { return }
        recap.finish(false,account:listenerID)
        audio?.pause()
        audio = nil
        queue = []
        current = nil
        playing = false
        refreshArt()
        publish()
    }
    func skip(_ by: Int) {
        guard connectCommand == nil else { return }
        if following { _ = room?.wire?.skip(by); return }
        guard !queue.isEmpty else { return }
        let requested = by == 1 && requests > 0
        requests = requested ? requests-1 : 0
        let step = !requested && shuffled && by == 1 && queue.count > 1 ? Int.random(in: 1..<queue.count) : by
        index = (index + step + queue.count) % queue.count
        load()
    }
    func pause() {
        cancelResume()
        if let connectCommand { connectCommand(false); return }
        if following { room?.setHeld(true); return }
        audio?.pause()
        playing = false
        publish()
    }
    func resume() {
        cancelResume()
        if let connectCommand { connectCommand(true); return }
        if following { room?.setHeld(false); return }
        guard let audio else { return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback)
            try session.setActive(true)
            if !audio.playing { try audio.move(to: audio.elapsed, play: true) }
            playing = audio.playing
            if !playing { error = L("Не удалось запустить трек", "Could not play this track") }
            publish()
        } catch { self.error = L("Аудиовыход недоступен", "Audio output unavailable") }
    }
    private func publish() {
        recap.tick(playing && !following && connectCommand == nil,speed:speed,account:listenerID)
        scheduleLoop()
        syncLocalHits()
        room?.wire?.pulse()
        updateNowPlaying()
    }
    private func updateNowPlaying() {
        guard connectCommand == nil else { return }
        guard let song = current else { MPNowPlayingInfoCenter.default().nowPlayingInfo = nil; return }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: song.title, MPMediaItemPropertyArtist: song.artist,
            MPMediaItemPropertyPlaybackDuration: length,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: elapsed,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? (following ? (deck?.rate ?? 1.0) : Double(speed)) : 0.0
        ]
        if let systemArt { info[MPMediaItemPropertyArtwork] = systemArt }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }
    private func finished() {
        guard !following else { return }
        if localOptions && segmentEnd > 0 { seek(segmentStart); return }
        recap.finish(true,account:listenerID)
        if repeatOne { load(); return }
        if repeatAll || shuffled || index + 1 < queue.count { skip(1) }
        else {
            playing = false
            current = nil
            systemArt = nil
            refreshArt()
            audio = nil
            publish()
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }
}

@main struct WaveApp: App {
    @StateObject private var player = Player()
    var body: some Scene {
        WindowGroup { LibraryView(player: player).scrollIndicators(.hidden).preferredColorScheme(.dark) }
    }
}

struct ImportQueue {
    private var files: [URL] = []

    mutating func enqueue(_ urls: [URL]) {
        var known = Set(files)
        for url in urls where url.isFileURL && known.insert(url).inserted {
            files.append(url)
        }
    }

    mutating func take(whenReady ready: Bool) -> [URL] {
        guard ready else { return [] }
        defer { files.removeAll() }
        return files
    }
}

struct LibraryView: View {
    @ObservedObject var player: Player
    @StateObject private var room = ListeningRoom()
    @StateObject private var pc = PCModel()
    @AppStorage("waveLanguage") private var language = WaveLanguage.initial
    @State private var catalog = Catalog()
    @State private var rows: [Song] = []
    @State private var list = -1
    @State private var gallery = false
    @State private var playlistSeed: Song?
    @State private var importingFromGallery = false
    @State private var remoteRows = [Song: PCSong]()
    @State private var modeBits = [String: Int]()
    @State private var mode = 0
    @State private var modesOpen = false
    @State private var restored: RestoreList?
    @State private var mirrors = [Song: RestoreTrack]()
    @State private var chosenMirror: RestoreTrack?
    @State private var downloading: String?
    @State private var loadingCloud = false
    private func refreshPhoneLibrary() {
        guard player.phone, room.profile != nil, pc.library == nil, !loadingCloud else { return }
        loadingCloud = true
        Task { @MainActor in
            defer { loadingCloud = false }
            do {
                let snapshot = try await RoomLogin.songs()
                guard pc.library == nil, room.profile != nil, RestoreList.allowed(snapshot.ticket) else { return }
                restored = snapshot
                let filter = query
                show(list)
                query = filter
            } catch { player.error = PCText.cloud_wait }
        }
    }
    private func validSnapshot(_ saved: RestoreList) -> Bool {
        if player.phone && saved.ticket.hasPrefix("cloud:") { return room.profile != nil && RestoreList.allowed(saved.ticket) }
        return !offlineIndexKey.isEmpty && saved.ticket == RestoreList.identity()
    }
    private var offlineIndexKey: String {
        guard pc.saved?.allowed == true, pc.library == nil || pc.message == PCText.error else { return "" }
        return pc.saved?.pin ?? ""
    }
    @MainActor private func fetchRoomSong() async {
        guard room.automatic, let song = room.needed, song.valid, !failed,
              player.following, room.phase == .live else { return }
        // Coalesce quick skips. Never import a request after leaving or switching songs.
        do { try await Task.sleep(nanoseconds: 450_000_000) } catch { return }
        guard room.needed?.hash == song.hash, !Task.isCancelled else { return }
        room.fetching = song.hash
        defer { if room.fetching == song.hash { room.fetching = nil } }
        var staged: URL?
        defer { if let staged { try? FileManager.default.removeItem(at: staged) } }
        do {
            if player.phone, let item = cached.first(where: { $0.track.hash == song.hash }) {
                staged = try? await Task.detached(priority: .utility) { try PhoneCache.stage(item) }.value
            }
            if staged == nil, let link = pc.link, let items = pc.library?.songs {
                let set = items.filter { $0.setId == song.setId }
                let exact = set.filter { song.mapId != nil && $0.mapId == song.mapId }
                if let item = exact.count == 1 ? exact.first : (set.count == 1 ? set.first : nil) {
                    do {
                        let ready = try await link.prepare(item)
                        try Task.checkCancellation()
                        let space = try Player.folder.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity
                        guard (space ?? 0) > ready.bytes * 2 + (8 << 20) else { throw Catalog.Problem.lowSpace }
                        staged = try await link.save(ready, chunked: item.length == 0)
                        guard link === pc.link else { return }
                    } catch Catalog.Problem.lowSpace { throw Catalog.Problem.lowSpace }
                    catch { try Task.checkCancellation() }
                }
            }
            if staged == nil {
                var sources = MirrorRestore.Batch()
                staged = try await sources.choose { source in
                    try await MirrorRestore.downloadForRoom(song, source: source)
                }
            }
            guard let url = staged, !Task.isCancelled, room.automatic, room.phase == .live,
                  room.needed?.hash == song.hash, player.following, !failed else { return }
            receive([url])
            staged = nil
        } catch Catalog.Problem.lowSpace { player.error = PCText.space }
        catch { /* The room keeps the manual osu! download and import action. */ }
    }
    @State private var cached = [PhoneCache.Entry]()
    @State private var clearPreviews = false
    @State private var previewConsent = false
    @State private var mapSearch = false
    @State private var mapURL = URL(string: "https://osu.ppy.sh/beatmapsets")!
    private func browseMaps(_ id: Int? = nil) {
        var parts = URLComponents(string: "https://osu.ppy.sh/beatmapsets")!
        if let id, id > 0 { parts.path += "/" + String(id) }
        else if !query.isEmpty { parts.queryItems = [URLQueryItem(name: "q",value: query)] }
        guard let url = parts.url else { return }
        mapURL = url
        mapSearch = true
    }
    private func updateCache(_ entries: [PhoneCache.Entry]) {
        cached = entries
        if list == -6 { rows = previewRows() }
    }
    private func previewRows() -> [Song] {
        let local = Set(catalog.music.compactMap { $0.fingerprint })
        return cached.filter { !local.contains($0.track.hash) }.map { $0.song }
    }
    private func playPreview(_ item: PhoneCache.Entry) {
        guard !player.following, room.wire == nil else { return }
        pc.stop()
        player.start([item.song],at: 0)
    }
    private func preview(_ song: RestoreTrack) {
        if let item = cached.first(where: { $0.track.hash == song.hash }) { playPreview(item); return }
        guard player.phone, downloading == nil, !busy, !failed, room.wire == nil,
              let ticket = restored?.ticket, RestoreList.allowed(ticket) else { return }
        downloading = song.hash
        let priorFile = player.current?.file, priorRemote = pc.current?.id
        Task { @MainActor in
            defer { downloading = nil }
            do {
                var mirrors = MirrorRestore.Batch()
                let result = try await mirrors.choose { source in
                    try await MirrorRestore.download(song, ticket: ticket, source: source)
                }
                let item = try await Task.detached(priority: .userInitiated) {
                    try PhoneCache.store(result,track: song)
                }.value
                updateCache(cached + [item])
                if RestoreList.allowed(ticket), player.current?.file == priorFile, pc.current?.id == priorRemote { playPreview(item) }
            } catch Catalog.Problem.lowSpace { player.error = PCText.space }
            catch { player.error = PCText.failed }
        }
    }
    private func savePreview(_ entry: PhoneCache.Entry) {
        guard downloading == nil, !busy, !failed else { return }
        downloading = entry.track.hash
        Task { @MainActor in
            defer { downloading = nil }
            do {
                let staged = try await Task.detached(priority: .userInitiated) { try PhoneCache.stage(entry) }.value
                receive([staged])
            } catch { player.error = PCText.failed }
        }
    }
    private func download(_ song: RestoreTrack) {
        guard downloading == nil, !busy, !failed, let ticket = restored?.ticket else { return }
        downloading = song.id
        Task { @MainActor in
            defer { downloading = nil }
            do {
                var mirrors = MirrorRestore.Batch()
                let result = try await mirrors.choose { source in
                    try await MirrorRestore.download(song, ticket: ticket, source: source)
                }
                receive([result])
            } catch Catalog.Problem.lowSpace { player.error = PCText.space }
            catch { player.error = PCText.failed }
        }
    }
    @State private var remoteCover: UIImage?
    @State private var remotePeaks = [CGFloat]()
    @State private var remoteExpanded = false
    @State private var missingOnly = false
    @State private var query = ""
    @State private var guide = false
    @State private var expanded = false
    @State private var themes = false
    @StateObject private var wallpaper = Wallpaper()
    @Environment(\.scenePhase) private var phase
    @State private var favorites = Favorites()
    @State private var picker = false
    @State private var busy = true
    @State private var progress = ""
    @State private var pending = ImportQueue()
    @State private var started = false
    @State private var failed = false
    private let pink = Color(red: 1, green: 0.50, blue: 0.67)
    private var indexURL: URL { Player.folder.appendingPathComponent("library.json") }

    private func show(_ value: Int) {
        onlyLikes = false; order = 0
        if list != value { missingOnly = false }
        list = value
        query = ""
        var bits = [String: Int]()
        let localIndex = Catalog.Index(catalog.music)
        for row in catalog.music {
            if let file = row.file { bits[file, default: 0] |= (row.modes ?? 0) & 15 }
        }
        if let source = pc.library {
            for item in source.songs {
                if let file = localIndex.resolve(item.reference).file { bits[file, default: 0] |= (item.modes ?? 0) & 15 }
            }
        } else if let saved = restored, validSnapshot(saved) {
            for item in saved.songs {
                if let file = localIndex.resolve(item.reference).file { bits[file, default: 0] |= (item.modes ?? 0) & 15 }
            }
        }
        modeBits = bits
        if value >= 0 { modesOpen = false; mode = 0 }
        favorites.resolvePC(catalog.music,source:pc.library)
        var remote = [Song: PCSong]()
        var displayed: [Song]
        if catalog.lists.indices.contains(value) {
            let index = Catalog.Index(catalog.music)
            displayed = catalog.lists[value].songs.map(index.resolve)
            if !displayed.contains(where: { $0.file == nil }) { missingOnly = false }
        } else {
            var seen = Set<String>()
            displayed = catalog.music.filter { song in
                guard let file = song.file, seen.insert(file).inserted else { return false }
                if value == -3 { return (player.plays[file] ?? 0) > 0 }
                return value != -2 || favorites.files.contains(file)
            }
            if value == -3 { displayed.sort { player.plays[$0.file ?? "", default: 0] > player.plays[$1.file ?? "", default: 0] } }
        }
        var offers = [Song: RestoreTrack]()
        if player.phone && value == -6 {
            rows = previewRows(); remoteRows = [:]; mirrors = [:]; return
        }
        if value == -4 {
            // Only indexed local recordings belong here. Never merge PC streams or mirror offers.
            rows = displayed; remoteRows = [:]; mirrors = [:]; return
        }
        let pcOnly = value == -5
        if pcOnly { displayed.removeAll(keepingCapacity: true) }
        var matchedOnPC = Set<String>()
        if pc.library == nil, let saved = restored, validSnapshot(saved) {
            let local = Catalog.Index(catalog.music)
            if value == -1 || pcOnly || value == -2 {
                for item in saved.songs {
                    if value == -2 && !favorites.files.contains(item.reference.pcKey) { continue }
                    let ref = item.reference
                    let resolved = local.resolve(ref)
                    if let file = resolved.file {
                        if pcOnly && matchedOnPC.insert(file).inserted { displayed.append(resolved) }
                        continue
                    }
                    guard offers[ref] == nil else { continue }
                    offers[ref] = item
                    displayed.append(ref)
                }
            } else if value >= 0 {
                var byMap = [String: RestoreTrack]()
                for item in saved.songs {
                    if let map = item.mapId { byMap[String(item.setId) + "/" + String(map)] = item }
                }
                for song in displayed where song.file == nil {
                    if let set = song.setId, let map = song.mapId {
                        offers[song] = byMap[String(set) + "/" + String(map)]
                    }
                }
            }
        } else if let source = pc.library {
            let local = Catalog.Index(catalog.music)
            var indexed = [String: PCSong]()
            for item in source.songs {
                let ref = item.reference
                let resolved = local.resolve(ref)
                if let file = resolved.file {
                    if pcOnly && matchedOnPC.insert(file).inserted { displayed.append(resolved) }
                    continue
                }
                if value == -1 || pcOnly || (value == -2 && favorites.files.contains(ref.pcKey)) {
                    if remote[ref] == nil { displayed.append(ref) }
                    remote[ref] = item
                } else if let set = item.setId, let map = item.mapId {
                    indexed[String(set) + "/" + String(map)] = item
                }
            }
            if value >= 0 {
                for song in displayed where song.file == nil {
                    if let set = song.setId, let map = song.mapId {
                        remote[song] = indexed[String(set) + "/" + String(map)]
                    }
                }
            }
        }
        rows = displayed
        remoteRows = remote
        mirrors = offers
    }

    private func savePlaylist(_ item: Playlist, replacing id: Int? = nil) -> Bool {
        guard !busy, !failed, !backupOpen, !item.songs.contains(where: { $0.phonePreview }) else { return false }
        var updated = catalog
        if let id {
            guard updated.lists.indices.contains(id), updated.lists[id].desktopLikes != true else { return false }
            updated.lists[id] = item
        } else { updated.lists.append(item) }
        do {
            try JSONEncoder().encode(updated).write(to: indexURL, options: .atomic)
            catalog = updated
            if let id, list == id { show(id) }
            return true
        } catch { return false }
    }
    private func addSong(_ song: Song, to id: Int) {
        guard catalog.lists.indices.contains(id), let file = song.file else { return }
        var item = catalog.lists[id]
        guard !item.songs.contains(where: { $0.file == file }) else { return }
        item.songs.append(song)
        if !savePlaylist(item, replacing: id) { player.error = L("Не удалось сохранить плейлист", "Could not save playlist") }
    }
    private func receive(_ urls: [URL]) {
        guard !failed else { return }
        pending.enqueue(urls)
        let batch = pending.take(whenReady: !busy && !backupOpen)
        guard !batch.isEmpty else { return }
        if let file = batch.first(where: { $0.pathExtension.lowercased() == "wavecopy" }) {
            pending.enqueue(batch.filter { $0 != file })
            backupFile = file
            backupOpen = true
            return
        }
        progress = ""
        busy = true
        let dest = indexURL, original = catalog, phoneVorbis = player.phone
        DispatchQueue.global(qos: .userInitiated).async {
            defer {
                for file in batch where file.deletingLastPathComponent().standardizedFileURL == PCTransport.staging.standardizedFileURL {
                    try? FileManager.default.removeItem(at: file)
                }
            }
            var updated = original
            let count: Int?
            let lowSpace: Bool
            do {
                count = try updated.importBatch(batch, folder: Player.folder, destination: dest, phoneVorbis: phoneVorbis) { value in
                    DispatchQueue.main.async { progress = value }
                }
                lowSpace = false
            } catch {
                switch error {
                case Catalog.Problem.lowSpace, CocoaError.fileWriteOutOfSpace: lowSpace = true
                default: lowSpace = false
                }
                count = nil
                updated = (try? JSONDecoder().decode(Catalog.self, from: Data(contentsOf: dest))) ?? original
            }
            let value = updated, index = RoomLibrary(updated.music)
            let importedLikes = value.matchedDesktopLikes()
            DispatchQueue.main.async {
                catalog = value
                favorites.mergeDesktop(importedLikes)
                room.library = index
                player.refreshArt()
                show(value.lists.count > original.lists.count ? value.lists.count-1 : list)
                busy = false
                guard let count else {
                    player.error = lowSpace
                        ? L("Импорт остановлен. Освободи место и выбери карты снова.", "Import stopped. Free up space and select the maps again.")
                        : L("Ошибка сохранения библиотеки", "Could not save your library")
                    return
                }
                if count > 0 {
                    player.error = L("Пропущено · {n}. Проверь доступ к папке, формат карт и аудио.", "Skipped · {n}. Check folder access, beatmap and audio formats.")
                        .replacingOccurrences(of: "{n}", with: String(count))
                }
            }
        }
    }

    @ViewBuilder private func heart(_ song: Song?, compact: Bool = false) -> some View {
        if let song, song.phonePreview, let item = cached.first(where: { $0.file == song.file }) {
            Button { savePreview(item) } label: { WaveGlyph("import",19).frame(width: 42,height: 44) }
                .buttonStyle(.borderless).accessibilityLabel(L("Сохранить из кэша","Save from cache"))
                .disabled(busy || failed || downloading != nil)
        } else if let file = song?.file {
            let liked = favorites.files.contains(file)
            Button {
                favorites.toggle(file)
                if let song { pc.setFavorite(song,liked:!liked) }
                if list == -2 {
                    let filter = query
                    show(-2)
                    query = filter
                }
            } label: {
                WaveGlyph(liked ? "liked" : "heart",compact ? 19 : 27)
                    .foregroundStyle(liked ? pink : Color.secondary)
                    .frame(width: compact ? 42 : 44, height: 44).contentShape(Rectangle())
            }.buttonStyle(.borderless)
            .accessibilityLabel(liked ? L("Убрать из избранного", "Remove from favorites") : L("В избранное", "Add to favorites"))
        }
    }

    @AppStorage("libraryIsland") private var islandStyle = 4
    private var islandOptions: some View {
        VStack(spacing: 10) {
            Text(L("Капсула в библиотеке","Library island")).font(WaveDesign.font(16,720))
            if player.phone && islandStyle == 5 {
                PhoneIsland(player: player,pc: pc,image: remoteCover ?? player.artwork ?? fallbackCover("Vinyl"),demo: true)
            } else if islandStyle == 4 { miniLabel(player.current?.title ?? "osu!wave", player.current?.artist ?? "Vinyl", player.artwork ?? fallbackCover("Vinyl")) } else {
            WaveIsland(title: player.current?.title ?? "osu!wave",artist: player.current?.artist ?? "Vinyl",
                       image: player.artwork ?? fallbackCover("Vinyl"),style: islandStyle,
                       playing: player.playing,position: { player.elapsed },duration: player.length).frame(width: 190)
            }
            let names = [L("Волна","Wave"),L("Графит","Graphite"),L("Трек и артист","Track and artist"),L("Обложка","Cover"),L("Мини-плеер","Mini player")] + (player.phone ? [L("Островок","Island")] : [])
            LazyVGrid(columns: [GridItem(.flexible()),GridItem(.flexible())], spacing: 8) {
                ForEach(names.indices, id: \.self) { i in
                    Button { islandStyle = i } label: {
                        Text(names[i]).font(WaveDesign.font(13,700)).foregroundStyle(.white)
                            .frame(maxWidth: .infinity,minHeight: 44)
                            .background(WaveGraphite(selected: islandStyle == i))
                    }.buttonStyle(.plain).accessibilityAddTraits(islandStyle == i ? .isSelected : [])
                }
            }
            if player.phone && islandStyle == 5 { PhoneIslandOptions() }
        }
    }

    @AppStorage("originalCover") private var originalCover = false
    @AppStorage("autoBG") private var autoBG = true
    @State private var fetchingBG = false
    @State private var bgFailed = false

    @MainActor private func fetchBackground(manual: Bool) async {
        guard !fetchingBG, let song = player.current, let file = song.file,
              let set = song.setId, set > 0, let map = song.mapId, map > 0,
              let link = pc.link, link.localBackgrounds, let list = pc.library,
              list.backgrounds == true, let version = list.version else { return }
        let audio = Player.folder.appendingPathComponent(file)
        fetchingBG = true
        bgFailed = false
        defer { fetchingBG = false }
        let id = await Task.detached(priority: .utility) { () -> Int? in
            guard FileManager.default.fileExists(atPath: audio.path), Art.background(for: audio) == nil,
                  let free = try? audio.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity,
                  free > 48 << 20 else { return nil }
            return list.songs.first { $0.setId == set && ($0.mapId == map || $0.maps?.contains(map) == true) }?.id
        }.value
        guard let id, !Task.isCancelled, link === pc.link, player.current?.file == file,
              let data = try? await link.read("/background/\(version)/\(id)", limit: 12 << 20),
              !Task.isCancelled, link === pc.link, manual || autoBG else { bgFailed = manual; return }
        let ok = await Task.detached(priority: .utility) {
            (try? Art.installBackground(data, for: audio)) == true
        }.value
        if ok && player.current?.file == file { player.refreshArt() }
        bgFailed = manual && !ok
    }
    @AppStorage("vinylStyle") private var vinyl = false
    @AppStorage("desktopStyle") private var desktop = WaveDesign.initialDesktop
    private var style: Binding<String> {
        Binding(get: { desktop ? "Desktop" : (vinyl ? "Vinyl" : "Classic") }, set: {
            desktop = $0 == "Desktop"
            vinyl = $0 == "Vinyl"
        })
    }
    @AppStorage("skipWelcome") private var skipWelcome = false
    @Environment(\.openURL) private var browser
    @State private var preferences = false
    @State private var previewIntro = false
    @State private var loginFromIntro = false

    @State private var sampleDownloads = false
    private var needsIntro: Bool {
        !busy && !failed && room.wire == nil && (previewIntro || (!skipWelcome && catalog.music.isEmpty && cached.isEmpty && pc.saved?.allowed != true))
    }
    private func scanCode() {
        pc.scanOnOpen = true
        pc.open = true
    }
    private var intro: some View {
        WelcomeScreen(paired: pc.saved?.allowed == true, account: room.profile == nil ? L("Войти через osu!", "Sign in with osu!") : PCText.cloud_music,
                      login: {
                          if room.profile != nil { pc.open = true }
                          else if !room.busy {
                              loginFromIntro = true
                              Task {
                                  await room.login()
                                  if room.profile == nil { loginFromIntro = false }
                              }
                          }
                      }, files: { previewIntro = false; picker = true }, scan: scanCode, skip: {
                          if !previewIntro { skipWelcome = true }
                          previewIntro = false
                      })
    }
    @State private var showSearch = false
    @State private var backupOpen = false
    @State private var backupFile: URL?
    @State private var settingsQuery = ""
    @State private var preferenceDetail: Int?
    @AppStorage("introStyle") private var introStyle = 0
    @AppStorage("waveAnalysis") private var analyze = true
    private var capacity: String {
        guard let bytes = try? Player.folder.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity else { return "" }
        return ByteCountFormatter.string(fromByteCount: Int64(bytes),countStyle: .file) + " " + PCText.free.lowercased()
    }
    private func matchesSetting(_ label: String) -> Bool {
        !showSearch || settingsQuery.isEmpty || label.localizedCaseInsensitiveContains(settingsQuery)
    }
    @ViewBuilder private func option(_ title: String, _ icon: String, _ value: String = "", _ action: @escaping () -> Void) -> some View {
        if matchesSetting(title) {
            Button(action: action) { WaveSetting(title: title, icon: icon, value: value) }
                .overlay(alignment: .bottom) { Divider().padding(.horizontal,15) }
        }
    }
    @State private var openWallpaper = false
    private var preferenceSheet: some View {
        VStack(spacing: 20) {
            switch preferenceDetail {
            case 0:
                Text(L("Звук и хитсаунды", "Sound and hitsounds"))
                Text(L("Микшер", "Mixer") + " · " + String(Int(player.gain*100)) + "%")
                Slider(value: $player.gain,in: 0...1)
            case 1:
                Text(L("Оформление", "Appearance"))
                HStack(spacing: 8) {
                    ForEach(["Desktop","Classic","Vinyl"], id: \.self) { name in
                        Button { style.wrappedValue = name } label: {
                            ThemeSample(name: name, selected: style.wrappedValue == name,
                                        wallpaper: wallpaper.image, art: player.artwork ?? remoteCover, songs: catalog.music)
                        }.buttonStyle(.plain)
                    }
                }.frame(maxWidth: 610)
                PlayerAppearancePanel()
                islandOptions
                Text(L("Обложка", "Cover"))
                Picker(L("Обложка", "Cover"), selection: $originalCover) {
                    Text(L("Квадрат", "Square")).tag(false)
                    Text(L("Оригинал", "Original")).tag(true)
                }.pickerStyle(.segmented).frame(maxWidth: 610)
                Toggle(L("Автоматически получать фоны с ПК", "Automatically get backgrounds from PC"), isOn: $autoBG)
                if !autoBG {
                    Button(L("Получить с ПК фон текущего трека", "Get current track background from PC")) {
                        Task { await fetchBackground(manual: true) }
                    }.disabled(fetchingBG || player.current?.file == nil || player.originalBG != nil ||
                               pc.library?.backgrounds != true || pc.link?.localBackgrounds != true ||
                               (player.current?.mapId ?? 0) <= 0 || (player.current?.setId ?? 0) <= 0)
                    if fetchingBG { ProgressView() }
                    if bgFailed { Text(PCText.failed).font(.footnote) }
                }
                if vinyl {
                    Picker("Vinyl",selection: $introStyle) {
                        Text("Vinyl").tag(0); Text("Outline").tag(1); Text("Soft").tag(2)
                    }.pickerStyle(.segmented)
                } else if !desktop {
                    Button { openWallpaper = true; preferenceDetail = nil } label: { Label(L("Свои обои", "Custom wallpaper"), systemImage: "photo.on.rectangle") }.accessibilityHint(L("Обои", "Wallpaper"))
                }
                Button(L("Стартовый экран", "Start screen")) { preferenceDetail = nil; preferences = false; previewIntro = true }
                    .disabled(busy || failed || room.wire != nil)
            case 2:
                Text(L("Хранилище", "Storage"))
                Text(capacity)
                Text(L("Все треки", "All tracks") + " · " + String(catalog.music.count))
            default:
                Text(L("Производительность", "Performance"))
                Toggle(L("Анализ аудио", "Audio analysis"),isOn: $analyze)
            }
        }.font(WaveDesign.font(15,685)).padding()
    }
    @State private var profileOpen = false
    @State private var profileStyle = MobileProfileStyle()
    @State private var editProfileStyle = false
    @State private var showRecap = false
    private var settingsPanel: some View {
        VStack(spacing: 0) {
            HStack {
                Button { preferences = false; showSearch = false } label: { WaveGlyph("left",23).frame(width: 44,height: 44) }.foregroundStyle(pink)
                Spacer()
                Text(L("Настройки", "Settings")).font(WaveDesign.font(19,700)).tracking(-0.7)
                Spacer()
                Button { showSearch.toggle(); settingsQuery = "" } label: { WaveGlyph("search").frame(width: 44,height: 44) }.foregroundStyle(WaveDesign.muted)
            }.frame(height: 54).padding(.horizontal,10)
            if showSearch { WaveSearch(query: $settingsQuery).padding(.horizontal,21) }
            ScrollView {
                VStack(spacing: 16) {
                    Button(action: account) {
                        HStack(spacing: 12) {
                            avatar(47).overlay {
                                if profileStyle.supporter { MobileProfileStyle.image(profileStyle.frame).frame(width:64,height:64) }
                            }
                            VStack(alignment: .leading,spacing: 0) {
                                Text(room.profile?.username ?? L("Войти через osu!", "Sign in with osu!")).font(WaveDesign.font(19,700)).tracking(-0.7)
                                    .foregroundStyle(profileStyle.color)
                                    .shadow(color:profileStyle.glow == "off" ? .clear : profileStyle.color.opacity(0.65),radius:4)
                                if profileStyle.supporter { Text("♥  osu!wave Supporter").font(WaveDesign.font(12,700)).foregroundStyle(pink) }
                                else { Text(L("Профиль osu!", "osu! profile")).font(WaveDesign.font(12)).foregroundStyle(WaveDesign.muted) }
                            }
                            Spacer()
                            WaveGlyph("right",16).foregroundStyle(WaveDesign.muted)
                        }.padding(15).background(WaveGraphite(radius: 17,panel: true))
                    }.disabled(room.wire != nil || busy || failed)
                    .task(id: room.profile?.id) {
                        profileStyle = MobileProfileStyle()
                        guard let owner = room.profile?.id,
                              let style = await MobileProfileStyle.request(owner:owner),
                              room.profile?.id == owner, !Task.isCancelled else { return }
                        profileStyle = style
                    }
                    if profileStyle.supporter, let id = room.profile?.id {
                        option(L("Оформление профиля","Profile style"),"palette",profileStyle.frame.capitalized) {
                            editProfileStyle = true
                        }.sheet(isPresented:$editProfileStyle) {
                            ProfileStyleSheet(owner:id,username:room.profile?.username ?? "osu!",selection:profileStyle) { saved in
                                if room.profile?.id == id { profileStyle = saved }
                            }
                        }
                    }
                    WaveGroup(title: L("Подключения", "Connections")) {
                        option("osu!wave Wrapped","playlists",L("Локально","On device")) {
                            player.recap.tick(player.playing && !player.following && player.connectCommand == nil,speed:player.speed,account:room.profile?.id ?? 0)
                            showRecap = true
                        }.sheet(isPresented:$showRecap) { RecapPage(owner:room.profile?.id ?? 0) }
                        option("osu!wave Connect","phone",pc.saved?.allowed == true ? L("Подключено", "Connected") : "") { pc.open = true }
                            .disabled(room.wire != nil || busy || failed)
                        option(L("Комната", "Room"),"headphones") { room.open = true }
                    }
                    WaveGroup(title: L("Плеер", "Player")) {
                        option(L("Библиотека и импорт", "Library and import"),"library") { picker = true }.disabled(busy || failed)
                        option(L("Звук и хитсаунды", "Sound and hitsounds"),"sliders") { preferenceDetail = 0 }
                        option(L("Оформление", "Appearance"),"palette") { preferenceDetail = 1 }
                        option(L("Резервная копия", "Library backup"),"folder") { backupOpen = true }.disabled(busy || failed)
                        option(L("Хранилище", "Storage"),"drive",capacity) { preferenceDetail = 2 }
                        option(L("Производительность", "Performance"),"bars") { preferenceDetail = 3 }
                    }
                    WaveGroup(title: L("Приложение", "Application")) {
                        option(L("Поддержать автора", "Support the creator"),"heart") {
                            let lang = WaveLanguage.current
                            let prefix = ["ru","ja"].contains(lang) ? lang+"/" : ""
                            if let url = URL(string:"https://tohrumeow.github.io/osu-wave/"+prefix+"support/") { browser(url) }
                        }
                        if matchesSetting(L("Язык", "Language")) {
                            Menu {
                                Picker(L("Язык", "Language"), selection: $language) {
                                    Text(L("Как в системе", "System")).tag(WaveLanguage.initial)
                                    ForEach(WaveLanguage.options, id: \.0) { item in Text(verbatim: item.1).tag(item.0) }
                                }
                            } label: {
                                WaveSetting(title: L("Язык", "Language"), icon: "globe",
                                            value: language == WaveLanguage.initial ? L("Как в системе", "System") :
                                                (WaveLanguage.options.first { $0.0 == WaveLanguage.current }?.1 ?? ""))
                            }
                        }
                        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
                        let displayVersion = version.hasSuffix(".0") && version.split(separator: ".").count == 3 ? String(version.dropLast(2)) : version
                        #if TESTFLIGHT_INTERNAL || SIDELOAD_PREVIEW
                        HStack {
                            #if SIDELOAD_PREVIEW
                            Text("SideStore · Sideloadly")
                            #else
                            Text("TestFlight")
                            #endif
                            Spacer()
                            Text(displayVersion)
                        }.padding(.horizontal,16).frame(minHeight: 50)
                        #else
                        option(L("Обновления", "Updates"),"refresh",displayVersion) {
                            if let url = URL(string: "https://github.com/tohrumeow/osu-wave/releases") { browser(url) }
                        }
                        #endif
                        option(L("Помощь и о приложении", "Help and about"),"help") { guide = true }
                    }
                }.padding(.horizontal,21).padding(.vertical,10)
            }.scrollIndicators(.hidden)
        }.buttonStyle(.plain).foregroundStyle(.white)
    }

    @State private var order = 0
    @State private var filterOpen = false
    @State private var onlyLikes = false
    private func avatar(_ edge: CGFloat) -> some View {
        ZStack {
            Circle().fill(.white.opacity(0.06))
            WaveGlyph("user",edge*0.52)
            if let id = room.profile?.id {
                AsyncImage(url: URL(string: "https://a.ppy.sh/\(id)")) { image in
                    image.resizable().scaledToFill()
                } placeholder: { Color.clear }
            }
        }.frame(width: edge, height: edge).clipShape(Circle())
    }
    private func account() {
        if room.profile != nil { profileOpen = true }
        else if !room.busy { Task { await room.login() } }
    }
    private func sidebar(tablet: Bool = false, compact: Bool = false) -> some View {
        VStack(spacing: 8) {
            HStack(spacing: tablet ? 6 : 1) {
                ViewThatFits(in: .horizontal) {
                    if player.phone && !tablet {
                        HStack(spacing: 6) {
                            WaveDesign.graphic("wave_logo").resizable().frame(width: 42,height: 42)
                            Text("osu!wave").font(WaveDesign.font(31,800)).tracking(-1.3)
                        }.fixedSize()
                    }
                    WaveBrand(large: !tablet || !compact).fixedSize()
                    if !tablet {
                        WaveBrand().fixedSize()
                        HStack(spacing: 4) {
                            WaveDesign.graphic("wave_logo").resizable().frame(width: 34, height: 34)
                            Text("osu!wave").font(WaveDesign.font(22,800)).tracking(-1)
                        }.fixedSize()
                    }
                    HStack(spacing: 6) {
                        WaveDesign.graphic("wave_logo").resizable().frame(width: 28, height: 28)
                        Text("osu!wave").font(WaveDesign.font(19,800)).tracking(-0.9)
                    }.fixedSize()
                    HStack(spacing: 3) {
                        WaveDesign.graphic("wave_logo").resizable().frame(width: 26, height: 26)
                        Text("osu!wave").font(WaveDesign.font(15,800)).tracking(-0.7)
                    }
                }
                if tablet {
                    Divider().frame(height: 19).padding(.leading, 5)
                } else {
                    Spacer(minLength: 0)
                }
                WaveSocialLinks(tablet: tablet)
                if tablet {
                    Button { picker = true } label: { WaveGlyph("folder", 19).frame(width: 44, height: 44) }
                        .accessibilityLabel(L("Импортировать файлы", "Import files"))
                        .disabled(busy || failed).foregroundStyle(WaveDesign.copy)
                    Button { pc.open = true } label: {
                        HStack(spacing: 7) { WaveGlyph("phone", 18); Text("Connect").font(WaveDesign.font(14, 730))
                            if pc.library != nil { Circle().fill(Color.mint).frame(width:7,height:7).accessibilityLabel(L("Подключено","Connected")) }
                        }
                            .frame(height: 36).padding(.horizontal, 12)
                            .background(WaveGraphite(radius: 8))
                            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(pink.opacity(0.33)))
                    }.disabled(room.wire != nil || busy || failed)
                }
                if tablet { Spacer(minLength: 4); WinterShortcuts(compact:compact) }
                Button { room.open = true } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "headphones").font(.system(size: 18))
                        if tablet && !compact { Text(L("Комната", "Room")) }
                    }.frame(minWidth: 42, minHeight: 44).foregroundStyle(room.wire == nil ? WaveDesign.copy : pink)
                }.accessibilityLabel(L("Комната", "Room")).accessibilityIdentifier("room.open")
                if tablet {
                    Button { preferences = true } label: {
                        HStack(spacing: 7) {
                            WaveGlyph("gear", 18)
                            Text(L("Настройки", "Settings")).foregroundStyle(.white)
                        }.padding(.horizontal, 10).frame(height: 35)
                            .background(WaveGraphite(radius: 6))
                            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(pink.opacity(0.25)))
                    }
                    Button { preferenceDetail = 1 } label: {
                        HStack(spacing: 7) {
                            WaveGlyph("palette", 18)
                            if !compact { Text(L("Оформление", "Appearance")) }
                        }.foregroundStyle(WaveDesign.copy).padding(.horizontal, 6).frame(height: 44)
                    }.accessibilityLabel(L("Оформление", "Appearance")).accessibilityIdentifier("themes.open")
                } else {
                    Button { preferences = true } label: {
                        WaveGlyph("gear").frame(width: 44, height: 44).background(WaveGraphite())
                    }.foregroundStyle(.white).accessibilityLabel(L("Настройки", "Settings"))
                }
                Button(action: account) {
                    HStack(spacing: 7) {
                        if tablet && !compact, let name = room.profile?.username {
                            Text(name).font(WaveDesign.font(13, 650)).lineLimit(1).foregroundStyle(.white).frame(maxWidth: 94)
                        }
                        avatar(tablet ? 31 : 36)
                    }
                }
                .frame(minWidth: 44, minHeight: 44)
                .accessibilityLabel(room.profile?.username ?? L("Войти через osu!", "Sign in with osu!"))
                .disabled(busy || failed)
            }.font(WaveDesign.font(13, 670)).lineLimit(1).minimumScaleFactor(0.75).frame(height: tablet ? 52 : 54)
            #if !TESTFLIGHT_INTERNAL && !SIDELOAD_PREVIEW
            UpdateBanner()
            #elseif DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.arguments.contains("--preview-update") { UpdateBanner() }
            #endif
            if let wire = room.wire {
                Button { room.open = true } label: {
                    HStack(spacing: 8) {
                        Circle().fill(room.phase == .live ? pink : Color.secondary).frame(width: 7, height: 7)
                        Image(systemName: "headphones")
                        Text(room.phase == .live ? L("Слушаем вместе", "Listening together") : L("Комната", "Room")).bold()
                        if tablet { Text(room.phase == .live ? "2/2" : "1/2").monospacedDigit() }
                        if room.phase == .request { Text(L("Впустить?", "Admit?")) }
                        else if room.missing { Text(L("Нет карты", "Missing map")) }
                        else if let other = wire.other { Text(verbatim: other.username).foregroundStyle(.secondary) }
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption)
                    }.font(.subheadline).lineLimit(1).padding(.horizontal, 12).frame(height: 40)
                        .background(WaveGraphite(radius: tablet ? 0 : 12,panel: true))
                }
            }
        }
    }
    private func library(split: Bool = false) -> some View {
        let missing = list < 0 ? 0 : rows.filter { $0.file == nil && remoteRows[$0] == nil }.count
        let matches = query.isEmpty ? rows : rows.filter { ($0.artist + " " + $0.title).localizedCaseInsensitiveContains(query) }
        let filtered = missingOnly ? matches.filter { $0.file == nil && remoteRows[$0] == nil } : matches
        var visible = onlyLikes ? filtered.filter { favorites.files.contains($0.file ?? $0.pcKey) } : filtered
        if mode != 0 && list < 0 {
            visible = visible.filter { row in
                let mask = row.file.flatMap { modeBits[$0] } ?? (row.phonePreview ? row.modes : nil) ?? remoteRows[row]?.modes ?? mirrors[row]?.modes ?? 0
                return mask & mode != 0
            }
        }
        if order == 1 { visible.sort { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending } }
        if order == 2 { visible.sort { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedDescending } }
        return VStack(spacing: 0) {
            Menu {
                Button(L("Все треки", "All tracks")) { order = 0 }
                Button("A → Z") { order = 1 }
                Button("Z → A") { order = 2 }
            } label: {
                HStack {
                    Text(list < 0 ? L("Библиотека", "Library") : catalog.lists[list].displayName)
                        .font(WaveDesign.font(28,700)).tracking(-1.12).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer()
                    WaveGlyph("sort").foregroundStyle(WaveDesign.muted)
                }.frame(minHeight: 33)
            }
            if pc.saved?.allowed == true {
                HStack(spacing: 6) {
                    Circle().fill(offlineIndexKey.isEmpty ? Color(red: 0.5,green: 0.89,blue: 0.7) : WaveDesign.muted).frame(width: 6,height: 6)
                    Text(offlineIndexKey.isEmpty ? L("Подключено через osu!wave Connect", "Paired with osu!wave Connect") : PCText.cloud_music)
                }.font(WaveDesign.font(12,620)).foregroundStyle(WaveDesign.copy)
                    .frame(maxWidth: .infinity,minHeight: 17,alignment: .leading).padding(.top,6)
            }
            HStack(spacing: 6) {
                WaveSearch(query: $query,options: { filterOpen = true })
                if player.phone {
                    DiscordLink()
                    Button { browseMaps() } label: { Image(systemName: "globe").frame(width: 44,height: 44).background(WaveGraphite()) }
                        .accessibilityLabel(L("Скачать карты с osu!","Download osu! maps")).disabled(busy || failed)
                }
            }.padding(.top,player.phone ? 8 : 15).padding(.bottom,9)
                .confirmationDialog(L("Все треки", "All tracks"),isPresented: $filterOpen) {
                    Button(L("Все треки", "All tracks")) { onlyLikes = false }
                    Button(L("Любимые", "Favorites")) { onlyLikes = true }
                }
            if list < 0 {
                ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 0) {
                    libraryTab(L("Все", "All"), -1)
                    Spacer(minLength: 4)
                    libraryTab(L("Любимые", "Favorites"), -2)
                    Spacer(minLength: 4)
                    libraryTab(L("Скачанные", "Downloaded"), -4)
                    Spacer(minLength: 4)
                    if player.phone {
                        libraryTab(L("На ПК","On PC"), -5)
                        libraryTab(L("Кэш","Cache"), -6)
                    }
                    libraryTab(PCText.cloud_top, -3)
                }.fixedSize(horizontal: true, vertical: false) }.padding(.bottom,5)
            }
            if player.phone && list == -5 && pc.library == nil && room.profile != nil {
                Button(action: refreshPhoneLibrary) {
                    HStack {
                        if loadingCloud { ProgressView() } else { Image(systemName: "arrow.clockwise") }
                        Text(PCText.cloud_music)
                    }.font(.footnote).frame(minHeight: 40)
                }.disabled(loadingCloud || busy || failed)
            }
            if player.phone && list == -6 {
                HStack {
                    Text(ByteCountFormatter.string(fromByteCount: Int64(cached.reduce(0) { $0 + $1.bytes }),countStyle: .binary) + " / 512 MiB")
                    Spacer()
                    Button(L("Очистить кэш","Clear cache"),role: .destructive) { clearPreviews = true }
                        .disabled(cached.isEmpty || downloading != nil || busy || room.wire != nil || pc.current != nil)
                }.font(.footnote).padding(.vertical,6)
            }
            if list < 0 && modesOpen { modeButtons }
            if busy || pc.refreshingCatalog || (pc.working && pc.library == nil) {
                HStack(spacing: 10) {
                    ProgressView().tint(pink)
                    Text(busy ? (progress.isEmpty ? L("Читаем библиотеку…", "Reading library…") : progress) : L("Обновляем с ПК…", "Syncing from PC…"))
                        .font(.subheadline).monospacedDigit().lineLimit(1)
                    Spacer()
                }.padding(.vertical,6)
            }
            else if list >= 0 {
                HStack {
                    if missingOnly {
                        Text(L("Нет карты · ", "Missing · ") + String(visible.count))
                    } else {
                        Text(L("Доступно ", "Available ") + String(matches.filter { $0.file != nil || remoteRows[$0] != nil }.count) + " / " + String(matches.count))
                    }
                    Spacer()
                    if missing > 0 {
                        Button(missingOnly ? L("Показать все", "Show all") : L("Нет карты · ", "Missing · ") + String(missing)) {
                            missingOnly.toggle()
                        }
                    }
                }.font(.subheadline).foregroundStyle(.secondary)
            }
            if visible.isEmpty {
                if busy || pc.refreshingCatalog || (pc.working && pc.library == nil) { Spacer() }
                else if player.phone && list == -6 && rows.isEmpty {
                    Spacer()
                    Text(L("Кэш пуст","Cache is empty")).foregroundStyle(.secondary)
                    Spacer()
                }
                else if mode != 0 { Spacer(); Text(L("Нет карт этого режима", "No maps in this mode")).foregroundStyle(.secondary); Spacer() }
                else if catalog.music.isEmpty && list == -1 && query.isEmpty && !busy && !failed {
                    ScrollView {
                        VStack(spacing: 12) {
                            if pc.saved?.allowed != true { Button(PCText.qr, action: scanCode).buttonStyle(.bordered) }
                            if pc.saved?.allowed != true { Text(PCText.guide + " " + PCText.hint).font(.footnote) }
                            if RestoreList.exists && PairedPC.read()?.allowed == true {
                                Button(PCText.restore) { pc.open = true }
                            }
                            Button(room.profile == nil ? L("Войти через osu!", "Sign in with osu!") : PCText.cloud_music) { pc.open = true }
                            Button(PCText.cloud_zip + " · .osz / .zip") { picker = true }
                            Text(PCText.cloud_terms).font(.caption).foregroundStyle(.secondary)
                        }.multilineTextAlignment(.center).padding()
                    }.disabled(room.wire != nil)
                } else {
                Spacer()
                Text(!rows.isEmpty ? L("Нет совпадений", "No results") : list == -2 ? L("Нажми ♡ рядом с треком или в плеере", "Tap ♡ next to a track or in the player") : PCText.empty)
                    .multilineTextAlignment(.center).foregroundStyle(.secondary)
                Spacer()
                }
            } else {
                List(visible.indices, id: \.self) { i in
                    let song = visible[i]
                    let remote = remoteRows[song]
                    let mirror = mirrors[song]
                    let active = remote.map { $0.id == pc.current?.id } ?? (pc.current == nil && song.file != nil && song.file == player.current?.file)
                    HStack(spacing: 0) {
                        Button {
                            if player.following { room.pick(remote?.reference ?? song) }
                            else if let remote {
                                pc.stop()
                                pc.play(remote, ms: 0, on: true, local: player)
                            } else if song.file != nil { pc.stop(); player.start(visible, at: i) }
                            else if let mirror {
                                if player.phone && (previewConsent || cached.contains { $0.track.hash == mirror.hash }) { preview(mirror) }
                                else { chosenMirror = mirror }
                            }
                            else if !busy && !failed { picker = true }
                        } label: {
                            HStack(spacing: 12) {
                                SongThumbnail(file: song.file, title: song.title, remote: remote, connection: pc.link)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(song.title).font(WaveDesign.font(15,730)).foregroundStyle(.white)
                                    Text((remote != nil ? L("С ПК", "From PC") + " · " : song.file == nil && mirror == nil ? L("Нет карты · ", "Missing map · ") : "") + song.artist)
                                        .font(WaveDesign.font(12.5,570)).foregroundStyle(WaveDesign.muted)
                                }
                            }.lineLimit(1).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                        }.buttonStyle(.plain)
                        if player.following, room.canQueue, let ref = (remote?.reference ?? song).sharedTrack {
                            Button { room.enqueue(ref); room.open = true } label: {
                                Image(systemName:"text.badge.plus").frame(width:44,height:44)
                            }.accessibilityLabel(L("В очередь комнаты","Add to room queue")).buttonStyle(.borderless)
                        }
                        if let file = song.file { TrackDuration(file: file,known: player.lengths[file]) }
                        if let remote {
                            PCHeart(favorites:$favorites,key:remote.reference.pcKey) { on in
                                pc.setFavorite(remote.reference,liked:on)
                                if list == -2 { let old=query; show(-2); query=old }
                            }
                        }
                        if let remote, player.phone, let set = remote.setId, set > 0 {
                            Menu {
                                Button(L("С ПК", "From PC")) { pc.save([remote],receive: receive) }
                                Button(L("Скачать карты с osu!","Download osu! maps")) { browseMaps(set) }
                            } label: { WaveGlyph("import",19).frame(width: 39,height: 44) }
                                .accessibilityLabel(PCText.saveone).disabled(pc.working || busy || failed)
                        } else if let remote {
                            Button { pc.save([remote], receive: receive) } label: {
                                WaveGlyph("import",19).frame(width: 39,height: 44)
                            }.buttonStyle(.borderless).accessibilityLabel(PCText.save).disabled(pc.working)
                        } else if let mirror {
                            Button { chosenMirror = mirror } label: {
                                if downloading == mirror.id { ProgressView() }
                                else { WaveGlyph("import",19).frame(width:39,height:44) }
                            }.buttonStyle(.borderless).accessibilityLabel(PCText.saveone).disabled(downloading != nil || busy || failed)
                        } else { heart(song, compact: true) }
                        Menu {
                            if song.file != nil && !song.phonePreview {
                                Button(L("В плейлист","Add to playlist")) { playlistSeed = song }.disabled(busy || failed)
                            }
                            Button(split ? L("Воспроизвести", "Play") : L("Открыть плеер", "Open player")) {
                                if !active { pc.stop(); player.start(visible, at: i) }
                                if !split && player.current != nil { expanded = true }
                                else if split && active && !player.playing { player.resume() }
                            }.disabled(song.file == nil || player.following)
                            if player.phone, let set = song.setId, set > 0 {
                                Button(L("Скачать карты с osu!","Download osu! maps")) { browseMaps(set) }.disabled(busy || failed)
                            }
                            Button(L("С ПК", "From PC")) { pc.open = true }.disabled(room.wire != nil || busy || failed)
                        } label: { WaveGlyph("dots",21).foregroundStyle(WaveDesign.muted).frame(width: 29, height: 44) }
                    }.listRowBackground(WaveGraphite(selected: true,radius: 13).opacity(active ? 0.48 : 0)).listRowSeparator(.visible).listRowSeparatorTint(Color.white.opacity(0.14)).listRowInsets(EdgeInsets(top: 7.5, leading: 10, bottom: 7.5, trailing: 6))
                }.listStyle(.plain).scrollContentBackground(.hidden).padding(.horizontal,-10)
            }
        }
    }

    private func miniLabel(_ title: String, _ artist: String, _ image: UIImage?) -> some View {
        HStack(spacing: 10) {
            if let image {
                Image(uiImage: image).resizable().scaledToFill().frame(width: 46,height: 46)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
            }
            VStack(alignment: .leading,spacing: 3) {
                Text(title).font(WaveDesign.font(16,750)).foregroundStyle(.white)
                Text(artist).font(WaveDesign.font(13,500)).foregroundStyle(Color(white: 0.78))
            }.lineLimit(1).frame(maxWidth: .infinity,alignment: .leading)
        }.contentShape(Rectangle())
    }
    private func miniBackground(_ image: UIImage?) -> some View {
        WaveGraphite(radius: 17,panel: true)
            .overlay {
                if islandStyle == 4, let image {
                    GeometryReader { area in
                        Image(uiImage: image).resizable().scaledToFill()
                            .frame(width: area.size.width*0.64,height: area.size.height).clipped()
                            .opacity(0.51).mask(LinearGradient(stops: [.init(color: .clear,location: 0),.init(color: .white.opacity(0.14),location: 0.20),.init(color: .white.opacity(0.77),location: 0.56),.init(color: .white,location: 1)],startPoint: .leading,endPoint: .trailing))
                            .frame(width: area.size.width,alignment: .trailing)
                    }.clipShape(RoundedRectangle(cornerRadius: 16)).padding(1)
                }
            }
    }
    @ViewBuilder private func mini() -> some View {
        if player.phone && islandStyle == 5 {
            PhoneIsland(player: player,pc: pc,image: pc.current == nil ? player.artwork : remoteCover,open: {
                if pc.current == nil { expanded = true } else { remoteExpanded = true }
            },skip: { delta in
                if pc.current != nil { stepRemote(delta) } else if player.canSkip { player.skip(delta) }
            })
        } else if let remote = pc.current {
            HStack(spacing: 4) {
                Button { remoteExpanded = true } label: {
                    if islandStyle == 4 { miniLabel(remote.title,remote.artist,remoteCover ?? fallbackCover(remote.title)) } else {
                    WaveIsland(title: remote.title,artist: remote.artist,image: remoteCover ?? fallbackCover(remote.title),
                               style: islandStyle,playing: pc.playing,position: { pc.playhead },duration: pc.duration)
                    }
                }.accessibilityHint(L("Открыть плеер","Open player"))
                StreamMixerButton(player: player).disabled(pc.meter == nil)
                Button { pc.toggle() } label: {
                    WaveGlyph(pc.playing ? "pause" : "play",17).foregroundStyle(.black)
                        .frame(width: 33,height: 33).background(.white,in: Circle()).frame(width: 44,height: 44)
                }.disabled(pc.control || !pc.ready).accessibilityLabel(pc.playing ? L("Пауза","Pause") : L("Играть","Play"))
                Button { pc.stop() } label: { Image(systemName: "xmark").frame(width: 40,height: 44) }
                    .accessibilityLabel(L("Остановить","Stop"))
            }.buttonStyle(.plain).foregroundStyle(.white).padding(8).background(miniBackground(remoteCover ?? fallbackCover(remote.title)))
        } else if let song = player.current {
            HStack(spacing: 2) {
                Button { expanded = true } label: {
                    if islandStyle == 4 { miniLabel(song.title,song.artist,player.artwork ?? fallbackCover(song.title)) } else {
                    WaveIsland(title: song.title,artist: song.artist,image: player.artwork ?? fallbackCover(song.title),
                               style: islandStyle,playing: player.playing,position: { player.elapsed },duration: player.length)
                    }
                }.buttonStyle(.plain).accessibilityHint(L("Открыть плеер","Open player"))
                heart(song, compact: true)
                Button { player.playing ? player.pause() : player.resume() } label: {
                    WaveGlyph(player.playing ? "pause" : "play",17).foregroundStyle(.black)
                        .frame(width: 33,height: 33).background(.white,in: Circle()).frame(width: 44,height: 44)
                }.accessibilityLabel(player.playing ? L("Пауза","Pause") : L("Играть","Play"))
                Button { player.skip(1) } label: { WaveGlyph("next",20).frame(width: 44,height: 44) }
                    .disabled(!player.canSkip).accessibilityLabel(L("Следующий трек","Next track"))
            }.buttonStyle(.plain).foregroundStyle(.white).padding(8)
                .background(miniBackground(player.artwork ?? fallbackCover(song.title)))
        }
    }

    private var modeButtons: some View {
        let options = [0,1,8,4,2]
        let titles = [L("Все режимы", "All modes"), "osu!", "osu!mania", "osu!catch", "osu!taiko"]
        return HStack(spacing: 6) {
            ForEach(options.indices, id: \.self) { i in
                let chosen = mode == options[i]
                Button { mode = options[i] } label: {
                    LibraryModeGlyph(bit: options[i]).frame(width: 23, height: 23)
                        .foregroundStyle(chosen ? Color.white : WaveDesign.copy)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(WaveGraphite(selected: chosen,radius: 10))
                }.accessibilityLabel(Text(titles[i])).accessibilityAddTraits(chosen ? .isSelected : [])
            }
        }.padding(.bottom,6)
    }
    private func libraryTab(_ name: String, _ id: Int) -> some View {
        Button {
            if id == -1 {
                if list != -1 { let search = query; show(id); query = search; modesOpen = true }
                else { modesOpen.toggle() }
            } else { show(id) }
        } label: {
            HStack(spacing: 6) {
                if id == -2 { WaveGlyph("heart",15) }
                if id == -1 && mode != 0 { LibraryModeGlyph(bit: mode).frame(width: 16, height: 16) }
                Text(name).font(WaveDesign.font(13,720)).lineLimit(1).minimumScaleFactor(0.72)
                if id == -1 { Image(systemName: modesOpen ? "chevron.up" : "chevron.down").font(.caption2) }
            }
                .foregroundStyle(list == id ? Color.white : WaveDesign.muted).padding(.horizontal,8).frame(minHeight: 40)
                .background(WaveGraphite(selected: list == id,radius: 10))
        }
    }
    private func navItem(_ title: String, _ icon: String, _ selected: Bool = false, horizontal: Bool) -> some View {
        let layout = horizontal ? AnyLayout(HStackLayout(spacing: 6)) : AnyLayout(VStackLayout(spacing: 6))
        return layout {
            WaveGlyph(icon, horizontal ? 16 : 21)
            Text(title).font(WaveDesign.font(horizontal ? 13 : 11, 700)).lineLimit(1).minimumScaleFactor(0.7)
        }.foregroundStyle(selected ? pink : WaveDesign.muted).frame(maxWidth: .infinity, minHeight: horizontal ? 50 : 58)
            .overlay(alignment: .bottom) {
                if horizontal && selected { pink.frame(height: 2) }
            }
    }
    private func navigation(horizontal: Bool = false) -> some View {
        HStack(spacing: 0) {
            Button { show(-1) } label: { navItem(L("Библиотека", "Library"), "library", list < 0, horizontal: horizontal) }
            Button { gallery = true } label: { navItem(L("Плейлисты", "Playlists"), "playlists", list >= 0, horizontal: horizontal) }
            Button { pc.open = true } label: { navItem(L("С ПК", "From PC"), "pc", horizontal: horizontal) }
                .disabled(room.wire != nil || busy || failed)
        }
    }

    private func pcControls(_ song: PCSong) -> some View {
        HStack(spacing: 4) {
            Button { remoteExpanded = true } label: {
                Jacket(image: remoteCover,edge:44)
            }.buttonStyle(.plain).accessibilityLabel(L("Открыть плеер", "Open player"))
            VStack(alignment: .leading, spacing: 2) {
                Text(song.title).font(WaveDesign.font(15,740))
                Text(song.artist).font(.caption).foregroundStyle(.secondary)
                if pc.duration > 0 {
                    Slider(value: Binding(get: { min(pc.duration,pc.seconds) }, set: pc.seek), in: 0...max(1,pc.duration))
                        .disabled(pc.control)
                }
            }.lineLimit(1).frame(maxWidth: .infinity,alignment: .leading)
            StreamMixerButton(player: player).disabled(pc.meter == nil)
            Button { pc.toggle() } label: { WaveGlyph(pc.playing ? "pause" : "play").frame(width:44,height:44) }.disabled(pc.control || !pc.ready)
            Button { pc.stop() } label: { Image(systemName:"xmark").frame(width:34,height:44) }
        }.padding(10).background(WaveGraphite(radius: 16,panel: true))
    }

    private func stepRemote(_ offset: Int) {
        guard !pc.control, let song = pc.current else { return }
        let queue = rows.compactMap { remoteRows[$0] }
        guard !queue.isEmpty, let i = queue.firstIndex(where: { $0.id == song.id }) else { return }
        pc.play(queue[(i + offset + queue.count) % queue.count], ms: 0, on: true, local: player)
    }
    @ViewBuilder private var streamTheater: some View {
        if let song = pc.current {
            GeometryReader { geo in
                ScrollView {
                    TrackTheater(size: geo.size, title: song.title, artist: song.artist, image: remoteCover,
                                 playing: pc.playing, canSkip: remoteRows.count > 1 && remoteRows.values.contains { $0.id == song.id },
                                 locked: pc.control || !pc.ready, duration: pc.duration, position: { pc.playhead },
                                 seek: pc.seek, skip: stepRemote, toggle: pc.toggle, mixer: pc.meter == nil ? nil : player) {
                        StreamSpectrum(pc: pc)
                    }.frame(height: max(456,geo.size.height))
                }
            }.tint(pink)
        }
    }

    private var playerLayout: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= 760 && geo.size.height >= 510
            ZStack {
                if desktop { VinylSurface(name: "pc_paper") }
                else if vinyl || wallpaper.image == nil || preferences { VinylSurface(name: vinyl ? "vinyl_paper" : "classic_paper") }
                else { wallpaper.backdrop(geo.size).ignoresSafeArea() }
                if preferences { settingsPanel.frame(maxWidth: 680) }
                else if needsIntro { intro }
                else if sampleDownloads { NavigationStack { RestoreView(index: Catalog.Index(catalog.music), receive: receive, cloud: true) } }
                else if wide {
                    VStack(spacing: 0) {
                        sidebar(tablet: true, compact: geo.size.width < 1090).padding(.horizontal,22)
                            .overlay(alignment: .bottom) { Color.white.opacity(0.086).frame(height: 1) }
                        HStack(spacing: 0) {
                            ZStack {
                                if desktop || vinyl || wallpaper.image == nil {
                                    VinylSurface(name: desktop ? (geo.size.height > geo.size.width ? "pc_mobile" : "pc_stage") : vinyl ? "vinyl_hero" : "classic_hero")
                                }
                                if let remote = pc.current {
                                    VStack(spacing: 24) {
                                        Sleeve(image: remoteCover ?? fallbackCover(remote.title), edge: min(geo.size.width*0.25,geo.size.height*0.48))
                                        TimelineView(.periodic(from: .now, by: 0.25)) { _ in
                                            WaveBars(peaks: remotePeaks, position: pc.playhead, duration: pc.duration, spectrum: false)
                                        }.frame(height: 40)
                                        pcControls(remote)
                                    }.padding(26)
                                } else if player.current != nil {
                                    NowPlaying(player: player, embedded: true, enlarge: { expanded = true }, heart: { heart(player.current) })
                                } else {
                                    Button {
                                        if let i = rows.firstIndex(where: { $0.file != nil }) { player.start(rows,at:i) }
                                        else if let first = pc.library?.songs.first { pc.play(first,ms:0,on:true,local:player) }
                                        else { picker = true }
                                    } label: {
                                        VStack(spacing: 28) {
                                            Sleeve(image: fallbackCover(rows.first?.title ?? ""), edge: geo.size.width * 0.29)
                                            Image(systemName:"play.circle.fill").font(.system(size: 54))
                                        }
                                    }.buttonStyle(.plain)
                                }
                            }.frame(width: geo.size.width * 0.52)
                            VStack(spacing: 12) {
                                navigation(horizontal: geo.size.width >= 930)
                                Divider()
                                library(split: true)
                            }.padding(.horizontal,18).padding(.top,8)
                                .overlay(alignment: .leading) { Color.white.opacity(0.086).frame(width: 1) }
                        }
                    }
                } else if geo.size.width > geo.size.height && geo.size.width >= 540 {
                    HStack(spacing: 18) {
                        ScrollView {
                            VStack(spacing: 12) {
                                sidebar()
                                navigation()
                                if player.current != nil || pc.current != nil { mini() }
                            }
                        }.frame(width: min(300,geo.size.width*0.43))
                        library()
                    }.padding(.horizontal,14)
                } else {
                    VStack(spacing: 0) {
                        sidebar().padding(.horizontal,geo.size.width < 370 ? -6 : -11).padding(.bottom,player.phone ? 4 : 12)
                        library()
                        if player.current != nil || pc.current != nil { mini().padding(.horizontal,-7) }
                        navigation().padding(.top,geo.size.height < 630 ? 2 : 12)
                    }.padding(.horizontal,geo.size.width < 370 ? 14 : 21).padding(.bottom,max(0,16-geo.safeAreaInsets.bottom))
                }
            }
        }.tint(pink)
        .overlay { WinterLayer(visible:!room.open && !pc.open && !gallery) }
        .environment(\.locale, Locale(identifier: WaveLanguage.resolve(language, preferred: Locale.preferredLanguages)))
    }

    private var libraryPresentation: some View {
        playerLayout
        .sheet(isPresented: Binding(get: { playlistSeed != nil }, set: { if !$0 { playlistSeed = nil } })) {
            if let song = playlistSeed {
                AddToList(song:song,lists:catalog.lists,music:catalog.music,append:addSong,save:{ savePlaylist($0) })
            }
        }
        .fullScreenCover(isPresented:$profileOpen) {
            if let user = room.profile {
                MobileAccount(player:player,room:room,pc:pc,user:user,music:catalog.music)
                    .tint(WaveDesign.accent)
            }
        }
        .fullScreenCover(isPresented: $gallery, onDismiss: {
            if importingFromGallery { importingFromGallery = false; picker = true }
        }) {
            PlaylistGallery(pc:pc,player:player,lists: catalog.lists, index: Catalog.Index(catalog.music), current: list,
                            select: show, add: { importingFromGallery = true }, music: catalog.music, saveList: { savePlaylist($0) })
        }
    }

    private func restoreOfflineIndex() async {
        let key = offlineIndexKey
        let snapshot: RestoreList?
        if key.isEmpty { snapshot = nil }
        else { snapshot = await Task.detached(priority: .utility) { try? RestoreList.load() }.value }
        guard !Task.isCancelled, key == offlineIndexKey else { return }
        restored = snapshot
        let filter = query
        show(list)
        query = filter
    }

    private func clearPreviewCache() {
        guard player.phone, downloading == nil, !busy, room.wire == nil, pc.current == nil else { return }
        player.stopPreviews()
        do {
            try FileManager.default.removeItem(at: PhoneCache.root)
            updateCache([])
        } catch { player.error = PCText.failed }
    }

    private var cachedLibrary: some View {
        libraryPresentation
        .task(id: autoBG ? "\(player.current?.file ?? "")/\(pc.library?.version ?? 0)" : "") {
            guard autoBG, pc.library?.backgrounds == true, player.current?.file != nil else { return }
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            guard !Task.isCancelled, player.originalBG == nil else { return }
            await fetchBackground(manual: false)
        }
        .task(id: offlineIndexKey) { await restoreOfflineIndex() }
        .confirmationDialog(L("Очистить кэш","Clear cache"),isPresented: $clearPreviews,titleVisibility: .visible) {
            Button(L("Очистить кэш","Clear cache"),role: .destructive, action: clearPreviewCache)
        }
    }

    @ViewBuilder private func mirrorActions(_ song: RestoreTrack) -> some View {
        Button(L("Слушать с зеркала","Play from mirror")) { previewConsent = true; preview(song) }.disabled(room.wire != nil)
        if let entry = cached.first(where: { $0.track.hash == song.hash }) {
            Button(L("Сохранить из кэша","Save from cache")) { savePreview(entry) }
        } else { Button(PCText.saveone) { download(song) } }
        Button(L("Скачать карты с osu!","Download osu! maps")) { browseMaps(song.setId) }
    }

    private var mirrorPresentation: some View {
        cachedLibrary
        .confirmationDialog(chosenMirror?.title ?? "",isPresented: Binding<Bool>(get: { player.phone && chosenMirror != nil },
            set: { if !$0 { chosenMirror = nil } }),titleVisibility: .visible,presenting: chosenMirror) { song in
            mirrorActions(song)
        } message: { _ in
            Text(PCText.notice + " " + L("Прослушивание с зеркал разрешается до закрытия приложения.","Mirror playback is allowed for this session."))
        }
        .alert(item: Binding<RestoreTrack?>(get: { player.phone ? nil : chosenMirror }, set: { chosenMirror = $0 })) { song in
            Alert(title: Text(song.title), message: Text(PCText.notice),
                  primaryButton: .default(Text(PCText.saveone)) { download(song) },
                  secondaryButton: .cancel())
        }
        .sheet(isPresented: $mapSearch) { PhoneMaps(start: mapURL,receive: receive) }
    }

    private var remoteLibrary: some View {
        mirrorPresentation
        .onChange(of: pc.library?.version) { _ in
            if let source=pc.library,let link=pc.link,source.favoriteSync==true,link.localBackgrounds {
                favorites.applyPaired(source, catalog: catalog, peer: link.invite.fingerprint, pending: pc.pendingFavorites)
            }
            let filter = query
            show(list)
            query = filter
        }
        .fullScreenCover(isPresented: $remoteExpanded) { streamTheater }
    }

    private func loadRemoteArtwork() async {
        remoteCover = nil
        remotePeaks.removeAll()
        if pc.current == nil { remoteExpanded = false }
        guard let song = pc.current, let link = pc.link, song.length > 0 else { return }
        if let data = try? await link.read("/art/" + String(song.id), limit: 1 << 20), !Task.isCancelled {
            remoteCover = UIImage(data:data)
        }
        if !Task.isCancelled, let data = try? await link.read("/wave/" + String(song.id), limit: 1200),
           data.count == 1200, !Task.isCancelled {
            remotePeaks = data.map { CGFloat($0)/255 }
        }
    }

    private var connectedPlayer: some View {
        remoteLibrary
        .task(id: [pc.current?.id, pc.current?.length]) { await loadRemoteArtwork() }
        .modifier(TransferPrompt(model: pc, receive: receive, active: !pc.open && !expanded && !remoteExpanded && !gallery && !backupOpen))
        .task {
            while !Task.isCancelled {
                if phase == .active, pc.library != nil {
                    if !busy && !failed { await pc.inbox() }
                    if !pc.open { await pc.update(local: player) }
                }
                try? await Task.sleep(nanoseconds: 2_500_000_000)
            }
        }
        .onChange(of: player.following) { following in
            if following && pc.current != nil { pc.stop() }
        }
        .task(id: room.automatic ? room.needed?.hash : nil) { await fetchRoomSong() }
        .sheet(isPresented: $room.open) { RoomView(room: room, player: player).tint(pink) }
        .fullScreenCover(isPresented: $pc.open) {
            ConnectView(model: pc, room: room, player: player, favorites:$favorites, index: Catalog.Index(catalog.music), receive: receive).tint(pink)
        }
        .onOpenURL { url in
            if url.isFileURL {
                receive([url])
            } else if url.host == "connect", PCInvite(url.absoluteString) != nil {
                if room.wire == nil && !failed && !pc.working {
                    pc.disconnect()
                    pc.invitation = url.absoluteString
                    pc.open = true
                }
            } else if url.scheme?.lowercased() == "osuwave", url.host == "oauth", room.profile == nil {
                Task { await room.callback(url) }
            }
        }
        .onChange(of: room.profile?.id) { id in
            if id != nil && (pc.open || loginFromIntro) {
                loginFromIntro = false
                room.open = false
                pc.open = true
                pc.saved = PairedPC.read()
            }
            if player.phone && restored?.ticket.hasPrefix("cloud:") == true {
                restored = nil
                previewConsent = false
                show(list)
            }
            if id == nil, let saved = pc.saved, saved.owner != 0 {
                pc.disconnect()
                pc.saved = PairedPC.read()
            }
        }
        .onChange(of: busy) { active in
            if !active { receive([]) }
        }
    }

    var body: some View {
        connectedPlayer
        .sheet(isPresented: Binding(get: { preferenceDetail != nil },set: { if !$0 { preferenceDetail = nil } }), onDismiss: {
            if openWallpaper { openWallpaper = false; themes = true }
        }) { ScrollView(showsIndicators: false) { preferenceSheet.tint(pink) }.background(VinylSurface(name: "pc_paper")).presentationDetents(preferenceDetail == 1 ? [.large] : [.medium, .large]) }
        .fullScreenCover(isPresented: $themes) { WallpaperEditor(model: wallpaper).tint(pink) }
        .fullScreenCover(isPresented: $expanded) {
            NowPlaying(player: player, playlists: player.current?.phonePreview == true ? [] : catalog.lists, music:catalog.music, saveList:{ savePlaylist($0) }, append: addSong, heart: { heart(player.current) }).tint(pink)
        }
        .onChange(of: phase) { value in
            if value == .active { wallpaper.load(); player.refreshArt() }
            if value == .background { wallpaper.image = nil; player.artwork = nil }
        }
        .onAppear {
            wallpaper.load()
            room.player = player
            player.room = room
            guard !started else { return }
            started = true
            let loadCache = player.phone
            let url = indexURL
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    try FileManager.default.createDirectory(at: Player.folder, withIntermediateDirectories: true)
                    Catalog.cleanParts(in: Player.folder)
                    let data: Catalog
                    if FileManager.default.fileExists(atPath: url.path) {
                        data = try JSONDecoder().decode(Catalog.self, from: Data(contentsOf: url))
                    } else {
                        var initial = Catalog()
                        #if targetEnvironment(simulator)
                        // Optional local fixtures for a fresh simulator sandbox.
                        let maps = Bundle.main.urls(forResourcesWithExtension: "osz", subdirectory: "PreviewMaps") ?? []
                        if !maps.isEmpty {
                            let sorted = maps.sorted { $0.lastPathComponent < $1.lastPathComponent }
                            _ = try initial.importBatch(sorted, folder: Player.folder, destination: url) { _ in }
                        }
                        #endif
                        data = initial
                    }
                    let index = RoomLibrary(data.music)
                    let importedLikes = data.matchedDesktopLikes()
                    let resume = Result { try Catalog.FolderImport.pending(Player.folder) }
                    let previews = loadCache ? PhoneCache.entries() : []
                    let transferred = PCTransport.pending()
                    DispatchQueue.main.async {
                        catalog = data
                        if loadCache { updateCache(previews) }
                        favorites.mergeDesktop(importedLikes)
                        room.library = index
                        show(-1)
                        pending.enqueue(transferred)
                        switch resume {
                        case .success(let folder):
                            if let folder { pending.enqueue([folder]) }
                        case .failure:
                            player.error = L("Нет доступа к папке. Выбери её снова.", "Folder access expired. Select it again.")
                        }
                        busy = false
                        #if DEBUG && targetEnvironment(simulator)
                        let args = ProcessInfo.processInfo.arguments
                        if args.contains("--preview-play"), !rows.isEmpty, player.current == nil {
                            player.start(rows, at: 0)
                            if args.contains("--preview-connect") {
                                room.previewProfile()
                                pc.open = true
                            }
                            sampleDownloads = args.contains("--preview-downloads")
                            previewIntro = args.contains("--preview-intro")
                            preferences = args.contains("--preview-settings")
                            if args.contains("--preview-themes") { preferenceDetail = 1 }
                            backupOpen = args.contains("--preview-backup")
                            gallery = args.contains("--preview-playlists")
                            expanded = args.contains("--preview-expanded")
                            room.open = args.contains("--preview-room")
                        }
                        #endif
                    }
                } catch {
                    DispatchQueue.main.async {
                        failed = true
                        player.error = L("Ошибка чтения библиотеки. Импорт приостановлен для сохранности данных.", "Could not read the library. Imports are paused to protect your data.")
                        busy = false
                    }
                }
            }
        }
        .sheet(isPresented: $backupOpen, onDismiss: {
            backupFile = nil
            receive([])
        }) {
            BackupPanel(catalog: catalog, likes: favorites.files, plays: player.plays, incoming: backupFile) { result in
                catalog = result.catalog
                favorites.mergeBackup(result.likes, catalog: result.catalog)
                player.restoreCounts(result.plays)
                room.library = RoomLibrary(result.catalog.music)
                player.refreshArt()
                previewIntro = false
                show(-1)
            }.tint(pink)
        }
        .sheet(isPresented: $guide) { Guide().tint(pink) }
        .fileImporter(isPresented: $picker, allowedContentTypes: [.data, .folder], allowsMultipleSelection: true) { result in
            do { receive(try result.get()) }
            catch { player.error = L("Нет доступа к выбранному файлу", "Could not access the selected file") }
        }
        .alert(player.error, isPresented: Binding(get: { !player.error.isEmpty }, set: { if !$0 { player.error = "" } })) {
            Button("OK") { player.error = "" }
        }
    }
}

private struct LibraryModeGlyph: View {
    let bit: Int
    var body: some View {
        ZStack {
            if bit == 0 {
                Image(systemName: "square.grid.2x2.fill").resizable().scaledToFit().padding(2)
            } else {
                Circle().strokeBorder(lineWidth: 2)
                if bit == 1 { Circle().padding(5) }
                if bit == 8 {
                    HStack(spacing: 2) {
                        ForEach(0..<3, id: \.self) { i in Capsule().padding(.vertical, i == 1 ? 0 : 2) }
                    }.padding(5)
                }
                if bit == 4 {
                    Circle().frame(width: 3.5,height: 3.5).offset(x: -4,y: -2)
                    Circle().frame(width: 3.5,height: 3.5).offset(x: 4,y: -2)
                    Circle().frame(width: 3.5,height: 3.5).offset(y: 4)
                }
                if bit == 2 {
                    Circle().strokeBorder(lineWidth: 1.8).padding(4)
                    Capsule().frame(width: 2).padding(.vertical,4)
                }
            }
        }
    }
}
