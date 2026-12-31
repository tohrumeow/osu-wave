import AVFoundation
import SwiftUI

enum WaveMod: String, CaseIterable {
    case half = "HT", day = "DC", normal = "1×", double = "DT", night = "NC"
    var rate: Double {
        switch self {
        case .half, .day: return 0.75
        case .double, .night: return 1.5
        case .normal: return 1
        }
    }
    var preserve: Bool { self != .day && self != .night }
    var label: String {
        switch self {
        case .half: return "Half Time"
        case .double: return "Double Time"
        case .day: return "Daycore"
        case .night: return "Nightcore"
        case .normal: return "1×"
        }
    }
}

struct PlaybackMix: Codable {
    static let bands: [Float] = [60,150,400,1000,2500,6000,12000]
    static let curves: [[Int]] = [
        [0,0,0,0,0,0,0], [5,4,1,0,0,0,0], [-2,-1,1,3,3,1,0],
        [-1,-1,0,0,1,3,4], [3,2,0,-2,0,2,3]
    ]
    var preset = 0
    var custom = PlaybackMix.curves[0]
    var levels: [Int] { preset == 5 ? custom : Self.curves[preset] }
    mutating func set(_ i: Int, _ db: Int) {
        if preset != 5 { custom = levels; preset = 5 }
        custom[i] = max(-9,min(9,db))
    }
    static func restore() -> PlaybackMix {
        guard let data = UserDefaults.standard.data(forKey: "playbackEQ"),
              let saved = try? JSONDecoder().decode(Self.self, from: data),
              (0...5).contains(saved.preset), saved.custom.count == bands.count,
              saved.custom.allSatisfy({ (-9...9).contains($0) }) else { return PlaybackMix() }
        return saved
    }
    func configure(_ eq: AVAudioUnitEQ, sampleRate: Double = 44100) {
        let db = levels
        eq.globalGain = -Float(max(0,db.max() ?? 0))
        for (i, band) in eq.bands.enumerated() {
            band.filterType = .parametric
            guard Double(Self.bands[i]) < sampleRate/2 else { band.bypass = true; continue }
            band.frequency = Self.bands[i]
            band.bandwidth = 1.2
            band.gain = Float(db[i])
            band.bypass = db[i] == 0
        }
        eq.bypass = preset == 0
    }
}

// Keep a single audio tap for the lifetime of the streamed item. AVPlayer
// still reads arbitrary ranges via PCAudio, including after a seek.
final class PCStreamOutput {
    let player: AVPlayer
    let meter: WaveMeter?
    var remoteVolume: Float = 1

    @MainActor init(asset: AVAsset) async throws {
        let tracks = try await asset.loadTracks(withMediaType: .audio)
        try Task.checkCancellation()
        guard let track = tracks.first else { throw Catalog.Problem.invalid }
        let item = AVPlayerItem(asset: asset)
        let tap = WaveMeter()
        item.audioMix = tap.mix(for: track)
        meter = item.audioMix == nil ? nil : tap
        player = AVPlayer(playerItem: item)
    }

    func configure(_ mix: PlaybackMix, volume: Float) {
        player.volume = min(1, max(0, volume * remoteVolume))
        meter?.configure(bands: PlaybackMix.bands.map { NSNumber(value: $0) },
                         gains: mix.levels.map { NSNumber(value: $0) })
    }
}

