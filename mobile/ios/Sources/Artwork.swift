import SwiftUI
import ImageIO
import AVFoundation

enum Art {
    // Now Playing uses the same artwork on the lock screen and Dynamic Island.
    static func systemCover(_ image: UIImage) -> UIImage {
        let side = min(image.size.width, image.size.height, 800)
        guard side > 0 else { return image }
        let scale = side / min(image.size.width, image.size.height)
        let width = image.size.width * scale, height = image.size.height * scale
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
            image.draw(in: CGRect(x: (side-width)/2, y: (side-height)/2, width: width, height: height))
        }
    }

    static func installBackground(_ data: Data, for audio: URL) throws -> Bool {
        guard FileManager.default.fileExists(atPath: audio.path), background(for: audio) == nil,
              let ext = originalExtension(data), let preview = thumbnail(data, edge: 800) else { return false }
        let dest = audio.appendingPathExtension("bg").appendingPathExtension(ext)
        try data.write(to: dest, options: .atomic)
        try preview.write(to: audio.appendingPathExtension("jpg"), options: .atomic)
        return true
    }
    // Load only the generated thumbnail. Image path lookup may fall back
    // from "hash.wav.jpg" to the full audio file if the cover is absent.
    static func cover(for audio: URL) -> UIImage? {
        guard let data = try? Data(contentsOf: audio.appendingPathExtension("jpg")) else { return nil }
        return UIImage(data: data)?.preparingForDisplay()
    }

    static func background(for audio: URL) -> URL? {
        for ext in ["jpg", "png", "webp"] {
            let file = audio.appendingPathExtension("bg").appendingPathExtension(ext)
            if FileManager.default.fileExists(atPath: file.path) { return file }
        }
        return nil
    }
    static func originalExtension(_ data: Data) -> String? {
        guard data.count <= 12 << 20,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = props[kCGImagePropertyPixelWidth] as? Int,
              let h = props[kCGImagePropertyPixelHeight] as? Int,
              max(w,h) <= 8192, max(w,h) >= 1280, min(w,h) >= 720,
              let type = CGImageSourceGetType(source) else { return nil }
        return ["public.jpeg":"jpg", "public.png":"png", "org.webmproject.webp":"webp"][type as String]
    }
    static func thumbnail(_ data: Data, edge: Int) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: edge
              ] as CFDictionary) else { return nil }
        return UIImage(cgImage: image).jpegData(compressionQuality: 0.87)
    }
}

struct Jacket: View {
    let image: UIImage?
    let edge: CGFloat
    var fitWidth: CGFloat? = nil
    var body: some View {
        let ratio = (image?.size.width ?? 1) / max(1, image?.size.height ?? 1)
        let width = fitWidth.map { min($0, edge * ratio) } ?? edge
        let height = fitWidth == nil ? edge : width / max(ratio, 0.001)
        ZStack {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Color(white: 0.10)
                Image(systemName: "opticaldisc").font(.system(size: edge * 0.53)).foregroundStyle(.pink)
            }
        }.frame(width: width, height: height)
            .clipShape(RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).stroke(.white.opacity(0.13)))
            .shadow(color: .black.opacity(0.45), radius: edge / 14, y: edge / 30)
    }
}

struct Sleeve: View {
    let image: UIImage?
    let edge: CGFloat
    var square = false
    var previewStyle: String? = nil
    var playerCover = false
    var availableWidth: CGFloat? = nil
    var playing = false
    @AppStorage("showRecord") private var showRecord = false
    @Environment(\.accessibilityReduceMotion) private var reducedMotion
    @AppStorage("spinRecord") private var spinRecord = false
    @AppStorage("originalCover") private var originalCover = false
    @AppStorage("vinylStyle") private var vinyl = false
    @AppStorage("introStyle") private var variant = 0
    @AppStorage("desktopStyle") private var desktop = WaveDesign.initialDesktop
    var body: some View {
        let desktop = previewStyle.map { $0 == "Desktop" } ?? self.desktop
        let styled = previewStyle.map { $0 == "Vinyl" } ?? vinyl
        let radius: CGFloat = styled && variant == 2 ? edge * 0.095 : (desktop || square ? 3 : 5)
        let span = desktop ? edge*467/320 : edge*348/246
        if originalCover && playerCover, let image {
            Jacket(image: image, edge: edge, fitWidth: availableWidth ?? span).frame(width: availableWidth ?? span, height: edge)
        } else {
        Color.clear.frame(width: span, height: edge)
            .overlay {
                ZStack {
                    if showRecord {
                        WaveDesign.graphic("desktop_grooves").resizable()
                        RecordLabel(playing:spinRecord && playing && previewStyle == nil,edge:edge*0.96)
                    }
                }.frame(width:edge*0.96,height:edge*0.96)
                .offset(x:showRecord ? (span-edge)/2 : 0)
            }
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().scaledToFill().frame(width: edge,height: edge)
                        .overlay(WaveDesign.graphic(desktop ? "pc_gloss" : "jacket_gloss").resizable())
                        .clipShape(RoundedRectangle(cornerRadius: radius))
                        .overlay(RoundedRectangle(cornerRadius: radius).strokeBorder(WaveDesign.accent.opacity(styled && variant == 1 ? 0.92 : 0), lineWidth: max(1,edge/115)))
                        .shadow(color: WaveDesign.accent.opacity(styled && variant == 2 ? 0.30 : 0), radius: edge*0.08)
                        .offset(x:showRecord ? -(span-edge)/2 : 0)
                        .contentShape(Rectangle()).onTapGesture {
                            if previewStyle == nil { withAnimation(reducedMotion ? nil : .easeInOut(duration:0.32)) { showRecord.toggle() } }
                        }.accessibilityAddTraits(.isButton).accessibilityLabel(L("Показать или скрыть пластинку","Show or hide record"))
                }
            }
        }
    }
}

