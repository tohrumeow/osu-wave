import SwiftUI
import AVFoundation

// The two decks live only while the mixer is visible. No temporary audio export.
@MainActor private final class Audition: ObservableObject {
    @Published var tracks = [Song?](repeating:nil,count:2)
    @Published var levels: [Float] = [0.5,0.5]
    @Published var pans: [Float] = [0,0]
    @Published var position = [0.0,0.0]
    @Published var curve = 0
    @Published var centered = false
    @Published var linked = false
    @Published var zoom = 1
    @Published var balance: Float = 0.5
    @Published var rates: [Double] = [1,1]
    func span(_ slot:Int) -> Double {
        let own = players[slot]?.duration ?? 0
        if !centered { return own }
        let other = (players[1-slot]?.duration ?? 0)/rates[1-slot]
        return max(own/rates[slot],other)*rates[slot]/Double(zoom)
    }
    func align(_ slot:Int, start:[Double], delta:Double) {
        guard linked, let a = players[slot], let b = players[1-slot] else { seek(slot,start[slot]+delta); return }
        let lower = max(-start[slot]/rates[slot],-start[1-slot]/rates[1-slot])
        let higher = min((a.duration-start[slot])/rates[slot],(b.duration-start[1-slot])/rates[1-slot])
        let seconds = max(lower,min(higher,delta/rates[slot]))
        for i in 0..<2 { seek(i,start[i]+seconds*rates[i]) }
    }
    @Published var playing = false
    @Published var error = ""
    var master: Float = 1
    var players = [AVAudioPlayer?](repeating:nil,count:2)
    private var start = 0.0
    private var elapsed = 0.0
    func load(_ song: Song, _ slot: Int) {
        guard let file = song.file, !song.phonePreview,
              file == (file as NSString).lastPathComponent, file != ".." else { return }
        pause()
        error = ""
        elapsed = 0
        players[slot] = nil
        tracks[slot] = song
        position[slot] = 0
        do {
            let item = try AVAudioPlayer(contentsOf:Player.folder.appendingPathComponent(file))
            guard item.duration.isFinite, item.duration > 0 else { throw Catalog.Problem.invalid }
            rates[slot] = 1;item.enableRate = true;item.rate = 1
            players[slot] = item
        } catch { self.error = L("Не удалось открыть трек","Cannot open track") }
    }
    func update() {
        let age = elapsed + (playing ? max(0,ProcessInfo.processInfo.systemUptime-start) : 0)
        let phase = Float(min(1,age/8))
        for i in 0..<2 {
            guard let item = players[i] else { continue }
            let envelope: Float = curve == 0 ? 1 : (curve == 1 ? (i == 0 ? 1-phase : phase) : (i == 0 ? 1 : phase*phase))
            item.volume = levels[i]*master*envelope*min(1,2*(i == 0 ? 1-balance : balance))
            item.pan = pans[i]
            position[i] = item.currentTime
        }
        if playing, age-elapsed > 0.35, players.contains(where: { $0?.isPlaying != true }) {
            pause()
            elapsed = 0
        }
    }
    func seek(_ slot: Int,_ target: Double) {
        guard let audio = players[slot] else { return }
        let seconds = min(max(0,audio.duration-0.01),max(0,target))
        audio.currentTime = seconds
        position[slot] = seconds
    }
    func toggle() {
        if playing { pause();return }
        guard let a = players[0],let b = players[1] else { return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback)
            try session.setActive(true)
            update()
            guard a.prepareToPlay(), b.prepareToPlay() else { throw Catalog.Problem.invalid }
            let time = max(a.deviceCurrentTime,b.deviceCurrentTime)+0.08
            guard a.play(atTime:time), b.play(atTime:time) else { throw Catalog.Problem.invalid }
            start = ProcessInfo.processInfo.systemUptime + 0.08
            error = ""
            playing = true
        } catch {
            a.pause();b.pause()
            self.error = L("Не удалось запустить микс","Unable to start mix")
        }
    }
    func pause() {
        if playing { elapsed += max(0,ProcessInfo.processInfo.systemUptime-start) }
        playing = false
        players.forEach { $0?.pause() }
    }
    func close() {
        pause()
        players = [nil,nil]
        tracks = [nil,nil]
    }
}

