import SwiftUI
import UniformTypeIdentifiers
import CryptoKit

struct PlaylistCover: View {
    let list: Playlist
    let index: Catalog.Index
    let revision: Int
    @State private var images: [UIImage] = []

    static func url(_ list: Playlist) -> URL {
        // Keep artwork separate from imported map covers. No user text in file paths.
        let key = [list.name, list.songs.first?.title ?? "", String(list.songs.count)].joined(separator: "\n")
        let name = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        return Player.folder.appendingPathComponent("playlist-" + name + ".jpg")
    }
    var body: some View {
        Color.white.opacity(0.06).aspectRatio(1, contentMode: .fit)
            .overlay {
                GeometryReader { geo in
                    let edge = geo.size.width / (images.count > 1 ? 2 : 1)
                    if images.isEmpty {
                        WaveGlyph("playlists", 32).foregroundStyle(WaveDesign.muted)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        ForEach(0..<(images.count > 1 ? 4 : 1), id: \.self) { i in
                            Image(uiImage: images[i % images.count]).resizable().scaledToFill()
                                .frame(width: edge, height: edge).clipped()
                                .offset(x: CGFloat(i % 2)*edge, y: CGFloat(i / 2)*edge)
                        }
                    }
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 13))
            .task(id: revision) {
                let custom = Self.url(list)
                let paths = list.songs.prefix(4).compactMap { index.resolve($0).file }
                let loaded = await Task.detached(priority: .utility) { () -> [UIImage] in
                    if let image = UIImage(contentsOfFile: custom.path) { return [image] }
                    return paths.compactMap { Art.cover(for: Player.folder.appendingPathComponent($0)) }
                }.value
                if !Task.isCancelled { images = loaded }
            }
    }
}

struct PlaylistGallery: View {
    @ObservedObject var pc:PCModel
    @ObservedObject var player:Player
    @State private var desktopSource = false
    let lists: [Playlist]
    let index: Catalog.Index
    let current: Int
    let select: (Int) -> Void
    let add: () -> Void
    let music: [Song]
    let saveList: (Playlist) -> Bool
    @State private var creating = false
    @Environment(\.dismiss) private var dismiss
    @State private var target: URL?
    @State private var choosing = false
    @State private var revision = 0
    @State private var failed = false
    @AppStorage("vinylStyle") private var vinyl = false
    @AppStorage("desktopStyle") private var desktop = WaveDesign.initialDesktop

    private func pick(_ id: Int) { dismiss(); select(id) }
    private func save(_ url: URL) {
        guard let target else { return }
        Task {
            let ok = await Task.detached(priority: .userInitiated) {
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                      size <= 16 << 20, let data = try? Data(contentsOf: url),
                      let image = Art.thumbnail(data, edge: 800) else { return false }
                do { try image.write(to: target, options: .atomic); return true }
                catch { return false }
            }.value
            if ok { revision += 1 } else { failed = true }
        }
    }
    private func tile(_ i: Int) -> some View {
        let item = lists[i]
        let title = item.desktopLikes == true ? PCText.favorites : item.name
        return VStack(spacing: 5) {
            Button { pick(i) } label: {
                PlaylistCover(list: item, index: index, revision: revision)
                    .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(current == i ? WaveDesign.accent : .clear, lineWidth: 2))
            }.accessibilityLabel(title)
            HStack(spacing: 0) {
                Button { pick(i) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(WaveDesign.font(14, 730)).lineLimit(1)
                        Label(String(item.songs.count), systemImage: "music.note").font(.caption).foregroundStyle(WaveDesign.muted)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }
                Menu {
                    Button(L("Выбрать обложку", "Choose cover")) {
                        target = PlaylistCover.url(item)
                        choosing = true
                    }
                    Button(L("Обложки треков", "Use track artwork")) {
                        try? FileManager.default.removeItem(at: PlaylistCover.url(item))
                        revision += 1
                    }
                } label: { WaveGlyph("palette", 19).frame(width: 42, height: 44) }
                    .accessibilityLabel(L("Выбрать обложку", "Choose cover"))
            }
        }
    }
    var body: some View {
        VStack(spacing: 14) {
            HStack {
                Button { dismiss() } label: { WaveGlyph("back").frame(width: 44,height: 44) }
                Text(L("Плейлисты", "Playlists")).font(WaveDesign.font(19, 730))
                Spacer()
                Button { dismiss(); add() } label: { WaveGlyph("import").frame(width: 44, height: 44) }
                    .accessibilityLabel(L("Импортировать файлы", "Import files"))
            }
            HStack(spacing:10) {
                Button { desktopSource = false } label: {
                    Label(UIDevice.current.userInterfaceIdiom == .pad ? L("Планшет","Tablet") : L("Телефон","Phone"),systemImage:"iphone").frame(maxWidth:.infinity)
                }.buttonStyle(WaveAction(selected:!desktopSource))
                Button { desktopSource = true } label: {
                    Label(L("ПК","PC"),systemImage:"desktopcomputer").frame(maxWidth:.infinity)
                }.buttonStyle(WaveAction(selected:desktopSource))
            }
            if desktopSource {
                DesktopGallery(pc:pc,player:player)
            } else {
            HStack(spacing: 12) {
                Button { pick(-1) } label: { Label(L("Вся музыка", "All music"), systemImage: "music.note.list").frame(maxWidth: .infinity, minHeight: 46)
                    .foregroundStyle(.white).background(WaveGraphite(selected: current == -1)) }
                Button { pick(-2) } label: { Label(L("Любимые", "Favorites"), systemImage: "heart").frame(maxWidth: .infinity, minHeight: 46)
                    .foregroundStyle(.white).background(WaveGraphite(selected: current == -2)) }
            }.font(WaveDesign.font(14, 700)).lineLimit(1).minimumScaleFactor(0.72)
            Button { creating = true } label: {
                Label(L("Новый плейлист", "New playlist"), systemImage: "plus")
                    .foregroundStyle(WaveDesign.accent).frame(maxWidth: .infinity, minHeight: 44)
            }.background(WaveGraphite()).fullScreenCover(isPresented: $creating) {
                LocalPlaylistEditor(music: music, save: saveList)
            }
            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 130, maximum: 215), spacing: 16)], spacing: 18) {
                    ForEach(lists.indices, id: \.self) { i in tile(i) }
                }
                if lists.isEmpty {
                    Button(L("Импортировать файлы", "Import files")) { dismiss(); add() }
                        .buttonStyle(WaveAction(selected:true)).padding()
                }
            }
            }
        }.buttonStyle(.plain).foregroundStyle(.white).padding(18)
            .background(WaveDesign.base.ignoresSafeArea())
            .fileImporter(isPresented: $choosing, allowedContentTypes: [.image]) { result in
                if let url = try? result.get() { save(url) }
            }
            .alert(L("Ошибка сохранения обложки", "Could not save artwork"), isPresented: $failed) { Button("OK") {} }
    }
}