struct WaveBars: View {
    let peaks: [CGFloat]
    let position: Double
    let duration: Double
    let spectrum: Bool
    var handle = true
    var visibleStart = 0.0
    var visibleFraction = 1.0
    var reflected = false
    var tabletWave = false
    @AppStorage("waveOrigin") private var origin = 0
    @AppStorage("liveContour") private var wave = false
    var body: some View {
            Canvas { ctx, size in
                let pos = position
                let progress = size.width * CGFloat(pos / max(1,duration))
                let count = spectrum ? 120 : max(1, Int(size.width / 4))
                let step = size.width / CGFloat(count)
                var path = Path()
                let curve = (spectrum || tabletWave) && wave
                if curve { path.move(to:CGPoint(x:0,y:size.height/2)) }
                for i in 0..<count {
                    let x = CGFloat(i)*step
                    let source = !spectrum ? i : origin == 1 ? abs(2*i+1-count)-1 : origin == 2 ? count-1-i : i
                    let sample = visibleStart+Double(source)/Double(count)*visibleFraction
                    let bin = Int(floor(sample*Double(peaks.count)))
                    let level = peaks.indices.contains(bin) ? peaks[bin] : 0
                    if curve {
                        let y = size.height * (0.5-0.44*level)
                        path.addQuadCurve(to:CGPoint(x:x+step,y:y),control:CGPoint(x:x,y:y))
                        continue
                    }
                    let h = max(2, level * (size.height - 6))
                    if reflected {
                        let top = size.height*0.73
                        let color = x < progress ? WaveDesign.accent : Color.white
                        ctx.fill(Path(CGRect(x:x,y:top-h*0.7,width:max(1,step*0.52),height:h*0.7)),with:.color(color))
                        ctx.fill(Path(CGRect(x:x,y:top+1,width:max(1,step*0.52),height:h*0.23)),with:.color(color.opacity(0.35)))
                        continue
                    }
                    let rect = CGRect(x: x, y: (size.height-h)/2, width: max(1,step*0.52), height: h)
                    let played = x < progress
                    ctx.fill(Path(rect), with: .color((played ? WaveDesign.accent : Color.white.opacity(spectrum ? 0.88 : 0.5)).opacity(spectrum ? 0.46+Double(level)*0.51 : 1)))
                }
                if curve { ctx.stroke(path,with:.color(WaveDesign.accent),lineWidth:1.75) }
                if !spectrum && handle {
                    ctx.fill(Path(CGRect(x: min(size.width-2,progress),y: 0,width: 2,height: size.height)),with: .color(WaveDesign.accent))
                }
            }
    }
}