@MainActor private struct MixLane: View {
    @ObservedObject var pair: Audition
    let index: Int
    let vinyl: Bool
    var choose: () -> Void
    @State private var bins = [CGFloat]()
    @State private var retry=0
    @State private var failed=false
    @State private var initial: [Double]?
    @State private var stretch: Double?
    var body: some View {
        let track = pair.tracks[index]
        let length = pair.players[index]?.duration ?? 0
        VStack(spacing:8) {
            Button(action:choose) {
                HStack {
                    SongThumbnail(file:track?.file,title:track?.title ?? "")
                        .clipShape(RoundedRectangle(cornerRadius: vinyl ? 24 : 3))
                    VStack(alignment:.leading) {
                        Text(track?.title ?? L("Выбрать трек","Select track")).font(.headline)
                        if pair.rates[index] != 1 { Text(pair.rates[index].formatted()+"×").foregroundStyle(WaveDesign.accent) }
                        Text(track?.artist ?? "").font(.caption).foregroundStyle(.secondary)
                    }.lineLimit(1)
                    Spacer()
                    Image(systemName:"chevron.down")
                }
            }.buttonStyle(.plain)
            GeometryReader { area in
                let span = max(0.01,pair.span(index))
                let start = pair.centered ? pair.position[index]-span/2 : 0
                WaveBars(peaks:bins,position:pair.position[index]-start,duration:span,spectrum:false,
                         visibleStart:start/max(0.01,length),visibleFraction:span/max(0.01,length))
                    .overlay(alignment:.trailing) { Capsule().fill(.white).frame(width:4,height:30).padding(.trailing,6) }
                    .contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance:0).onChanged { v in
                        if initial == nil { initial = pair.position }
                        let delta = Double(v.translation.width/max(1,area.size.width))
                        if v.startLocation.x >= area.size.width-24 {
                            if stretch == nil { stretch = pair.rates[index] }
                            let next = max(0.5,min(2,((stretch ?? 1)*(1-delta)*100).rounded()/100))
                            pair.rates[index] = next
                            pair.players[index]?.rate = Float(next)
                        } else if let initial {
                            pair.align(index,start:initial,delta:-delta*span)
                        }
                    }.onEnded { v in
                        if stretch == nil, abs(v.translation.width)<4, let initial {
                            let part = Double(v.location.x/max(1,area.size.width))
                            let delta = pair.centered ? (part-0.5)*span : part*span-initial[index]
                            pair.align(index,start:initial,delta:delta)
                        }
                        initial = nil;stretch = nil
                    })
            }.frame(height:vinyl ? 58 : 90).background(WaveGraphite(radius:9,panel:true))
                .overlay {
                    if failed {
                        Button(L("Повторить","Retry")) {retry+=1}.buttonStyle(WaveAction())
                    } else if bins.isEmpty && track?.file != nil {ProgressView().allowsHitTesting(false)}
                }
            HStack {
                Image(systemName:"speaker.wave.1.fill")
                Slider(value:$pair.levels[index],in:0...1).accessibilityLabel(L("Громкость","Volume"))
                Text(L("Баланс","Pan")).font(.caption)
                Slider(value:$pair.pans[index],in:-1...1).accessibilityLabel(L("Баланс","Pan"))
            }
        }.task(id:(track?.file ?? "")+"#"+String(retry)) {
            bins = [];failed=false
            guard let file = track?.file else { return }
            let url = Player.folder.appendingPathComponent(file)
            let task = Task.detached(priority:.utility) { await PlaybackWave.samples(url) }
            await withTaskCancellationHandler(operation:{
                let result = await task.value
                if !Task.isCancelled { bins = result;failed=result.isEmpty }
            },onCancel:{ task.cancel() })
        }
    }
}

