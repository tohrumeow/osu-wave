import SwiftUI

struct TrackPanel: View {
    @ObservedObject var player: Player
    var section: Int = 0
    @State private var draft: Double?
    @State private var invalid = false
    @State private var charts: [Int:String]?
    private func time(_ seconds: Double) -> String {
        String(format: "%d:%02d",Int(seconds)/60,Int(seconds)%60)
    }
    var body: some View {
        VStack(spacing: 10) {
            if section == 0 {
                Toggle(L("Запомнить для трека","Remember for this track"),
                       isOn:Binding(get:{player.savedRate != nil},set:{player.saveTrackRate($0)}))
                    .font(WaveDesign.font(15,700)).frame(minHeight:62).tint(WaveDesign.accent)
                    .overlay(alignment:.top) { Divider() }
            }
            if section == 1 { HStack {
                Button("A  " + time(draft ?? player.segmentStart)) { draft = player.elapsed; invalid = false }
                Spacer()
                Button("B  " + (player.segmentEnd > 0 ? time(player.segmentEnd) : "—")) {
                    invalid = !player.setLoop(draft ?? player.segmentStart,player.elapsed)
                    if !invalid { draft = nil }
                }
                Spacer()
                Button("× A–B") { draft = nil; player.clearLoop(); invalid = false }
            }.monospacedDigit()
            if invalid { Text(L("Выберите фрагмент от секунды", "Choose a segment of at least one second")).font(.footnote) }
            }
            if section == 2, let charts {
                if charts.isEmpty && player.localHitID < 0 {
                    Text(L("Хитсаунды · нужен оригинал карты","Hitsounds · import the original map"))
                        .font(.footnote).foregroundStyle(.secondary)
                } else {
                    HStack {
                        Text(L("Хитсаунды","Hitsounds"))
                        Spacer()
                        Menu {
                            Button(L("Выкл.","Off")) { player.chooseLocalHits(-1) }
                            ForEach(charts.keys.sorted(),id:\.self) { id in
                                Button(charts[id] ?? "#\(id)") { player.chooseLocalHits(id) }
                            }
                        } label: {
                            Text(player.localHitID < 0 ? L("Выкл.","Off") : charts[player.localHitID] ?? L("Нет карты","Missing map"))
                                .lineLimit(1)
                        }
                    }
                }
            }
        }.buttonStyle(WaveAction()).font(.subheadline)
        .task(id:section) {
            guard section == 2, let song = player.current else { return }
            let rows = player.room?.library.songs ?? []
            let folder = Player.folder
            let matches = await Task.detached(priority:.utility) {
                RoomHits.choices(song,in:rows,folder:folder)
            }.value
            if !Task.isCancelled, player.current?.file == song.file { charts = matches }
        }
    }
}

private struct MarkerGroup: Decodable, Identifiable {
    let name: String
    struct Entry: Decodable, Identifiable { let id: String; let label: String }
    let items: [Entry]
    var id: String { name }
    static let all: [Self] = {
        guard let url = Bundle.main.url(forResource: "markers", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([MarkerGroup].self,from: data)) ?? []
    }()
}

private enum MarkerArt {
    static let originals = ["pippi","headphones","whitecat","pekora","frog","luna"]
    static func image(_ id: String, thumbnail: Bool) -> UIImage? {
        guard id != "line" else { return nil }
        if let n = originals.firstIndex(of:id), let sprite = UIImage(named:"seek-stickers")?.cgImage {
            let w = sprite.width/3, h = sprite.height/2
            guard let part = sprite.cropping(to:CGRect(x:CGFloat(w*(n%3)),y:CGFloat(h*(n/3)),width:CGFloat(w),height:CGFloat(h))) else { return nil }
            return UIImage(cgImage:part)
        }
        guard !id.isEmpty, id.range(of:"^[a-z0-9-]{1,48}$",options:.regularExpression) != nil,
              let file = Bundle.main.path(forResource: id,ofType:"png",inDirectory:thumbnail ? "markers/thumb" : "markers") else { return nil }
        return UIImage(contentsOfFile:file)
    }
}

struct MarkerSheet: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage("seekMarker") private var marker = "line"
    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns:[GridItem(.adaptive(minimum:54,maximum:76))],spacing:9) {
                    ForEach(MarkerGroup.all.flatMap(\.items)) { item in
                        Button {
                            marker = item.id
                            dismiss()
                        } label: {
                            Group {
                                if let image = MarkerArt.image(item.id,thumbnail:true) {
                                    Image(uiImage:image).resizable().scaledToFit()
                                } else { Rectangle().fill(WaveDesign.accent).frame(width:2,height:38) }
                            }.frame(maxWidth:.infinity).frame(height:50).padding(4)
                            .background(WaveGraphite(selected:marker == item.id,radius:10))
                        }.accessibilityLabel(item.label).accessibilityAddTraits(marker == item.id ? .isSelected : [])
                    }
                }.padding()
            }.navigationTitle(L("Маркер перемотки","Seek marker"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("OK") { dismiss() } }
        }.preferredColorScheme(.dark)
    }
}

struct MarkerButton: View {
    @AppStorage("seekMarker") private var marker = "line"
    @State private var open = false
    var body: some View {
        Button { open = true } label: { ToolLink(title:L("Маркер перемотки","Seek marker"),icon:"scope",value:marker == "line" ? L("Линия","Line") : marker) }.buttonStyle(.plain)
            .frame(minHeight:44).sheet(isPresented:$open) { MarkerSheet() }
    }
}

struct WaveHandle: View {
    let position: Double
    let duration: Double
    @AppStorage("seekMarker") private var id = "line"
    @State private var art: UIImage?
    var body: some View {
        GeometryReader { geo in
            let side = min(50,geo.size.width)
            let x = min(geo.size.width-side,max(0,geo.size.width*CGFloat(position/max(1,duration))-side/2))
            if let art {
                Image(uiImage:art).resizable().scaledToFit().frame(width:side,height:side)
                    .position(x:x+side/2,y:geo.size.height/2)
            } else {
                Rectangle().fill(WaveDesign.accent).frame(width:2)
                    .offset(x:min(geo.size.width-2,max(0,geo.size.width*CGFloat(position/max(1,duration)))))
            }
        }.task(id:id) { art = MarkerArt.image(id,thumbnail:false) }
        .allowsHitTesting(false).accessibilityHidden(true)
    }
}