private struct TheaterLevel: View {
    @ObservedObject var player:Player
    var body: some View {
        HStack(spacing:6) {
            Image(systemName:"speaker.wave.1").font(.caption)
            Slider(value:$player.gain,in:0...1).tint(.white).accessibilityLabel(L("Громкость","Volume"))
        }.frame(width:136).padding(.horizontal,12).padding(.vertical,2).background(WaveGraphite(radius:18))
    }
}
struct TrackTheater<Visual: View>: View {
    let size: CGSize
    let title: String
    let artist: String
    let image: UIImage?
    let playing: Bool
    let canSkip: Bool
    let locked: Bool
    let duration: Double
    let position: () -> Double
    let seek: (Double) -> Void
    let skip: (Int) -> Void
    let toggle: () -> Void
    var startInSpectrum = false
    var originalBG: URL? = nil
    @AppStorage("originalCover") private var originalCover = false
    @State private var exporting: URL?
    var mixer: Player? = nil
    var volumePlayer: Player? = nil
    var openText: (() -> Void)? = nil
    var readingLyrics=false
    @AppStorage("lyricsMeter") private var hideMeter=false
    @ViewBuilder var visual: () -> Visual
    @State private var spectrum = false
    @State private var mixing = false
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @State private var lastTouch = Date()
    @State private var quiet = false
    private func modeButton(_ active: Bool, _ label: String) -> some View {
        Button {
            spectrum = active
            lastTouch = Date()
        } label: {
            Label(label, systemImage: active ? "waveform" : "photo")
                .lineLimit(1).minimumScaleFactor(0.65)
                .font(WaveDesign.font(14,700))
                .foregroundStyle(.white)
                .padding(.horizontal,10).frame(minHeight: 40)
                .background(WaveGraphite(selected: spectrum == active, radius: 8))
        }.buttonStyle(.plain)
        .accessibilityIdentifier(active ? "player.visualizer" : "player.cover")
        .accessibilityAddTraits(spectrum == active ? .isSelected : [])
    }
    @ViewBuilder private func controls<V: View>(_ view: V, height: CGFloat) -> some View {
        if quiet {
            Color.clear.frame(height: height).accessibilityHidden(true)
        } else {
            view.frame(height: height)
        }
    }
    private func wake() {
        lastTouch = Date()
        quiet = false
    }
    @State private var drag: Double?
    @Environment(\.dismiss) private var dismiss
    private func time(_ seconds: Double) -> String {
        String(format: "%d:%02d", Int(seconds)/60, Int(seconds)%60)
    }
    var body: some View {
        let band: CGFloat = spectrum && !(readingLyrics && hideMeter) ? min(148, size.height * 0.17) : 0
        let edge = max(72, min(size.height - 366 - band, size.width * 0.8, 760))
        VStack(spacing: 12) {
            controls(HStack(spacing: 2) {
                HStack(spacing: 0) {
                    modeButton(false,L("Обложка", "Cover"))
                    modeButton(true,L("Визуализатор", "Visualizer"))
                }
                Spacer(minLength: 0)
                if let originalBG {
                    Button { exporting = originalBG } label: {
                        Image(systemName: "square.and.arrow.down").frame(width: 40,height: 44)
                    }.accessibilityLabel(L("Сохранить оригинал фона", "Save original background"))
                }
                if let mixer {
                    StreamMixerButton(player: mixer, visibility: { open in
                        mixing = open
                        wake()
                    })
                }
                if let openText {
                    Button(action:openText) { WaveGlyph("lyrics",20).frame(width:44,height:44).background(WaveGraphite(radius:9)) }
                }
                Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 44,height: 44) }
                    .accessibilityIdentifier("player.close")
            }, height: 46)
            Spacer(minLength: 0)
            Jacket(image:image,edge:edge,fitWidth:originalCover ? min(size.width - 32, 1120) : nil)
                .onTapGesture { wake() }
            Spacer(minLength: 0)
            Text(title).font(WaveDesign.font(34,760)).lineLimit(1).minimumScaleFactor(0.6)
            Text(artist).font(WaveDesign.font(17)).lineLimit(1)
            if band>0 {
                visual().frame(height: band).padding(.horizontal, min(size.width*0.04,32))
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(L("Визуализатор", "Visualizer"))
                    .accessibilityIdentifier("player.spectrum")
            }
            if let volume = volumePlayer ?? mixer {
                controls(TheaterLevel(player:volume),height:36)
            }
            controls(HStack(spacing: 7) {
                Button { skip(-1) } label: { WaveGlyph("next",20).scaleEffect(x:-1,y:1).frame(width:44,height:44) }.disabled(!canSkip)
                Button { toggle() } label: {
                    WaveGlyph(playing ? "pause" : "play",20).foregroundStyle(WaveDesign.base)
                        .frame(width:46,height:46).background(.white,in:Circle())
                }
                Button { skip(1) } label: { WaveGlyph("next",20).frame(width:44,height:44) }.disabled(!canSkip)
            }.disabled(locked).padding(9).background(WaveGraphite(radius:32)).overlay(Capsule().stroke(.white.opacity(0.14))), height: 64)
            controls(TimelineView(.periodic(from: .now, by: 0.25)) { _ in
                HStack {
                    Text(time(drag ?? position()))
                    Slider(value: Binding(get: { drag ?? position() }, set: { drag = $0 }),
                           in: 0...max(1,duration), onEditingChanged: { editing in
                        if !editing, let value = drag { seek(value); drag = nil }
                    }).disabled(locked)
                    Text(time(duration))
                }.font(.caption.monospacedDigit())
            }, height: 36)
        }.padding(16).foregroundStyle(.white).background {
            GeometryReader { bounds in
                ZStack {
                    if let image { Image(uiImage: image).resizable().scaledToFill().blur(radius: 56) }
                    LinearGradient(colors:[.black.opacity(0.42),Color(red:0.04,green:0.04,blue:0.07).opacity(0.98)], startPoint:.top,endPoint:.bottom)
                }.frame(width: bounds.size.width,height: bounds.size.height).clipped()
            }.ignoresSafeArea()
        }
        .contentShape(Rectangle())
        .sheet(isPresented: Binding(get: { exporting != nil }, set: { if !$0 { exporting = nil } })) {
            if let exporting { SaveBackup(file: exporting) { _ in self.exporting = nil } }
        }
        .onAppear { if startInSpectrum { spectrum = true } }
        .onChange(of: spectrum) { _ in wake() }
        .onChange(of: playing) { _ in wake() }
        .onChange(of: voiceOver) { _ in wake() }
        .onChange(of: drag) { _ in wake() }
        .onChange(of: title) { _ in wake() }
        .overlay {
            if quiet {
                Color.clear.contentShape(Rectangle()).ignoresSafeArea()
                    .onTapGesture { wake() }
            }
        }
        .task(id: lastTouch) {
            guard playing, !mixing, drag == nil, !UIAccessibility.isVoiceOverRunning else { return }
            do { try await Task.sleep(nanoseconds: 3_500_000_000) } catch { return }
            if !Task.isCancelled { withAnimation(.easeOut(duration: 0.25)) { quiet = true } }
        }
        .statusBarHidden(spectrum)
    }
}

