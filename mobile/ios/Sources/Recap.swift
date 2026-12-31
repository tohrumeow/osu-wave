import SwiftUI
import WebKit

// Count actual player runs only. Never infer full listens from the old start counter.
final class Recap {
    private var key = ""
    private var title = ""
    private var artist = ""
    private var owner = 0
    private var duration = 0.0
    private var heard = 0.0
    private var media = 0.0
    private var rate = 1.0
    private var last: TimeInterval?
    private var counted = false
    private var jumped = false
    private static let utc: Calendar = {
        var c = Calendar(identifier:.gregorian)
        c.timeZone = TimeZone(secondsFromGMT:0)!
        return c
    }()
    static func begin(_ year:Int, month:Int = 1, day:Int = 1) -> TimeInterval {
        utc.date(from:DateComponents(year:year,month:month,day:day))!.timeIntervalSince1970
    }
    static func year(at time:TimeInterval) -> Int {
        utc.component(.year,from:Date(timeIntervalSince1970:time))
    }
    static func winter(_ from:TimeInterval,_ to:TimeInterval) -> Double {
        max(0,min(begin(2027,day:2),to)-max(begin(2026,month:12,day:30),from))
    }
    static func prefix(_ id:Int) -> String { "waveRecap.\(id)." }
    func start(_ song:Song, length:Double, account:Int, segment:Bool) {
        guard let file = song.file, song.phonePreview != true, length.isFinite, length >= 1 else { return }
        key = file
        title = song.title
        artist = song.artist
        owner = account
        duration = length
        counted = false
        jumped = segment
        heard = 0
        media = 0
        last = nil
    }
    func seek() { jumped = true }
    func tick(_ playing:Bool, speed:Double, account:Int) {
        guard !key.isEmpty else { return }
        guard owner == account else { key = ""; last = nil; return }
        let now = ProcessInfo.processInfo.systemUptime
        defer { last = playing ? now : nil; rate = speed }
        guard let last, now > last else { return }
        let delta = min(now-last, duration/max(0.25,rate))
        heard += delta
        media += delta*rate
        let p = UserDefaults.standard
        let prefix = Self.prefix(owner)
        let end = Date().timeIntervalSince1970, start = end-delta
        let year = Self.year(at:end.nextDown)
        let jan = Self.begin(year)
        if start < jan {
            let prev = prefix + "\(year-1).seconds"
            p.set(p.double(forKey:prev)+jan-start,forKey:prev)
        }
        let y = prefix + "\(year)."
        p.set(p.double(forKey:y+"seconds")+end-max(jan,start),forKey:y+"seconds")
        let holiday = Self.winter(start,end)
        if holiday > 0 { p.set(min(900,p.double(forKey:prefix+"winter")+holiday),forKey:prefix+"winter") }
        guard !counted, heard >= min(30,duration*0.5) else { return }
        counted = true
        var recent = p.stringArray(forKey:prefix+"recent") ?? []
        recent.insert(key,at:0)
        p.set(Array(recent.prefix(100)),forKey:prefix+"recent")
        let track = y+"track."+key
        let count = p.integer(forKey:track)+1
        p.set(count,forKey:track)
        for k in [y+"plays",prefix+"lifetime"] { p.set(p.integer(forKey:k)+1,forKey:k) }
        if count > p.integer(forKey:y+"peak") {
            p.set(key,forKey:y+"file")
            p.set(count,forKey:y+"peak")
            p.set(title,forKey:y+"title")
            p.set(artist,forKey:y+"artist")
        }
    }
    func finish(_ natural:Bool, account:Int) {
        tick(false,speed:1,account:account)
        defer { key = ""; last = nil }
        guard !key.isEmpty, natural, !jumped, counted, media >= duration*0.97 else { return }
        let p = UserDefaults.standard, prefix = Self.prefix(owner)
        let name = prefix+"full."+key
        let count = min(100,p.integer(forKey:name)+1)
        p.set(count,forKey:name)
        if count == 100 { p.set(true,forKey:prefix+"replay") }
    }
}

// Same offline canvas as Android. No script message handler or remote page.
private struct WrappedCanvas: UIViewRepresentable {
    let web:WKWebView
    func makeUIView(context:Context)->WKWebView { web.scrollView.isScrollEnabled=false;return web }
    func updateUIView(_ uiView:WKWebView,context:Context) {}
    static func dismantleUIView(_ uiView:WKWebView,coordinator:()){uiView.stopLoading()}
}

