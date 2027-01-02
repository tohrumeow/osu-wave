import SwiftUI
import UniformTypeIdentifiers

struct SongRow: View {
    let song: Song
    var selected = false
    var body: some View {
        HStack(spacing:12) {
            SongThumbnail(file:song.file,title:song.title,edge:49)
            VStack(alignment:.leading,spacing:4) {
                Text(song.title).font(WaveDesign.font(16,720)).foregroundStyle(selected ? WaveDesign.accent : .white)
                Text(song.artist).font(WaveDesign.font(13)).foregroundStyle(WaveDesign.muted)
            }.lineLimit(1)
            Spacer()
        }.frame(minHeight:60).contentShape(Rectangle())
    }
}

struct MobileQueue: View {
    @ObservedObject var player:Player
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ScrollView {
            if player.following, let room = player.room {
                GuestList(room:room)
            } else {
                LazyVStack(spacing:3) {
                    ForEach(player.queue.indices,id:\.self) { i in
                        let song = player.queue[i]
                        Button { player.chooseQueued(i); dismiss() } label: {
                            SongRow(song:song,selected:song.file == player.current?.file)
                        }.buttonStyle(.plain)
                    }
                }
            }
        }
    }
}

private struct GuestList: View {
    @ObservedObject var room:ListeningRoom
    var body: some View {
        if let page = room.page, let wire = room.wire {
            VStack {
                ForEach(page.items.indices,id:\.self) { i in
                    let row = page.items[i]
                    HStack {
                        SongRow(song:Song(title:row.title,artist:row.artist,file:room.library.file(row.setId)))
                        if room.canQueue { Button { room.enqueue(row) } label: { Image(systemName:"plus").frame(width:44,height:44) } }
                        if room.permit { Button { room.pick(row) } label: { Image(systemName:"play.fill").frame(width:44,height:44) } }
                    }
                }
                if page.total > 4 {
                    HStack {
                        Button { wire.requestPage(page.start/4-1) } label: { WaveGlyph("back") }.disabled(page.start == 0)
                        Spacer()
                        Text("\(page.start+1)–\(page.start+page.items.count) / \(page.total)")
                        Spacer()
                        Button { wire.requestPage(page.start/4+1) } label: { WaveGlyph("right") }.disabled(page.start+4 >= page.total)
                    }.buttonStyle(WaveAction())
                }
            }
        } else { Text(L("Очередь пуста","No tracks scheduled")).foregroundStyle(.secondary) }
    }
}