struct PlaybackWave: View {
    @ObservedObject var player: Player
    var reflected = false
    @Binding var drag: Double?
    let position: Double
    @State private var peaks = [CGFloat]()
    @AppStorage("waveAnalysis") private var analyze = true

    nonisolated static func samples(_ url: URL) async -> [CGFloat] {
        guard let file = try? AVAudioFile(forReading: url), file.length > 0,
              let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 4096) else { return [] }
        let stereo=buffer.format.channelCount>1
        var values = [Float](repeating: 0,count: 1200)
        var counts = [Int](repeating: 0,count: values.count)
        while file.framePosition < file.length && !Task.isCancelled {
            let start = file.framePosition
            do { try file.read(into: buffer, frameCount: 4096) } catch { return [] }
            guard buffer.frameLength > 0, let data = buffer.floatChannelData else { break }
            for i in stride(from: 0, to: Int(buffer.frameLength), by: 4) {
                let fraction = Double(start + Int64(i)) / Double(file.length)
                let bin = min(values.count-1,Int(fraction*Double(values.count)))
                let sample = data[0][i]
                let right=stereo ? data[1][i] : sample
                values[bin] += (sample * sample + right * right) * 0.5
                counts[bin] += 1
            }
        }
        for i in values.indices { values[i] /= Float(max(1, counts[i])) }
        let top = max(0.000001, values.max() ?? 1)
        return values.map { CGFloat(pow(Double($0/top), 0.85)) }
    }
    var body: some View {
        GeometryReader { geo in
            WaveBars(peaks: peaks,position: drag ?? position,duration: player.length,spectrum: false,handle: false,reflected:reflected,tabletWave:!player.phone && !reflected)
                .overlay { if !reflected { WaveHandle(position:drag ?? position,duration:player.length) } }.contentShape(Rectangle()).gesture(DragGesture(minimumDistance: 0).onChanged { v in
                drag = Double(max(0,min(1,v.location.x/max(1,geo.size.width)))) * player.length
            }.onEnded { _ in if let drag { player.seek(drag) }; drag = nil })
                .accessibilityElement().accessibilityLabel(Text(L("Сейчас играет", "Now playing")))
                .accessibilityAdjustableAction { direction in
                    player.seek(max(0,min(player.length,player.elapsed + (direction == .increment ? 5 : -5))))
                }
        }.frame(height: 40).disabled(player.following)
            .task(id: player.current?.file) {
                peaks = []
                guard analyze, let file = player.current?.file else { return }
                let url = Player.folder.appendingPathComponent(file)
                let task = Task.detached(priority: .utility) { await Self.samples(url) }
                await withTaskCancellationHandler(operation: {
                    let next = await task.value
                    if !Task.isCancelled { peaks = next }
                }, onCancel: { task.cancel() })
            }
    }
}