private struct WrappedCard: View {
    let year:Int
    let owner:Int
    let total:CloudSummary.Year?
    let cut:Bool
    @State private var web=WKWebView()
    @State private var ready=false
    @State private var exporting:URL?
    @State private var issue=false
    private func render() async {
        ready=false;issue=false
        guard let url=Bundle.main.url(forResource:"poster",withExtension:"html") else {issue=true;return}
        web.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())
        let prefix=Recap.prefix(owner)+"\(year)."
        let prefs=UserDefaults.standard
        let minutes=Int((total?.seconds ?? prefs.double(forKey:prefix+"seconds"))/60)
        let plays=total?.plays ?? prefs.integer(forKey:prefix+"plays")
        let time=(minutes>=60 ? String(minutes/60)+L(" ч "," h ") : "")+String(minutes%60)+L(" мин"," min")
        var rows=[[String:Any]]()
        if let total {
            for item in total.top.prefix(5) {
                guard !Task.isCancelled else {return}
                var row:[String:Any]=["title":item.title,"artist":item.artist,"plays":item.plays]
                if rows.count<3,item.set>0,let cover=URL(string:"https://assets.ppy.sh/beatmaps/\(item.set)/covers/list@2x.jpg"),
                   let (data,_)=try? await URLSession.shared.data(for:URLRequest(url:cover,timeoutInterval:4)),
                   data.count<=1048576,let thumb=Art.thumbnail(data,edge:320) {
                    row["art"]="data:image/jpeg;base64,"+thumb.base64EncodedString()
                }
                rows.append(row)
            }
        } else if let title=prefs.string(forKey:prefix+"title") {
            var row:[String:Any]=["title":title,"artist":prefs.string(forKey:prefix+"artist") ?? "","plays":prefs.integer(forKey:prefix+"peak")]
            if let file=prefs.string(forKey:prefix+"file"),let data=Art.cover(for:Player.folder.appendingPathComponent(file))?.jpegData(compressionQuality:0.9) {
                row["art"]="data:image/jpeg;base64,"+data.base64EncodedString()
            }
            rows.append(row)
        }
        let info:[String:Any]=["time":time,"locale":L("ru","en"),"plays":plays,"songs":rows]
        do {
            let payload=try JSONSerialization.data(withJSONObject:info).base64EncodedString()
            for _ in 0..<100 {
                try await Task.sleep(nanoseconds:50_000_000)
                if !web.isLoading { break }
            }
            try Task.checkCancellation()
            _ = try await web.evaluateJavaScript("renderPoster('\(payload)',\(cut)); true")
            for _ in 0..<80 {
                try await Task.sleep(nanoseconds:50_000_000)
                if web.title=="ready-\(cut)" {ready=true;return}
            }
            issue=true
        } catch { if !Task.isCancelled {issue=true} }
    }
    private func save() async {
        do {
            guard let text=try await web.evaluateJavaScript("ctx.canvas.toDataURL('image/png').split(',')[1]") as? String,
                  text.count<10000000,let data=Data(base64Encoded:text),data.starts(with:[137,80,78,71]) else {issue=true;return}
            let file=FileManager.default.temporaryDirectory.appendingPathComponent("osu!wave Wrapped \(year).png")
            try data.write(to:file,options:.atomic);exporting=file
        }catch{issue=true}
    }
    var body: some View {
        VStack {
            WrappedCanvas(web:web).aspectRatio(0.8,contentMode:.fit).allowsHitTesting(false)
                .opacity(ready ? 1 : 0).overlay {if !ready && !issue { ProgressView() }}
            if issue {Text(L("Не удалось подготовить PNG","Unable to prepare PNG")).font(.footnote)}
            Button {Task {await save()}} label:{
                Label(L("Скачать PNG","Download PNG"),systemImage:"arrow.down.to.line")
                    .frame(maxWidth:.infinity,minHeight:48).background(WaveGraphite())
            }.disabled(!ready)
        }.task(id:cut){await render()}
        .sheet(isPresented:Binding(get:{exporting != nil},set:{if !$0 {exporting=nil}}),onDismiss:{
            let file=FileManager.default.temporaryDirectory.appendingPathComponent("osu!wave Wrapped \(year).png")
            try? FileManager.default.removeItem(at:file)
        }){ if let exporting { SaveBackup(file:exporting){_ in self.exporting=nil} } }
    }
}