struct StreamMixerButton: View {
    @ObservedObject var player: Player
    var visibility: ((Bool) -> Void)? = nil
    @State private var open = false
    var body: some View {
        Button { open = true } label: {
            WaveGlyph("sliders", 20).frame(width: 44, height: 44)
                .foregroundStyle(player.mix.preset == 0 ? WaveDesign.copy : WaveDesign.accent)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(L("Микшер", "Mixer"))
        .accessibilityIdentifier("pc.mixer")
        .onChange(of: open) { visibility?($0) }
        .onDisappear { if open { visibility?(false) } }
        .fullScreenCover(isPresented: $open) {
            WaveMixPanel(player:player,mods:false).presentationDetents([.large]).tint(WaveDesign.accent)
            .preferredColorScheme(.dark)
        }
    }
}

struct ToolLink: View {
    let title: String
    let icon: String
    var value: String? = nil
    var body: some View {
        HStack(spacing:11) {
            Image(systemName:icon).font(.system(size:18)).foregroundStyle(.white).frame(width:24,height:34)
            Text(title).font(WaveDesign.font(14,720)).foregroundStyle(.white)
            Spacer()
            if let value { Text(value).lineLimit(1).font(WaveDesign.font(13)) }
            else {
                HStack(spacing:2) {
                    ForEach(0..<19,id:\.self) { i in
                        Capsule().fill(i<9 ? WaveDesign.accent : WaveDesign.muted)
                            .frame(width:1,height:CGFloat(4+abs(sin(Double(i)*2.7)*sin(Double(i)*0.18+0.8))*16))
                    }
                }
            }
            Image(systemName:"chevron.right").font(.caption)
        }.foregroundStyle(WaveDesign.muted).padding(.horizontal,14).frame(minHeight:60)
            .background(WaveGraphite())
    }
}

struct WaveMixPanel: View {
    @State private var expanded = false
    @State private var queue = false
    @State private var mashup = false
    @ObservedObject var player: Player
    let mods: Bool
    @Environment(\.dismiss) private var dismiss
    @State private var tab = 0
    @State private var drag: Double?
    private var titles: [String] {
        [L("Ровный","Flat"), L("Больше баса","Bass boost"), L("Вокал","Vocals"),
         L("Высокие","Treble"), L("Электроника","Electronic"), L("Мой пресет","Custom")]
    }
    private func stamp(_ value:Double) -> String {
        let n = value.isFinite ? Int(max(0,value)) : 0
        return String(format:"%d:%02d",n/60,n%60)
    }
    private func chip(_ i:Int) -> some View {
        let on = player.mix.preset == i
        return Button { player.mix.preset = i } label: {
            Text(titles[i]).font(WaveDesign.font(13,700)).lineLimit(1).minimumScaleFactor(0.7)
                .padding(.horizontal,8).frame(maxWidth:.infinity,minHeight:44)
                .foregroundStyle(on ? WaveDesign.accent : Color.white)
                .background(WaveGraphite(selected:on))
        }.buttonStyle(.plain)
    }
    private func cover(_ height:CGFloat) -> some View {
        VStack(spacing:0) {
            HStack {
                Button { dismiss() } label: { WaveGlyph("chevron",19).frame(width:44,height:44) }
                Spacer()
                Text(L("Сейчас играет","Now playing")).font(WaveDesign.font(14,700))
                Spacer()
                Button { queue = true } label: { Image(systemName:"ellipsis").frame(width:44,height:44) }
                    .accessibilityLabel(L("Очередь","Queue"))
            }.frame(height:54)
            Spacer(minLength:24)
            if let song = player.current {
                HStack {
                    VStack(alignment:.leading,spacing:4) {
                        Text(song.title).font(WaveDesign.font(22,750))
                        Text(song.artist).font(WaveDesign.font(14)).foregroundStyle(WaveDesign.copy)
                    }.lineLimit(1)
                    Spacer()
                    Button { player.playing ? player.pause() : player.resume() } label: {
                        WaveGlyph(player.playing ? "pause" : "play",20).foregroundStyle(WaveDesign.base)
                            .frame(width:46,height:46).background(.white,in:Circle())
                    }
                }.padding(.bottom,22)
                TimelineView(.animation(minimumInterval:0.25,paused: !player.playing || queue || mashup)) { _ in
                    VStack(spacing:1) {
                        PlaybackWave(player:player,reflected:true,drag:$drag,position:player.elapsed)
                        HStack {
                            Text(stamp(drag ?? player.elapsed)).foregroundStyle(WaveDesign.accent)
                            Spacer()
                            Text(stamp(player.length)).foregroundStyle(WaveDesign.copy)
                        }.font(WaveDesign.font(11,650)).monospacedDigit()
                    }
                }
            }
        }.padding(.horizontal,22).frame(maxWidth:.infinity,minHeight:height).foregroundStyle(.white)
            .background {
                GeometryReader { geo in
                    if let image = player.artwork ?? fallbackCover(player.current?.title ?? "") {
                        Image(uiImage:image).resizable().scaledToFill().frame(width:geo.size.width,height:geo.size.height)
                            .clipped().overlay(LinearGradient(colors:[.black.opacity(0.55),.black.opacity(0.22),WaveDesign.base],startPoint:.top,endPoint:.bottom))
                    }
                }.ignoresSafeArea(edges:.top)
            }
    }
    private var ruler: some View {
        GeometryReader { geo in
            let progress = (player.speed-0.25)/1.75
            Canvas { ctx,size in
                for i in 0...70 {
                    let x = size.width*CGFloat(i)/70
                    let height:CGFloat = i%10 == 0 ? 34 : CGFloat(10+i%3*4)
                    ctx.fill(Path(CGRect(x:x,y:22-height/2,width:1,height:height)),with:.color(Double(i)/70 < progress ? WaveDesign.accent : .gray))
                }
                let x = size.width*CGFloat(progress)
                ctx.fill(Path(CGRect(x:x-1,y:0,width:3,height:44)),with:.color(WaveDesign.accent))
                var pointer = Path()
                pointer.move(to:CGPoint(x:x-5,y:0))
                pointer.addLine(to:CGPoint(x:x+5,y:0))
                pointer.addLine(to:CGPoint(x:x,y:7))
                ctx.fill(pointer,with:.color(WaveDesign.accent))
            }
            ForEach([1,3,5,7],id:\.self) { n in
                let speed = Double(n+1)/4
                Text(speed.formatted()+"×").font(WaveDesign.font(11,680))
                    .foregroundStyle(abs(player.speed-speed)<0.001 ? Color.white : WaveDesign.muted)
                    .position(x:min(geo.size.width-10,geo.size.width*CGFloat(n)/7),y:58)
            }
        }.frame(height:66).contentShape(Rectangle()).overlay {
            GeometryReader { geo in
                Color.clear.contentShape(Rectangle()).gesture(DragGesture(minimumDistance:0).onChanged { value in
                    player.setRate(0.25+1.75*Double(max(0,min(1,value.location.x/max(1,geo.size.width)))),preserve:player.preserve)
                })
            }
        }
    }
    private func speed(_ extra:CGFloat) -> some View {
        VStack(spacing:0) {
            HStack(spacing:9) {
                VStack(alignment:.leading,spacing:0) {
                    Text(player.speed.formatted(.number.precision(.fractionLength(2)))+"×").font(WaveDesign.font(38,760)).monospacedDigit()
                    HStack(spacing:4) {
                        Text(player.mod?.label ?? L("Своя","Custom")).foregroundStyle(WaveDesign.accent)
                        if let bpm = player.current?.bpm {
                            Text("·  \(Int((Double(bpm)*player.speed).rounded())) BPM").foregroundStyle(WaveDesign.copy)
                        }
                    }.font(WaveDesign.font(13,680))
                }
                Spacer()
                HStack(spacing:0) {
                  ForEach([-1,1],id:\.self) { sign in
                    if sign == 1 { Divider().frame(height:21) }
                    Button { player.setRate(player.speed+Double(sign)*0.01,preserve:player.preserve) } label: {
                        Text(sign < 0 ? "−" : "+").font(.title2).frame(width:51,height:46).contentShape(Rectangle())
                    }
                  }
                }.background(WaveGraphite())
            }.frame(minHeight:104+extra*0.38)
            ruler
            HStack(spacing:9) {
                ForEach([WaveMod.half,.double,.day,.night],id:\.self) { mod in
                    Button { player.apply(mod) } label: {
                        VStack(alignment:.leading,spacing:9) {
                            Image(systemName:mod == .day ? "sunrise" : mod == .night ? "moon.stars" : mod == .half ? "gobackward" : "forward.fill").font(.title3)
                            Text(mod.rawValue)
                        }.frame(maxWidth:.infinity,minHeight:81,alignment:.leading)
                        .overlay(alignment:.topTrailing) {
                            if player.mod == mod { Image(systemName:"checkmark").font(.caption.bold()).padding(.top,12) }
                        }
                    }.buttonStyle(WaveAction(selected:player.mod == mod)).accessibilityLabel(mod.label)
                }
            }.frame(minHeight:128+extra*0.62)
            Divider()
            Toggle(L("Сохранять тональность","Keep pitch"),isOn:Binding(get:{player.preserve},set:{player.setRate(player.speed,preserve:$0)}))
                .font(WaveDesign.font(15,700)).frame(minHeight:62)
            if player.room?.phase == .live {
                Toggle(L("Для всех треков комнаты","All room tracks"),isOn: Binding(get:{player.rateForAll},set:{ all in
                    player.rateForAll = all
                    player.setRate(player.speed,preserve:player.preserve)
                })).frame(minHeight:62)
            }
        }.disabled(!player.canChangeRate)
    }
    private func fader(_ i:Int) -> some View {
        let hz = PlaybackMix.bands[i]
        let level = player.mix.levels[i]
        return VStack(spacing:6) {
            Text(String(format:"%+d dB",level)).monospacedDigit()
            GeometryReader { geo in
                let range = max(1,geo.size.height-20)
                let value = range*CGFloat(level+9)/18
                ZStack(alignment:.bottom) {
                    Capsule().fill(Color.gray.opacity(0.42)).frame(width:4,height:range)
                    Capsule().fill(WaveDesign.accent).frame(width:4,height:value)
                    Circle().fill(.white).frame(width:15,height:15).offset(y:7.5-value)
                }.frame(maxWidth:.infinity,maxHeight:.infinity).contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance:0).onChanged { touch in
                    player.mix.set(i,Int((9-18*(touch.location.y-10)/range).rounded()))
                })
            }.frame(minHeight:100)
            Text(hz < 1000 ? "\(Int(hz)) Hz" : String(format:"%.1f k",hz/1000)).foregroundStyle(WaveDesign.muted)
        }.font(.caption2).lineLimit(1).minimumScaleFactor(0.7).frame(minWidth:42,maxWidth:.infinity)
        .accessibilityElement(children:.combine).accessibilityAdjustableAction { dir in player.mix.set(i,level+(dir == .increment ? 1 : -1)) }
    }
    private func mixer(_ extra:CGFloat) -> some View {
        VStack(spacing:0) {
            HStack {
                Button { player.gain = player.gain == 0 ? 1 : 0 } label: { Image(systemName:player.gain > 0 ? "speaker.wave.2" : "speaker.slash") }
                Slider(value:$player.gain,in:0...1).tint(.white)
                Text("\(Int(player.gain*100))%").font(WaveDesign.font(13)).monospacedDigit()
            }.frame(minHeight:62+extra*0.2)
            Divider()
            HStack {
                Text(L("Эквалайзер","Equalizer")).font(WaveDesign.font(18,700))
                Spacer()
                Button { withAnimation { expanded.toggle() } } label: {
                    HStack { Text(L("Все","All")); Image(systemName:expanded ? "chevron.up" : "chevron.down") }
                        .font(WaveDesign.font(13,650)).frame(minHeight:44).foregroundStyle(WaveDesign.copy)
                }
            }.frame(minHeight:56)
            HStack(spacing:7) {
                chip(0)
                chip(1).layoutPriority(1)
                chip(2)
                chip(3)
            }
            if expanded { HStack(spacing:8) { chip(4);chip(5) }.padding(.top,8) }
            GeometryReader { bounds in
                ScrollView(.horizontal,showsIndicators:false) {
                    HStack(spacing:0) {
                        ForEach(PlaybackMix.bands.indices,id:\.self) { i in fader(i) }
                    }.frame(minWidth:bounds.size.width).frame(height:bounds.size.height)
                }
            }.frame(height:196+extra*0.8).padding(.top,17).padding(.bottom,9)
            if player.localOptions {
                Button { mashup = true } label: { ToolLink(title:L("Мэшап","Mashup"),icon:"paperclip") }
                    .fullScreenCover(isPresented:$mashup) { LocalMix(player:player) }.padding(.top,10)
            }
            MarkerButton().padding(.top,10)
        }
    }
    private var tabs: some View {
        let options = [L("Скорость","Speed"),L("Петля A–B","Loop A–B"),L("Хитсаунды","Hitsounds")]
        return HStack(spacing:0) {
            ForEach(options.indices,id:\.self) { i in
                Button { tab = i } label: {
                    Text(options[i]).font(WaveDesign.font(13,700)).lineLimit(1).minimumScaleFactor(0.75)
                        .frame(maxWidth:.infinity,minHeight:40)
                        .foregroundStyle(tab == i ? Color.white : WaveDesign.copy)
                        .overlay(alignment:.bottom) {
                            Rectangle().fill(tab == i ? WaveDesign.accent : Color.white.opacity(0.12)).frame(height:tab == i ? 2 : 1)
                        }
                }
            }
        }.padding(.top,8)
    }
    private func controls(_ height:CGFloat) -> some View {
        let minimum:CGFloat = mods ? (player.localOptions ? 540 : 423) : (player.localOptions ? 594 : 524)
        let extra = max(0,height-minimum)
        return VStack(alignment:.leading,spacing:0) {
            HStack {
                Text(mods ? L("Моды","Mods") : L("Микшер","Mixer")).font(WaveDesign.font(22,760))
                Spacer()
                Button { if mods { player.apply(.normal) } else { player.mix.preset = 0 } } label: {
                    Image(systemName:"arrow.clockwise").frame(width:34,height:34).background(WaveDesign.tile,in:Circle()).frame(width:44,height:44)
                }.disabled(mods && !player.canChangeRate)
            }
            if mods {
                if player.localOptions { tabs }
                if tab == 0 || !player.localOptions { speed(extra) }
                if player.localOptions { TrackPanel(player:player,section:tab).id(player.current?.file) }
            } else { mixer(extra) }
        }.padding(.horizontal,22).padding(.top,6).padding(.bottom,mods ? 10 : 19)
    }
    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            if size.width >= 760 && size.width > size.height {
                HStack(spacing:0) {
                    cover(size.height).frame(width:size.width*0.46)
                    ScrollView(showsIndicators:false) { controls(size.height) }
                }
            } else {
                let artworkHeight = 220+max(0,size.height-814)*0.38
                ScrollView(showsIndicators:false) {
                    VStack(spacing:0) {
                        cover(artworkHeight)
                        controls(size.height-artworkHeight)
                    }.frame(minHeight:size.height,alignment:.top)
                }
            }
        }.buttonStyle(.plain).tint(WaveDesign.accent).foregroundStyle(.white)
            .background(WaveDesign.base.ignoresSafeArea()).preferredColorScheme(.dark)
            .sheet(isPresented:$queue) {
                NavigationStack {
                    MobileQueue(player:player).padding(.horizontal).navigationTitle(L("Очередь","Queue"))
                        .toolbar { Button(L("Готово","Done")) { queue = false } }
                }
            }
    }
}