@MainActor struct LocalMix: View {
    @ObservedObject var player: Player
    @StateObject private var pair = Audition()
    @State private var picker = false
    @State private var slot = 1
    @State private var query = ""
    @AppStorage("mixStyle") private var vinyl = true
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    private var library: [Song] { player.room?.library.songs ?? player.queue }
    private var matches: [Song] {
        let other = pair.tracks[1-slot]?.file
        var seen = Set<String>()
        return library.filter { song in
            guard let file = song.file, file != other, !song.phonePreview,
                  query.isEmpty || song.title.localizedCaseInsensitiveContains(query) ||
                    song.artist.localizedCaseInsensitiveContains(query) else { return false }
            return seen.insert(file).inserted
        }
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing:16) {
                    Picker("Style",selection:$vinyl) { Text("Vinyl").tag(true);Text("Studio").tag(false) }.pickerStyle(.segmented)
                    ForEach(0..<2,id:\.self) { i in
                        MixLane(pair:pair,index:i,vinyl:vinyl) { pair.pause();slot=i;query="";picker=true }
                    }
                    HStack(spacing:7) {
                        Button(L("Центр","Center")) {
                            pair.centered.toggle()
                            if !pair.centered { pair.zoom = 1 }
                        }.buttonStyle(WaveAction(selected:pair.centered))
                        Button(L("Связать","Link")) {
                            pair.linked.toggle()
                            if pair.linked { pair.centered = true }
                        }.buttonStyle(WaveAction(selected:pair.linked))
                        Spacer()
                        Button("−") { pair.zoom = max(1,pair.zoom/2);pair.centered = pair.zoom>1 }.buttonStyle(WaveAction())
                        Text("\(pair.zoom)×").font(.caption.monospacedDigit())
                        Button("+") { pair.zoom = min(64,pair.zoom*2);pair.centered = true }.buttonStyle(WaveAction())
                    }
                    HStack { Text("A");Slider(value:$pair.balance,in:0...1);Text("B") }
                    Picker("Mix",selection:$pair.curve) {
                        Text("Overlap").tag(0);Text("Fade").tag(1);Text("Rise").tag(2)
                    }.pickerStyle(.segmented)
                    if !pair.error.isEmpty { Text(pair.error).foregroundStyle(.secondary) }
                    Button(pair.playing ? L("Пауза","Pause") : L("Слушать вместе","Play both")) { pair.toggle() }
                        .buttonStyle(WaveAction(selected:true)).disabled(pair.players.contains(where: { $0 == nil }))
                    Text(L("Сдвигай дорожку пальцем. Потяни за правый край для смены скорости. Переход длится 8 секунд.","Drag a lane to align it, or drag its right handle to change speed. Fades last 8 seconds.")).font(.caption).foregroundStyle(.secondary)
                }.padding()
            }.navigationTitle("Mashup").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("OK") { dismiss() } }
        }
        .sheet(isPresented:$picker) {
            NavigationStack {
                List(matches,id:\.file) { item in
                    Button { pair.load(item,slot);picker=false } label: {
                        HStack {
                            SongThumbnail(file:item.file,title:item.title)
                            VStack(alignment:.leading) { Text(item.title);Text(item.artist).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                }.searchable(text:$query)
                .toolbar { Button(L("Назад","Back")) { picker=false } }
            }
        }
        .onAppear {
            guard let current = player.current, player.localOptions else { dismiss();return }
            player.pause()
            pair.master = player.gain
            pair.load(current,0)
            if let other = library.first(where:{ $0.file != nil && $0.file != current.file && !$0.phonePreview }) { pair.load(other,1) }
        }
        .task(id:pair.playing) {
            guard pair.playing else { return }
            while !Task.isCancelled && pair.playing {
                pair.update()
                try? await Task.sleep(nanoseconds: pair.curve == 0 ? 125_000_000 : 50_000_000)
            }
        }
        .onChange(of:phase) { if $0 != .active { pair.pause() } }
        .onChange(of:player.playing) { if $0 { pair.close();dismiss() } }
        .onReceive(NotificationCenter.default.publisher(for:AVAudioSession.interruptionNotification)) { _ in pair.pause() }
        .onReceive(NotificationCenter.default.publisher(for:AVAudioSession.routeChangeNotification)) { n in
            if (n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt) == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue { pair.pause() }
        }
        .onDisappear {
            pair.close()
            if !player.playing { try? AVAudioSession.sharedInstance().setActive(false,options:.notifyOthersOnDeactivation) }
        }
    }
}