struct RecapPage: View {
    let owner:Int
    var account:CloudSummary? = nil
    @Environment(\.dismiss) private var dismiss
    @State private var hint = ""
    @AppStorage("recapCut") private var cut = false
    private let prefs = UserDefaults.standard
    private var prefix:String { Recap.prefix(owner) }
    private var years:[Int] {
        let now = max(2026,Recap.year(at:Date().timeIntervalSince1970))
        if let years=account?.wrapped.keys,!years.isEmpty {return years.compactMap{Int($0)}.sorted(by:>)}
        return (2026...now).reversed().filter {
            $0 == 2026 || $0 == now || prefs.double(forKey:prefix+"\($0).seconds") > 0
        }
    }
    private func poster(_ year:Int) -> some View {
        let y = prefix+"\(year)."
        let total=account?.wrapped[String(year)]
        let first=total?.top.first
        let minutes = Int((total?.seconds ?? prefs.double(forKey:y+"seconds"))/60)
        let count = total?.plays ?? prefs.integer(forKey:y+"plays")
        return VStack(alignment:.leading,spacing:9) {
            Text("osu!wave    /    "+String(year)).font(.headline)
            Text("WRAPPED").font(.system(size:58,weight:.black)).italic().lineLimit(1).minimumScaleFactor(0.45)
            Text(String(minutes)+L(" мин"," min")+"   /   "+String(count)+L(" просл."," plays")).font(.title2.bold())
            if let first,first.set>0 {
                AsyncImage(url:URL(string:"https://assets.ppy.sh/beatmaps/\(first.set)/covers/list@2x.jpg")){ image in
                    image.resizable().scaledToFill()
                } placeholder:{Color.clear}.frame(width:84,height:84).clipped().padding(.top,12)
            } else if total==nil,let file = prefs.string(forKey:y+"file") { SongThumbnail(file:file,edge:84).padding(.top,12) }
            Text(L("ЧАЩЕ ВСЕГО","MOST PLAYED")).font(.caption.bold()).padding(.top,22)
            Text(first?.title ?? (total==nil ? prefs.string(forKey:y+"title") : nil) ?? "—").font(.title.bold())
            if let first { Text(first.artist+"   × "+String(first.plays)) }
            else if total==nil,let artist = prefs.string(forKey:y+"artist") { Text(artist+"   × "+String(prefs.integer(forKey:y+"peak"))) }
        }.foregroundStyle(cut ? Color.white : Color(red:0.22,green:0.12,blue:0.21)).padding(24)
            .frame(maxWidth:.infinity,alignment:.leading)
            .background(LinearGradient(colors:[Color(red:0.97,green:0.71,blue:0.94),Color(red:1,green:0.57,blue:0.73),Color(red:1,green:0.85,blue:0.59)],startPoint:.topLeading,endPoint:.bottomTrailing).opacity(cut ? 0 : 1))
            .background {
                if cut {
                    GeometryReader { geo in
                        Image("wrapped-cut.jpg").resizable().scaledToFill().frame(width:geo.size.width,height:geo.size.height)
                            .clipped().overlay(Color.black.opacity(0.3))
                    }.background(Color.black)
                }
            }.clipShape(RoundedRectangle(cornerRadius:20))
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment:.leading,spacing:16) {
                    Picker("Style",selection:$cut) { Text("Blossom").tag(false); Text("Cut").tag(true) }.pickerStyle(.segmented)
                    ForEach(years,id:\.self) { year in
                        if year==2026 {
                            WrappedCard(year:year,owner:owner,total:account?.wrapped[String(year)],cut:cut)
                        } else { poster(year) }
                    }
                    Text(account == nil ? L("На этом устройстве  ·  Локальные треки","On this device  ·  Local tracks") : "osu!wave Connect").font(.subheadline)
                    HStack(spacing:24) {
                        let wysi = ((account?.badges ?? 0) & 2) != 0 || prefs.integer(forKey:prefix+"lifetime") >= 727
                        let replay = ((account?.badges ?? 0) & 1) != 0 || prefs.bool(forKey:prefix+"replay")
                        Button { hint = wysi ? L("727 прослушиваний","727 plays") : "?" } label: {
                            if wysi { MobileProfileStyle.image("wysi").frame(width:32,height:32) } else { Text("?") }
                        }
                        Button { hint = replay ? L("100 полных прослушиваний трека без перемотки","100 full plays without seeking") : "?" } label: {
                            if replay { MobileProfileStyle.image("on-repeat").frame(width:32,height:32) } else { Text("?") }
                        }
                        Button { hint = L("15 минут с 30 декабря по 1 января UTC","15 minutes, Dec 30 – Jan 1 UTC") } label: { MobileProfileStyle.image("new-year-2027").frame(width:32,height:32) }
                            .opacity(((account?.badges ?? 0) & 4) != 0 || prefs.double(forKey:prefix+"winter") >= 900 ? 1 : 0.6)
                    }.tint(.pink).buttonStyle(.bordered)
                    Text(hint).font(.footnote)
                }.padding()
            }.background(VinylSurface(name:"pc_paper")).toolbarBackground(.hidden,for:.navigationBar).navigationTitle("osu!wave Wrapped").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("OK") { dismiss() } }
        }
    }
}