struct NowPlaying<Heart: View>: View {
    @AppStorage("vinylStyle") private var vinyl = false
    @AppStorage("desktopStyle") private var desktop = WaveDesign.initialDesktop
    @ObservedObject var player: Player
    @State private var phoneSpectrum = false
    @State private var exportCover: URL?
    var embedded = false
    var enlarge: () -> Void = {}
    var playlists: [Playlist] = []
    var music: [Song] = []
    var saveList: (Playlist)->Bool = { _ in false }
    @State private var addToList = false
    var append: (Song, Int) -> Void = { _, _ in }
    @ViewBuilder var heart: () -> Heart
    @Environment(\.dismiss) private var dismiss
    @State private var drag: Double?
    private func time(_ seconds: Double) -> String {
        String(format: "%d:%02d", Int(seconds)/60, Int(seconds)%60)
    }
    @State private var tool: Int?
    @State private var lyrics = ""
    @State private var lyricsKey = ""
    @State private var lyricsTitle = ""
    @State private var lyricsArtist = ""
    private var tools: [String] {
        [L("Микшер", "Mixer"), L("Моды", "Mods"), L("Текст", "Lyrics"), L("Очередь", "Queue")]
    }
    private var desktopTools: some View {
        HStack(spacing: 3) {
            ForEach(WaveMod.allCases, id: \.self) { mod in
                Button { player.apply(mod) } label: {
                    Text(mod.rawValue)
                        .font(WaveDesign.font(13, 730)).frame(minWidth: 29, maxWidth: 43, minHeight: 44)
                        .foregroundStyle(player.mod == mod ? Color.white : WaveDesign.copy)
                        .background(WaveGraphite(selected: player.mod == mod,radius: 8))
                }.accessibilityLabel(mod.label).disabled(!player.canChangeRate)
            }
            Button { tool = 0 } label: { WaveGlyph("headphones", 17).frame(width: 34,height: 44) }.accessibilityLabel(tools[0])
            Slider(value: $player.gain, in: 0...1).accessibilityLabel(tools[0])
            Button { tool = 3 } label: { WaveGlyph("queue", 20).frame(width: 44, height: 44) }.accessibilityLabel(tools[3])
            Menu {
                Button(tools[0]) { tool = 0 }
                Button(tools[1]) { tool = 1 }.disabled(!player.canChangeRate)
                Button(tools[2]) { editLyrics() }
            } label: { WaveGlyph("sliders", 20).frame(width: 44, height: 44) }
        }.buttonStyle(.plain).foregroundStyle(WaveDesign.copy)
            .disabled(player.connectCommand != nil)
    }
    private func editLyrics() {
        guard let song = player.current else { return }
        let file = song.file ?? "room."+song.artist+"."+song.title
        lyricsKey = "localLyrics." + file
        lyricsTitle = player.current?.title ?? ""
        lyricsArtist = player.current?.artist ?? ""
        lyrics = UserDefaults.standard.string(forKey: lyricsKey) ?? ""
        tool = 2
    }
    private var lyricsPanel: some View {
        VStack(spacing:12) {
            HStack {
                Text(tools[2]).font(WaveDesign.font(21,750)); Spacer()
                Button { tool=nil } label:{ Image(systemName:"xmark").frame(width:44,height:44).background(WaveGraphite()) }
            }.padding(.horizontal)
            MobileLyrics(player:player,artist:lyricsArtist,title:lyricsTitle,key:lyricsKey,lyrics:$lyrics)
                .id(lyricsKey).onChange(of:player.current){ _ in editLyrics() }
        }.frame(maxWidth:.infinity,maxHeight:.infinity).background(VinylSurface(name:"pc_paper"))
    }
    private var tray: some View {
        VStack {
            Divider()
            if embedded {
                desktopTools
            } else {
            HStack(spacing: 0) {
                ForEach(0..<4, id: \.self) { i in
                    Button {
                        if i == 2 { editLyrics() } else { tool = i }
                    } label: {
                        VStack(spacing: 6) {
                            WaveGlyph(["sliders","bars","lyrics","queue"][i],22).frame(width: 24,height: 24)
                            Text(i == 1 && player.canChangeRate && player.speed != 1
                                 ? (player.mod?.label ?? String(format: "%.2f×",player.speed)) : tools[i])
                                .font(WaveDesign.font(12,550)).lineLimit(1).minimumScaleFactor(0.75).frame(height: 18)
                                .foregroundStyle(i == 1 && player.canChangeRate && player.speed != 1 ? WaveDesign.accent : WaveDesign.copy)
                        }.frame(maxWidth: .infinity,minHeight: 52)
                    }
                }
            }.foregroundStyle(.secondary).disabled(player.connectCommand != nil)
            }
        }.fullScreenCover(isPresented: Binding(get: { tool != nil }, set: { if !$0 { tool = nil } })) {
            if let i = tool, i == 2 && embedded {
                GeometryReader { area in
                    HStack(spacing:0) {
                        theater(CGSize(width:area.size.width*0.52,height:area.size.height)).frame(width:area.size.width*0.52)
                        lyricsPanel
                    }
                }
            } else if let i = tool {
                VStack(spacing: 14) {
                    if i < 2 {
                        WaveMixPanel(player:player,mods:i == 1)
                    } else {
                        HStack {
                            Button { tool = nil } label: { WaveGlyph("chevron",22).frame(width:44,height:44) }
                            Text(tools[i]).font(WaveDesign.font(21,750))
                            Spacer()
                        }.padding(.horizontal)
                        if i == 2 {
                            MobileLyrics(player:player,artist:lyricsArtist,title:lyricsTitle,key:lyricsKey,lyrics:$lyrics)
                                .id(lyricsKey).onChange(of:player.current) { _ in editLyrics() }
                        } else { MobileQueue(player:player).padding(.horizontal) }
                    }
                }.frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.top)
                    .background(VinylSurface(name:"pc_paper")).tint(WaveDesign.accent)
            }
        }
        .sheet(isPresented:$addToList) {
            if let song = player.current {
                AddToList(song:song,lists:playlists,music:music,append:append,save:saveList)
            }
        }
    }
    private var detail: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 5) {
                    Text(player.current?.title ?? "").font(WaveDesign.font(27,700)).tracking(-1.12).lineLimit(1).minimumScaleFactor(0.65)
                    Text(player.current?.artist ?? "").font(WaveDesign.font(16)).foregroundStyle(WaveDesign.copy).lineLimit(1)
                }
                Spacer()
                heart()
            }.frame(minHeight: 61)
            if let song = player.current, song.version != nil || song.bpm != nil || song.setId != nil {
                HStack(spacing: 8) {
                    if let id = song.setId, let url = URL(string: "https://osu.ppy.sh/beatmapsets/\(id)") {
                        Link(destination: url) {
                            HStack(spacing: 8) { Text(song.version ?? "osu!"); WaveGlyph("chevron",14) }
                        }
                    } else { Text(song.version ?? "") }
                    if let bpm = song.bpm {
                        Divider().frame(height: 17)
                        Text("\(bpm) BPM")
                    }
                    Spacer()
                }.font(WaveDesign.font(12)).foregroundStyle(WaveDesign.muted).padding(.top,12)
            }
            TimelineView(.periodic(from: .now, by: 0.25)) { _ in
                VStack(spacing: 0) {
                    PlaybackWave(player: player,drag: $drag, position: player.elapsed)
                    HStack { Text(time(drag ?? player.elapsed)).foregroundStyle(WaveDesign.accent); Spacer(); Text(time(player.length)) }
                        .font(WaveDesign.font(12)).foregroundStyle(WaveDesign.muted).frame(height: 18)
                }
            }.padding(.top,15)
            HStack(spacing: 0) {
                Button {
                    player.shuffled.toggle()
                    if player.shuffled { player.setRepeat(all: false, one: false) }
                } label: { WaveGlyph("shuffle",23).foregroundStyle(player.shuffled ? WaveDesign.accent : WaveDesign.muted).frame(width: 44,height: 44) }.disabled(!player.canSkip || player.following)
                Spacer()
                Button { player.skip(-1) } label: { WaveGlyph("next",27).scaleEffect(x: -1,y: 1).frame(width: 44,height: 44) }.disabled(!player.canSkip)
                Spacer()
                Button { player.playing ? player.pause() : player.resume() } label: {
                    WaveGlyph(player.playing ? "pause" : "play",30).foregroundStyle(WaveDesign.base).frame(width: 67,height: 67).background(.white, in: Circle())
                }
                Spacer()
                Button { player.skip(1) } label: { WaveGlyph("next",27).frame(width: 44,height: 44) }.disabled(!player.canSkip)
                Spacer()
                Menu {
                    Button(L("Повтор плейлиста по порядку", "Repeat playlist in order")) { player.setRepeat(all: true, one: false) }
                    Button(L("Повтор трека", "Repeat one")) { player.setRepeat(all: false, one: true) }
                    Button(L("Выключить повтор", "Repeat off")) { player.setRepeat(all: false, one: false) }
                } label: {
                    Image(systemName: player.repeatOne ? "repeat.1" : "repeat")
                        .font(.system(size: 21)).foregroundStyle(player.repeatOne || player.repeatAll ? WaveDesign.accent : WaveDesign.muted)
                        .frame(width: 44, height: 44)
                }.disabled(player.following)
            }.foregroundStyle(.white).padding(.horizontal,-10).padding(.top,22)
        }.frame(maxWidth: 560)
    }
    private func splitPanel(_ size: CGSize) -> some View {
        let edge = min(size.width * 0.48, max(130, size.height - 368))
        return ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                Sleeve(image: player.artwork ?? fallbackCover(player.current?.title ?? ""), edge: edge, square: vinyl,playing:player.playing)
                Spacer(minLength: 21)
                detail
                Spacer(minLength: 21)
                tray
            }.padding(.horizontal, max(19, size.width * 0.07)).padding(.top, 14).padding(.bottom, 9)
                .frame(minHeight: size.height)
        }.overlay(alignment: .topLeading) {
            Button(action: enlarge) {
                Image(systemName: "arrow.up.left.and.arrow.down.right").frame(width: 44,height: 44)
                    .background(.black.opacity(0.42), in: RoundedRectangle(cornerRadius: 9))
            }.padding(9).foregroundStyle(.white).accessibilityLabel(L("Открыть плеер", "Open player"))
                .accessibilityIdentifier("player.expand")
        }
    }

    private func theater(_ size: CGSize, spectrum: Bool = false) -> some View {
        TrackTheater(size: size, title: player.current?.title ?? "", artist: player.current?.artist ?? "",
                     image: player.artwork ?? fallbackCover(player.current?.title ?? ""),
                     playing: player.playing, canSkip: player.canSkip, locked: player.following,
                     duration: player.length, position: { player.elapsed }, seek: { player.seek($0) },
                     skip: { player.skip($0) }, toggle: { player.playing ? player.pause() : player.resume() },
                     startInSpectrum: spectrum, originalBG: player.originalBG, volumePlayer:player,
                     openText:player.phone ? nil : { if tool == 2 {tool=nil} else {editLyrics()} }, readingLyrics:tool==2) {
            SpectrumView(player: player)
        }
    }
    var body: some View {
        GeometryReader { geo in
            if embedded { splitPanel(geo.size) }
            else if geo.size.width >= 740 && geo.size.height >= 510 {
                HStack(spacing:0) {
                    let width = tool == 2 ? geo.size.width*0.52 : geo.size.width
                    theater(CGSize(width:width,height:geo.size.height)).frame(width:width)
                    if tool == 2 { lyricsPanel }
                }
            }
            else { compact(geo) }
        }
    }
    @AppStorage("originalCover") private var originalLayout = false
    private func compact(_ geo: GeometryProxy) -> some View {
        Group {
            let wide = geo.size.width > geo.size.height
            let size = min(wide ? geo.size.width * 0.27 : originalLayout ? geo.size.width * 0.81 : (geo.size.width - 46) * (desktop ? 320.0/467 : 246.0/348),
                           max(72,geo.size.height - (wide ? 122 : 473)), 520)
            ScrollView {
                VStack(spacing: 0) {
                    HStack {
                        Button { dismiss() } label: { WaveGlyph("chevron",26).frame(width: 44, height: 44) }
                        Spacer()
                        Text(L("Сейчас играет", "Now playing")).font(WaveDesign.font(14,770)).lineLimit(1).minimumScaleFactor(0.7)
                        Spacer()
                        Button { phoneSpectrum.toggle() } label: {
                            Image(systemName: "waveform").foregroundStyle(phoneSpectrum ? WaveDesign.accent : .white).frame(width: 40,height: 44)
                        }.accessibilityLabel(L("Визуализатор", "Visualizer"))
                        Menu {
                            if let original = player.originalBG {
                                Button(L("Сохранить оригинал фона", "Save original background")) { exportCover = original }
                            }
                            if let song = player.current, !song.phonePreview, song.file != nil {
                                Button(L("В плейлист", "Add to playlist")) { addToList = true }
                            }
                            Button(tools[0]) { tool = 0 }
                            Button(tools[1]) { tool = 1 }
                            Button(tools[2]) { editLyrics() }
                        } label: { WaveGlyph("dots",25).frame(width: 44,height: 44) }
                            .disabled(player.connectCommand != nil)
                    }.frame(height: 54).padding(.horizontal,-10).foregroundStyle(.white)
                    Spacer(minLength: 8)
                    let layout = wide ? AnyLayout(HStackLayout(spacing: 32)) : AnyLayout(VStackLayout(spacing: geo.size.height > 700 ? 43 : 16))
                    layout {
                        Sleeve(image: player.artwork ?? fallbackCover(player.current?.title ?? ""), edge: size, square: vinyl, playerCover: true, availableWidth: wide ? nil : geo.size.width,playing:player.playing)
                            .padding(.horizontal,originalLayout && !wide ? -21 : 0)
                        detail
                    }
                    Spacer(minLength: 8)
                    tray.padding(.bottom,8)
                }.padding(.horizontal,21).frame(minHeight: geo.size.height)
            }.scrollIndicators(.hidden)
        }.sheet(isPresented: Binding(get: { exportCover != nil }, set: { if !$0 { exportCover = nil } })) {
            if let exportCover { SaveBackup(file: exportCover) { _ in self.exportCover = nil } }
        }.fullScreenCover(isPresented: $phoneSpectrum) {
            GeometryReader { bounds in
                ScrollView {
                    theater(CGSize(width: bounds.size.width, height: max(480, bounds.size.height)), spectrum: true)
                        .frame(height: max(480, bounds.size.height))
                }
            }.background(Color.black).tint(WaveDesign.accent)
        }.background {
            if desktop { VinylSurface(name: geo.size.width > geo.size.height ? "pc_stage" : "pc_mobile") }
            else if vinyl { VinylSurface(name: "vinyl_hero") }
            else {
                GeometryReader { geo in
                    ZStack(alignment: .top) {
                        WaveDesign.base
                        if let art = player.artwork ?? fallbackCover(player.current?.title ?? "") {
                            let side = (geo.size.height+80)*0.65
                            Image(uiImage: art).resizable().scaledToFill().frame(width: side,height: side)
                                .blur(radius: 30).opacity(0.52).offset(y: -40)
                                .mask(LinearGradient(colors: [.black,.black.opacity(0.67),.clear],startPoint: .top,endPoint: .bottom))
                        }
                        WaveDesign.graphic("player_dots").resizable().frame(width: geo.size.width,height: geo.size.height)
                    }.frame(width: geo.size.width,height: geo.size.height)
                }.ignoresSafeArea()
            }
        }.onChange(of: player.current) { song in
            drag = nil
            if song == nil { dismiss() }
        }
        #if DEBUG && targetEnvironment(simulator)
        .onAppear { if ProcessInfo.processInfo.arguments.contains("--preview-expanded") { player.seek(38) } }
        #endif
    }
}

