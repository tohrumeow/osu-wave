import SwiftUI

struct PhoneIslandOptions: View {
    @AppStorage("islandShape") private var shape = 0
    @AppStorage("islandBG") private var bg = 1
    @AppStorage("islandArt") private var art = 1
    @AppStorage("islandText") private var text = 2
    @AppStorage("islandBars") private var bars = 1
    @AppStorage("islandMono") private var mono = false
    @AppStorage("islandButtons") private var buttons = false
    @AppStorage("islandHeight") private var height = 60.0
    private func row(_ title: String, _ choice: Binding<Int>, _ items: [String]) -> some View {
        VStack(alignment: .leading,spacing: 4) {
            Text(title).font(WaveDesign.font(13,650))
            HStack(spacing: 4) {
                ForEach(items.indices,id: \.self) { i in
                    Button { choice.wrappedValue = i } label: {
                        Text(items[i]).font(WaveDesign.font(12,650)).lineLimit(2).minimumScaleFactor(0.75)
                            .frame(maxWidth: .infinity,minHeight: 40)
                            .background(WaveGraphite(selected: choice.wrappedValue == i,radius: 9))
                    }.buttonStyle(.plain).accessibilityAddTraits(choice.wrappedValue == i ? .isSelected : [])
                }
            }
        }
    }
    var body: some View {
        let off = L("Выкл.","Off")
        VStack(spacing: 12) {
            row(L("Форма","Shape"),$shape,[L("Капсула","Capsule"),L("Скруглённая","Rounded"),L("Прямоугольник","Rectangle")])
            row(L("Фон","Background"),$bg,[L("Графит","Graphite"),L("Затемнение","Fade"),L("Обложка","Cover")])
            row(L("Превью","Preview"),$art,[off,L("Обложка","Cover"),L("С пластинкой","With vinyl")])
            row(L("Текст","Text"),$text,[off,L("Трек","Track"),L("Трек и артист","Track and artist")])
            row(L("Волна","Wave"),$bars,[off,L("Ход трека","Progress"),L("Визуализатор","Visualizer")])
            Toggle(L("Монохром","Monochrome"),isOn: $mono)
            Toggle(L("Все кнопки","All controls"),isOn: $buttons)
            Slider(value: $height,in: 52...86,step: 1).accessibilityLabel(L("Высота","Height"))
            Button(L("Сбросить","Reset")) {
                shape = 0; bg = 1; art = 1; text = 2; bars = 1; mono = false; buttons = false; height = 60
            }
        }.font(WaveDesign.font(14,650))
    }
}

struct PhoneIsland: View {
    @ObservedObject var player: Player
    @ObservedObject var pc: PCModel
    let image: UIImage?
    var demo = false
    var open: () -> Void = {}
    var skip: (Int) -> Void = { _ in }
    @AppStorage("islandShape") private var shape = 0
    @AppStorage("islandBG") private var bg = 1
    @AppStorage("islandArt") private var art = 1
    @AppStorage("islandText") private var text = 2
    @AppStorage("islandBars") private var bars = 1
    @AppStorage("islandMono") private var mono = false
    @AppStorage("islandButtons") private var buttons = false
    @AppStorage("islandHeight") private var height = 60.0
    @State private var expanded = false
    @State private var hidden = false
    @Environment(\.scenePhase) private var phase
    private var remote: Bool { pc.current != nil }
    private var playing: Bool { remote ? pc.playing : player.playing }
    private var title: String { pc.current?.title ?? player.current?.title ?? "osu!wave" }
    private var artist: String { pc.current?.artist ?? player.current?.artist ?? "Vinyl" }
    private var radius: CGFloat { shape == 0 ? CGFloat(height/2) : shape == 1 ? 14 : 0 }
    private var full: Bool { expanded || buttons }
    @ViewBuilder private var wave: some View {
        if bars == 2 && !remote && !demo && phase == .active && playing {
            SpectrumView(player: player)
        } else if bars != 0 || text == 0 && art == 0 {
            TimelineView(.periodic(from: .now,by: playing && !demo ? 0.5 : 60)) { _ in
                let time = remote ? pc.playhead : player.elapsed
                let length = remote ? pc.duration : player.length
                WaveBars(peaks: [0.2,0.5,0.8,0.4,0.7,1,0.6,0.35,0.7,0.55,0.25,0.5,0.65,0.8,0.55,0.25],
                         position: demo ? 0.42 : time,duration: demo ? 1 : length,spectrum: false)
            }
        }
    }
    private var label: some View {
        HStack(spacing: 7) {
            if art != 0 {
                ZStack(alignment: .leading) {
                    if art == 2 { WaveDesign.graphic("record_base").resizable().frame(width: 50,height: 36) }
                    Jacket(image: image,edge: 36)
                }
            }
            VStack(alignment: .leading,spacing: 0) {
                if text > 0 { Text(title).font(WaveDesign.font(14,740)) }
                if text == 2 { Text(artist).font(WaveDesign.font(11,550)).foregroundStyle(.white.opacity(0.8)) }
                wave.frame(height: text == 0 ? 32 : 16)
            }.lineLimit(1).frame(maxWidth: .infinity,alignment: .leading)
        }.frame(maxWidth: .infinity,minHeight: 44,alignment: .leading).contentShape(Rectangle())
    }
    private func transport(_ icon: String,_ name: String,_ action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: icon).frame(width: 40,height: 44).contentShape(Rectangle()) }
            .accessibilityLabel(name)
    }
    private var panel: some View {
        HStack(spacing: 0) {
            Button(action: open) { label }.accessibilityLabel(title + " · " + artist)
                .simultaneousGesture(DragGesture(minimumDistance: 10).onEnded { v in
                    guard !demo else { return }
                    if abs(v.translation.height) > abs(v.translation.width) {
                        height = min(86,max(52,height - Double(v.translation.height)))
                    } else if abs(v.translation.width) > 40 { skip(v.translation.width < 0 ? 1 : -1) }
                })
            if full { transport("backward.fill",L("Предыдущий трек","Previous track")) { skip(-1) }
                .disabled(remote ? pc.control : !player.canSkip) }
            transport(playing ? "pause.fill" : "play.fill",playing ? L("Пауза","Pause") : L("Играть","Play")) {
                if remote { pc.toggle() } else if playing { player.pause() } else { player.resume() }
            }.disabled(remote && (pc.control || !pc.ready))
            if full { transport("forward.fill",L("Следующий трек","Next track")) { skip(1) }
                .disabled(remote ? pc.control : !player.canSkip) }
            transport(full ? "xmark" : "ellipsis",full ? L("Скрыть","Hide") : L("Управление","Controls")) {
                if full { hidden = true; expanded = false } else { expanded = true }
            }
        }.buttonStyle(.plain).padding(.horizontal,12).frame(height: CGFloat(height))
            .background {
                WaveGraphite(radius: radius,panel: true)
                    .overlay {
                        if bg != 0, let image {
                            Image(uiImage: image).resizable().scaledToFill().opacity(0.44)
                                .mask(LinearGradient(colors: [bg == 1 ? .clear : .white,.white],startPoint: .leading,endPoint: .trailing))
                        }
                    }
            }.clipShape(RoundedRectangle(cornerRadius: radius,style: .continuous))
            .grayscale(mono ? 1 : 0).foregroundStyle(.white)
    }
    var body: some View {
        if hidden {
            Button { hidden = false } label: { Image(systemName: "waveform").frame(width: 58,height: 32).background(WaveGraphite(radius: 16)) }
                .accessibilityLabel(L("Капсула в библиотеке","Library island"))
        } else { panel.allowsHitTesting(!demo) }
    }
}