struct LocalPlaylistEditor: View {
    let music: [Song]
    let save: (Playlist) -> Bool
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var search = ""
    @State private var cover:Data?
    @State private var choosingCover = false
    @State private var processing = false
    @State private var selected: [Song]
    init(music: [Song], initial: Song? = nil, save: @escaping (Playlist) -> Bool) {
        self.music = music
        self.save = save
        _selected = State(initialValue: initial.map { [$0] } ?? [])
    }
    @State private var failed = false
    private var name: String { String(title.trimmingCharacters(in: .whitespacesAndNewlines).prefix(54)) }
    var body: some View {
        NavigationStack {
            List {
                HStack(spacing:14) {
                    Button { choosingCover = true } label: {
                        if let cover,let image = UIImage(data:cover) {
                            Image(uiImage:image).resizable().scaledToFill().frame(width:84,height:84).clipShape(RoundedRectangle(cornerRadius:12))
                        } else {
                            Image(systemName:"photo.badge.plus").frame(width:84,height:84).background(WaveGraphite())
                        }
                    }.buttonStyle(.plain)
                    TextField(L("Название", "Name"), text:$title).padding(12).background(WaveGraphite())
                }
                Section(L("В порядке выбора", "In selection order") + " · \(selected.count)") {
                    ForEach(music.indices, id: \.self) { i in
                        let song = music[i]
                        if song.file != nil && (search.isEmpty || (song.title + " " + song.artist).localizedCaseInsensitiveContains(search)) {
                            let position = selected.firstIndex { $0.file == song.file }
                            Button {
                                if let position { selected.remove(at: position) }
                                else { selected.append(song) }
                            } label: {
                                HStack {
                                    SongRow(song:song,selected:position != nil)
                                    Image(systemName:position == nil ? "plus" : "checkmark").foregroundStyle(WaveDesign.accent).frame(width:44,height:44)
                                }
                            }
                        }
                    }
                }
            }.listStyle(.plain).scrollContentBackground(.hidden).background(WaveDesign.base).searchable(text:$search)
            .fileImporter(isPresented:$choosingCover,allowedContentTypes:[.image]) { result in
                guard let url = try? result.get() else { return }
                processing = true
                Task {
                    cover = await Task.detached(priority:.utility) {
                        let access = url.startAccessingSecurityScopedResource()
                        defer { if access { url.stopAccessingSecurityScopedResource() } }
                        guard let size = try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize,size <= 16 << 20,
                              let data = try? Data(contentsOf:url) else { return nil as Data? }
                        return Art.thumbnail(data,edge:800)
                    }.value
                    processing = false
                }
            }
            .navigationTitle(L("Новый плейлист", "New playlist"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L("Отмена", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L("Создать", "Create")) {
                        let item = Playlist(name:name,songs:selected)
                        if save(item) {
                            if let cover { try? cover.write(to:PlaylistCover.url(item),options:.atomic) }
                            dismiss()
                        }
                        else { failed = true }
                    }.disabled(name.isEmpty || processing)
                }
            }
            .alert(L("Не удалось сохранить плейлист", "Could not save playlist"), isPresented: $failed) { Button("OK") {} }
        }
    }
}