// The same Blackman window and logarithmic 40 Hz–16 kHz bands as src/sound.js.
// The decoder is isolated from SwiftUI. Keep only the frame around the playhead.
private actor SpectrumReader {
    private let window: [Double]
    private let ends: [Double]
    private var levels = [CGFloat](repeating: 0, count: 120)
    private var last = 0.0

    init(rate: Double) {
        let bin = 163840.0 / max(1,rate)
        ends = (0...120).map { min(2047, max(1, bin * pow(400.0,Double($0)/120.0))) }
        window = (0..<4096).map {
            let a = Double($0) * Double.pi / 2048
            return 0.42 - 0.5 * cos(a) + 0.08 * cos(2*a)
        }
    }

    func read(_ pcm: [Float]) -> [CGFloat] {
        let now = ProcessInfo.processInfo.systemUptime
        let dt = min(0.10, max(0, now-last))
        last = now
        guard !pcm.isEmpty else { return [] }
        var re = [Double](repeating: 0, count: 4096), im = re
        var j = 0
        for i in 0..<min(4096,pcm.count) {
            re[j] = Double(pcm[i]) * window[i]
            var bit = 2048
            while bit > 0 && (j & bit) != 0 { j ^= bit; bit >>= 1 }
            j ^= bit
        }
        var span = 2
        while span <= 4096 {
            let angle = -2 * Double.pi / Double(span)
            let cr = cos(angle), ci = sin(angle)
            for base in stride(from: 0, to: 4096, by: span) {
                var wr = 1.0, wi = 0.0
                for a in base..<(base+span/2) {
                    let b = a + span/2
                    let r = wr*re[b]-wi*im[b], z = wi*re[b]+wr*im[b]
                    re[b] = re[a]-r; im[b] = im[a]-z
                    re[a] += r; im[a] += z
                    (wr,wi) = (wr*cr-wi*ci,wi*cr+wr*ci)
                }
            }
            span *= 2
        }
        // Interpolate narrow bass bands instead of snapping whole groups to one FFT bin.
        func power(_ k: Int) -> Double { re[k]*re[k]+im[k]*im[k] }
        for i in levels.indices {
            let lower = ends[i], upper = ends[i+1]
            let center = (lower + upper) * 0.5
            let k = min(2046, Int(center))
            var energy = power(k) + (power(k+1) - power(k)) * (center - Double(k))
            if upper - lower > 1 {
                for j in Int(ceil(lower))..<Int(ceil(upper)) { energy = max(energy, power(j)) }
            }
            let bass = max(0, 1 - Double(i)/44)
            let db = 10*log10(max(1e-12,energy / 16777216))
            let value = min(1,max(0,(db+87-6*bass)/71))
            let target = value*value
            let old = Double(levels[i])
            let tau = target > old ? 0.035+0.055*bass : 0.17+0.14*bass
            levels[i] = CGFloat(old + (target-old)*(1-exp(-dt/tau)))
        }
        return levels
    }
}