private struct TimedLine {
    let time:Double
    let text:String
    var words:[(Double,Int)] = []
    static func parse(_ raw:String) -> [TimedLine] {
        let stamp = try? NSRegularExpression(pattern:#"\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]"#)
        let token = try? NSRegularExpression(pattern:#"<(\d{1,3}):(\d{2}(?:\.\d{1,3})?)>"#)
        guard let stamp,let token else { return [] }
        func seconds(_ m:NSTextCheckingResult,_ s:NSString) -> Double {
            (Double(s.substring(with:m.range(at:1))) ?? 0)*60 + (Double(s.substring(with:m.range(at:2))) ?? 0)
        }
        var result:[TimedLine] = []
        for source in raw.components(separatedBy:.newlines) {
            let input = source as NSString
            let range = NSRange(location:0,length:input.length)
            let value = stamp.stringByReplacingMatches(in:source,range:range,withTemplate:"").trimmingCharacters(in:.whitespaces) as NSString
            var words:[(Double,Int)] = [], plain = "", last = 0
            for tag in token.matches(in:value as String,range:NSRange(location:0,length:value.length)) {
                plain += value.substring(with:NSRange(location:last,length:tag.range.location-last))
                words.append((seconds(tag,value),plain.count))
                last = NSMaxRange(tag.range)
            }
            plain += value.substring(from:last)
            for tag in stamp.matches(in:source,range:range) {
                result.append(TimedLine(time:seconds(tag,input),text:plain.isEmpty ? "♪" : plain,words:words))
            }
        }
        return result.sorted { $0.time < $1.time }
    }
}

struct MobileLyrics: View {
    @ObservedObject var player:Player
    let artist:String
    let title:String
    let key:String
    @Binding var lyrics:String
    @AppStorage("lyricsMode") private var display = 1
    @AppStorage("lyricsSize") private var scale = 100.0
    @AppStorage("lyricsFont") private var font = 0
    @AppStorage("lyricsTone") private var tone = 0
    @AppStorage("lyricsAuto") private var auto = true
    @AppStorage("lyricsBackup") private var backup = true
    @AppStorage("lyricsArt") private var art = 100.0
    @AppStorage("lyricsShape") private var shape = 1
    @AppStorage("lyricsMeter") private var hideMeter = false
    @AppStorage("lyricsPair") private var paired = false
    @State private var version=0
    @State private var alternative=""
    @State private var markRows=[String]()
    @State private var marks=[Double]()
    private var currentKey:String {version==0 ? key : key+".v"+String(version)}
    private var draft:Binding<String>{
        Binding(get:{version==0 ? lyrics : alternative},set:{ value in
            let trimmed=String(value.prefix(50000))
            if version==0 {lyrics=trimmed} else {alternative=trimmed;UserDefaults.standard.set(trimmed,forKey:currentKey)}
        })
    }
    private func startMark(){
        marks=[]
        markRows=(lines.isEmpty ? draft.wrappedValue.components(separatedBy:.newlines) : lines.map(\.text)).filter{!$0.isEmpty}
        settings=false
    }
    private func stamp(){
        let pos=max(0,player.elapsed-offset)
        guard pos>(marks.last ?? -1),marks.count<markRows.count else {return}
        marks.append(pos)
        if marks.count==markRows.count {
            let stamped: [String] = zip(marks, markRows).map { pair -> String in
                let seconds = Int(pair.0)
                let millis = Int(pair.0 * 1000.0) % 1000
                let prefix = String(format: "[%02d:%02d.%03d]", seconds / 60, seconds % 60, millis)
                return prefix + pair.1
            }
            let text = stamped.joined(separator: "\n")
            if text.count<=50000 {draft.wrappedValue=text}
            marks=[];markRows=[];render()
        }
    }
    @State private var settings = false
    @State private var offset = 0.0
    @State private var importing = false
    @State private var lines:[TimedLine] = []
    private var modes:[String] {[L("Строки","Lines"),L("Караоке","Karaoke"),L("Фокус","Focus"),L("Весь текст","Read")]}
    private var ink:Color {[WaveDesign.accent,.white,.mint,.cyan,.orange,.purple][tone]}
    private var lineFont:Font {
        let size = CGFloat(scale) * 0.25
        return font == 0 ? WaveDesign.font(size,730) : .system(size:size,weight:.bold,design:font == 1 ? .default : font == 2 ? .serif : .monospaced)
    }
    private var options: some View {
        ScrollView {
            VStack(spacing:14) {
                Picker(L("Шрифт","Font"),selection:$font) {
                    ForEach(Array(["Manrope","System","Serif","Mono"].enumerated()),id:\.offset){ i,s in Text(s).tag(i) }
                }.pickerStyle(.segmented)
                HStack { Text("\(Int(scale))%");Slider(value:$scale,in:80...125,step:5) }
                HStack {
                    ForEach(0..<6,id:\.self) { i in
                        Button {tone=i} label:{
                            Circle().fill([WaveDesign.accent,Color.white,.mint,.cyan,.orange,.purple][i])
                                .frame(width:28,height:28).overlay{if tone==i {Image(systemName:"checkmark").foregroundColor(.black)}}
                        }.frame(maxWidth:.infinity,minHeight:44)
                    }
                }
                Picker(L("Обложка","Cover"),selection:$shape){
                    Text("▣").tag(0);Text("▢").tag(1);Text("○").tag(2)
                }.pickerStyle(.segmented)
                HStack {Text(L("Превью","Artwork"));Slider(value:$art,in:70...100,step:5)}
                Toggle(L("Скрыть визуализатор","Hide visualizer"),isOn:$hideMeter)
                Toggle(L("Искать автоматически","Automatic lookup"),isOn:$auto)
                Toggle(L("Дополнительно искать в Lyrics.ovh","Fallback to Lyrics.ovh"),isOn:$backup)
                Picker(L("Версия текста","Text"),selection:$version){
                    Text(L("Оригинал","Original")).tag(0);Text(L("Ромадзи","Romaji")).tag(1)
                    Text(L("Английский","English")).tag(2);Text(L("Русский","Russian")).tag(3)
                }.onChange(of:version){_ in
                    alternative=UserDefaults.standard.string(forKey:currentKey) ?? "";render()
                }
                if version != 0 {Toggle(L("Вместе с оригиналом","Show original"),isOn:$paired)}
                Button(L("Разметить строки","Tap to time lines")){startMark()}.disabled(draft.wrappedValue.isEmpty)
                Button(L("Убрать текст","Remove text")){draft.wrappedValue="";render();settings=false}
                Button(L("Загрузить LRC или TXT","Import LRC or TXT")){importing=true}
                Button(L("Сбросить метки","Clear timing")){
                    draft.wrappedValue=lines.map(\.text).joined(separator:"\n"); render();settings=false
                }.disabled(lines.isEmpty)
                Button(L("Сбросить оформление","Reset style")){font=0;scale=100;tone=0;display=1;offset=0;art=100;shape=1;hideMeter=false}
            }.buttonStyle(WaveAction()).padding(.vertical,8)
        }
    }
    private var lyricTools: some View {
        HStack(spacing:6) {
            Menu {
                ForEach(modes.indices,id:\.self) { i in Button(modes[i]) {display=i} }
            } label:{ Text(modes[display]+" ⌄").lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth:.infinity,minHeight:44).background(WaveGraphite()) }
            Button("−0.1"){ offset=max(-30,offset-0.1) }.frame(width:44,height:44).background(WaveGraphite())
            Text(String(format:"%+.1f",offset)).font(.caption.monospacedDigit()).frame(minWidth:36)
            Button("+0.1"){ offset=min(30,offset+0.1) }.frame(width:44,height:44).background(WaveGraphite())
            Button("Aa"){settings.toggle()}.frame(width:44,height:44).background(WaveGraphite(selected:settings))
        }.font(.subheadline.bold()).foregroundStyle(.white)
    }
    @State private var editing = false
    @State private var controls = false
    @State private var current = -1
    @State private var fill = 0
    private func render() {
        lines = TimedLine.parse(draft.wrappedValue)
        if paired && version != 0 {
            let original=TimedLine.parse(lyrics)
            lines=lines.enumerated().map { i,line in
                guard original.indices.contains(i) else {return line}
                return TimedLine(time:line.time,text:line.text+"\n"+original[i].text,words:line.words)
            }
        }
        current = -1
        editing = draft.wrappedValue.isEmpty
    }
    private func sync() {
        guard !lines.isEmpty else { return }
        let pos = player.elapsed - offset
        var left = 0, right = lines.count
        while left < right {
            let m = (left+right)/2
            if lines[m].time <= pos { left = m+1 } else { right = m }
        }
        let i = left-1
        if current != i { current = i }
        guard i >= 0 else { return }
        let row = lines[i]
        let end = left < lines.count ? lines[left].time : player.length
        let ratio = min(1,max(0,(pos-row.time)/max(0.01,end-row.time)))
        let n = row.words.isEmpty ? Int(ceil(ratio*Double(row.text.count))) :
            (row.words.first(where:{ $0.0 > pos })?.1 ?? row.text.count)
        if fill != n { fill = n }
    }
    var body: some View {
        VStack {
            HStack {
                if let song = player.current {
                    SongThumbnail(file:song.file,title:song.title,edge:CGFloat(art)*0.54)
                        .clipShape(RoundedRectangle(cornerRadius:shape==0 ? 0 : shape==1 ? 9 : 30))
                    VStack(alignment:.leading){Text(song.title).bold();Text(song.artist).foregroundStyle(.secondary)}
                        .lineLimit(1).frame(maxWidth:.infinity,alignment:.leading)
                }
                Button(editing ? L("Готово","Done") : L("Изменить","Edit")) {
                    settings=false
                    if editing { render() } else { editing = true }
                }.buttonStyle(WaveAction())
            }
            lyricTools
            if !markRows.isEmpty {
                Button(action:stamp){
                    VStack{Text("\(marks.count+1) / \(markRows.count)");Text(markRows[min(markRows.count-1,marks.count)]).font(lineFont)}.frame(maxWidth:.infinity,minHeight:140)
                }.buttonStyle(WaveAction())
                Button(L("Отмена","Cancel")){markRows=[];marks=[]}
                Spacer()
            } else if settings { options } else if editing {
                if version==0 && lyrics.isEmpty {
                    FindLyricsButton(artist:artist,title:title,lyrics:$lyrics) { render() }
                    Text(L("Или вставь текст песни","Or paste lyrics")).foregroundStyle(.secondary)
                }
                TextEditor(text:draft).scrollContentBackground(.hidden)
            } else {
                ScrollViewReader { reader in
                    ScrollView {
                        if lines.isEmpty { Text(draft.wrappedValue).frame(maxWidth:.infinity,alignment:.leading) }
                        else {
                            LazyVStack(alignment:.leading,spacing:20) {
                                ForEach(lines.indices,id:\.self) { i in
                                    let value = lines[i].text
                                    Group {
                                        if display==3 {Text(value)}
                                        else if current == i {
                                            if display==1 {(Text(String(value.prefix(fill))).foregroundColor(ink) + Text(String(value.dropFirst(fill))))}
                                            else {Text(value).foregroundColor(ink)}
                                        } else { Text(value).foregroundStyle(WaveDesign.muted).opacity(display==2 ? 0.44 : 1) }
                                    }.id(i).onLongPressGesture{if !player.following {player.seek(max(0,lines[i].time+offset))}}
                                }
                            }.padding(.vertical,180)
                        }
                    }.font(lineFont).contentShape(Rectangle())
                    .onTapGesture { withAnimation { controls.toggle() } }
                    .onChange(of:current) { i in
                        if i >= 0 && display != 3 { withAnimation(.easeInOut(duration:0.3)) { reader.scrollTo(i,anchor:.center) } }
                    }
                    .task(id:lines.isEmpty) {
                        guard !lines.isEmpty else { return }
                        while !Task.isCancelled {
                            sync()
                            try? await Task.sleep(nanoseconds:player.playing ? 90_000_000 : 450_000_000)
                        }
                    }
                }
                if controls {
                    HStack(spacing:32) {
                        Button { player.skip(-1) } label: { Image(systemName:"backward.end.fill") }.disabled(!player.canSkip)
                        Button { player.playing ? player.pause() : player.resume() } label: { Image(systemName:player.playing ? "pause.fill" : "play.fill") }
                        Button { player.skip(1) } label: { Image(systemName:"forward.end.fill") }.disabled(!player.canSkip)
                    }.buttonStyle(WaveAction())
                }
            }
        }.padding(.horizontal,18).onAppear { offset=UserDefaults.standard.double(forKey:key+".offset");render() }
            .onChange(of:paired){ _ in render() }
            .onChange(of:offset){UserDefaults.standard.set($0,forKey:key+".offset")}
            .fileImporter(isPresented:$importing,allowedContentTypes:[.plainText,.data]){ result in
                guard let url=try? result.get(),url.startAccessingSecurityScopedResource() else { return }
                defer { url.stopAccessingSecurityScopedResource() }
                guard let bytes=try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize, bytes<=200000,
                      let text=try? String(contentsOf:url,encoding:.utf8),text.count<=50000 else { return }
                draft.wrappedValue=text;settings=false;render()
            }
            .onChange(of:lyrics) { value in UserDefaults.standard.set(String(value.prefix(50000)),forKey:key) }
    }
}

struct AddToList: View {
    let song:Song
    let lists:[Playlist]
    let music:[Song]
    let append:(Song,Int)->Void
    let save:(Playlist)->Bool
    @Environment(\.dismiss) private var dismiss
    @State private var create = false
    @State private var added = false
    var body: some View {
        NavigationStack {
            ScrollView {
                Button { create = true } label: { ConnectRow(title:L("Новый плейлист","New playlist"),icon:"plus") }
                LazyVGrid(columns:[GridItem(.adaptive(minimum:130),spacing:14)],spacing:16) {
                    let index = Catalog.Index(music)
                    ForEach(lists.indices,id:\.self) { i in
                        if lists[i].desktopLikes != true {
                            Button { append(song,i); dismiss() } label: {
                                VStack(alignment:.leading) {
                                    PlaylistCover(list:lists[i],index:index,revision:0)
                                    Text(lists[i].name).font(WaveDesign.font(15,700)).lineLimit(1)
                                }
                            }
                        }
                    }
                }
            }.buttonStyle(.plain).padding(.horizontal).background(WaveDesign.base)
            .navigationTitle(L("В плейлист","Add to playlist")).navigationBarTitleDisplayMode(.inline)
            .fullScreenCover(isPresented:$create,onDismiss:{ if added { dismiss() } }) {
                LocalPlaylistEditor(music:music,initial:song) { item in
                    let ok = save(item)
                    added = ok
                    return ok
                }
            }
        }.preferredColorScheme(.dark)
    }
}