private actor FileMeter {
    let file: AVAudioFile
    let buffer: AVAudioPCMBuffer
    let analyzer: SpectrumReader
    init?(_ url: URL) {
        guard let file = try? AVAudioFile(forReading: url),
              let pcm = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 4096) else { return nil }
        self.file = file
        buffer = pcm
        analyzer = SpectrumReader(rate: file.processingFormat.sampleRate)
    }
    func read(at time: Double) async -> [CGFloat] {
        let offset = max(0, Int64(time * file.processingFormat.sampleRate) - 2048)
        guard offset < file.length else { return [] }
        file.framePosition = offset
        do { try file.read(into: buffer, frameCount: 4096) } catch { return [] }
        guard let data = buffer.floatChannelData else { return [] }
        let channels = Int(buffer.format.channelCount)
        var mono = [Float](repeating: 0,count: Int(buffer.frameLength))
        for i in mono.indices {
            for c in 0..<channels { mono[i] += data[c][i] }
            mono[i] /= Float(channels)
        }
        return await analyzer.read(mono)
    }
}

struct StreamSpectrum: View {
    @ObservedObject var pc: PCModel
    @State private var bins = [CGFloat]()
    var body: some View {
        WaveBars(peaks: bins, position: pc.playhead, duration: pc.duration, spectrum: true)
            .task(id: pc.playing ? pc.current?.id : nil) {
                bins = []
                guard pc.playing, let meter = pc.meter else { return }
                var rate = 0.0
                var analyzer: SpectrumReader?
                while !Task.isCancelled {
                    let hz = meter.sampleRate
                    if hz > 0 {
                        if hz != rate { rate = hz; analyzer = SpectrumReader(rate: hz) }
                        let pcm = meter.samples.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
                        let next = await analyzer?.read(pcm) ?? []
                        if !Task.isCancelled { bins = next }
                    }
                    try? await Task.sleep(nanoseconds: 32_000_000)
                }
            }
    }
}

struct SpectrumView: View {
    @ObservedObject var player: Player
    @State private var bins = [CGFloat]()
    var body: some View {
        WaveBars(peaks: bins, position: player.elapsed, duration: player.length, spectrum: true)
            .task(id: (player.current?.file ?? "") + (player.playing ? "+" : "-")) {
                bins = []
                guard player.playing, let name = player.current?.file,
                      let reader = FileMeter(Player.folder.appendingPathComponent(name)) else { return }
                while !Task.isCancelled {
                    let result = await reader.read(at: player.elapsed)
                    guard !Task.isCancelled else { return }
                    bins = result
                    try? await Task.sleep(nanoseconds: 32_000_000)
                }
            }
    }
}
