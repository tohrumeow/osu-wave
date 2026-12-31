import SwiftUI
import UniformTypeIdentifiers

private struct DesktopProfile: Decodable {
    let tracks,plays,badges,version:Int
    let seconds:Double
    let favorites,played:Int?
    let recent:[[Int]]
    let banner:String?
    let updated:Double?
}
struct CloudSummary: Decodable, Sendable {
    struct Track: Decodable, Sendable {
        let set, plays: Int
        let title, artist: String
    }
    struct Year: Decodable, Sendable {
        let seconds: Double
        let plays: Int
        let top: [Track]
    }
    let available: Bool
    let seconds: Double
    let tracks, plays, badges: Int
    let updated: Double?
    let favorites, played: Int?
    let top: [Track]
    let wrapped: [String:Year]

    static func fetch(_ owner:Int) async -> Self? {
        guard owner>0,RoomLogin.profile()?.id==owner,let token=RoomLogin.cloud(),
              let url=URL(string:"https://osu-wave-connect.vercel.app/api/progress?profile=\(owner)") else {return nil}
        var request=URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:10)
        request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
        guard let (data,response)=try? await URLSession.shared.data(for:request),response.url==url,
              (response as? HTTPURLResponse)?.statusCode==200,data.count<=131072,
              RoomLogin.profile()?.id==owner,RoomLogin.cloud()==token,!Task.isCancelled,
              let value=try? JSONDecoder().decode(Self.self,from:data),value.available else {return nil}
        return value
    }
    static func cover(_ owner:Int) async -> String? {
        guard let url=URL(string:"https://osu.ppy.sh/users/\(owner)"),
              let (data,response)=try? await URLSession.shared.data(for:URLRequest(url:url,timeoutInterval:7)),
              response.url?.host=="osu.ppy.sh",data.count<2<<20,
              let html=String(data:data,encoding:.utf8) else {return nil}
        for part in html.components(separatedBy:"data-initial-data=\"").dropFirst() {
            let json=String(part.prefix(while:{$0 != "\""})).replacingOccurrences(of:"&quot;",with:"\"")
                .replacingOccurrences(of:"&amp;",with:"&").replacingOccurrences(of:"&#039;",with:"'")
            if let payload=try? JSONSerialization.jsonObject(with:Data(json.utf8)) as? [String:Any],
               let user=payload["user"] as? [String:Any],user["id"] as? Int == owner,
               let cover=user["cover_url"] as? String,cover.hasPrefix("https://assets.ppy.sh/") {return cover}
        }
        return nil
    }
}

struct MobileAccount: View {
    @ObservedObject var player:Player
    @ObservedObject var room:ListeningRoom
    @ObservedObject var pc:PCModel
    let user:RoomMember
    let music:[Song]
    @Environment(\.dismiss) private var dismiss
    @State private var style = MobileProfileStyle()
    @State private var summary:CloudSummary?
    @State private var cover:String?
    @State private var customize = false
    @State private var expanded = false
    @State private var wrapped = false
    @State private var confirm = false
    @State private var history:[Song] = []
    @State private var metrics = ["—","—","—"]
    @State private var linked:[(song:PCSong,when:Int)]=[]
    @State private var info:DesktopProfile?
    @State private var reload=0
    @State private var showAwards=false
    @State private var marks=0
    private let medals=["on-repeat","wysi","new-year-2027"]
    private func badges(_ locked:Bool) -> some View {
        HStack(spacing:6){
            ForEach(medals.indices,id:\.self) { i in
                let earned=marks & (1<<i) != 0
                if locked || earned {
                    MobileProfileStyle.image(medals[i]).frame(width:locked ? 38 : 22,height:locked ? 38 : 22)
                        .opacity(earned ? 1 : 0.3).accessibilityLabel(medals[i])
                }
            }
        }
    }
    private var card: some View {
        HStack(spacing:9) {
            AsyncImage(url:URL(string:"https://a.ppy.sh/\(user.id)")) { image in
                image.resizable().scaledToFill()
            } placeholder: { WaveGlyph("user",28) }
            .frame(width:54,height:54).clipShape(Circle()).overlay {
                if style.supporter { MobileProfileStyle.image(style.frame).frame(width:74,height:74) }
            }
            VStack(alignment:.leading,spacing:4){
                HStack(spacing:5){
                    Text(user.username).foregroundStyle(style.color).shadow(color:style.glow == "off" ? .clear : style.color.opacity(0.65),radius:4).font(WaveDesign.font(21,750)).lineLimit(1).minimumScaleFactor(0.75)
                    if style.supporter {
                        Image(systemName:"heart.fill").font(.caption2).foregroundStyle(.white).padding(.horizontal,6).padding(.vertical,2)
                            .background(WaveDesign.accent,in:Capsule()).accessibilityLabel("osu!wave Supporter")
                    }
                }
                badges(false)
                Group {
                    if let updated=info?.updated ?? summary?.updated,updated>0 {
                        let stamp=Date(timeIntervalSince1970:updated/1000)
                        Text(L("Обновлено ","Synced ")+stamp.formatted(date:.numeric,time:.shortened))
                    } else {Text("osu! · #\(user.id)")}
                }.font(.caption).foregroundStyle(WaveDesign.muted).lineLimit(1).minimumScaleFactor(0.75)
            }
            Spacer(minLength:0)
            if style.supporter { Button {customize=true} label:{WaveGlyph("gear",19).frame(width:28,height:44)} }
            Button {reload+=1} label:{Image(systemName:"arrow.clockwise").frame(width:28,height:44)}
            if let url=URL(string:"https://osu.ppy.sh/users/\(user.id)"){Link(destination:url){Image(systemName:"globe")}}
        }.padding(14).background {
            ZStack {
                if let banner=info?.banner ?? cover,banner.hasPrefix("https://assets.ppy.sh/"){
                    GeometryReader { geo in
                        AsyncImage(url:URL(string:banner)) { image in
                            image.resizable().scaledToFill().frame(width:geo.size.width,height:geo.size.height)
                        } placeholder:{Color.clear}
                    }
                }
                LinearGradient(colors:[Color(red:0.22,green:0.15,blue:0.19).opacity(0.7),Color(white:0.11).opacity(0.83)],startPoint:.topLeading,endPoint:.bottomTrailing)
            }
        }.clipShape(RoundedRectangle(cornerRadius:11))
    }
    private var links: some View {
        HStack {
            ForEach([false,true],id:\.self){ played in
                NavigationLink { ProfileMusic(user:user.id,player:player,initialPlayed:played) } label:{
                    HStack(spacing:5){
                        Image(systemName:played ? "trophy" : "heart").foregroundStyle(WaveDesign.accent)
                        Text(played ? L("Часто играемые","Most played") : L("Избранное osu!","osu! favorites"))
                        if let count=played ? (info?.played ?? summary?.played) : (info?.favorites ?? summary?.favorites) {Text(String(count)).foregroundStyle(WaveDesign.muted)}
                    }.lineLimit(1).minimumScaleFactor(0.72).frame(maxWidth:.infinity,minHeight:44)
                }
            }
        }.font(WaveDesign.font(14,700))
    }
    private func readPC(_ id:Int) async {
        info=nil;linked=[]
        guard let client=pc.link,client.localBackgrounds,pc.saved != nil,let list=pc.library,
           let bytes=try? await client.read("/profile/"+String(id),limit:65536),
           let remote=try? JSONDecoder().decode(DesktopProfile.self,from:bytes),
           !Task.isCancelled,client === pc.link,room.profile?.id==id,list.version==remote.version else{return}
        info=remote;marks |= remote.badges
        let minutes=Int(remote.seconds/60)
        metrics=[String(format:"%d:%02d",minutes/60,minutes%60),String(remote.plays),String(remote.tracks)]
        let ids=remote.recent.compactMap{$0.first}
        let needed=Set(ids)
        let rows=Dictionary(list.songs.filter{needed.contains($0.id)}.map{($0.id,$0)},uniquingKeysWith:{a,_ in a})
        linked=remote.recent.compactMap{ entry in
            guard entry.count==2,let song=rows[entry[0]] else{return nil}
            return (song,entry[1])
        }
    }
    private var count:Int {info==nil ? history.count : linked.count}
    private var recent:some View {
        LazyVStack {
            ForEach(0..<(expanded ? count : min(4,count)),id:\.self){ i in
                if let info {
                    let song=linked[i].song
                    Button {pc.play(song,ms:0,on:true,local:player);dismiss()} label:{
                        HStack {
                            SongThumbnail(file:nil,title:song.title,remote:song,connection:pc.link)
                            VStack(alignment:.leading){
                                Text(song.title).font(.headline)
                                Text(song.artist).font(.caption).foregroundStyle(WaveDesign.muted)
                            }.lineLimit(1)
                            Spacer()
                            Text(Date(timeIntervalSince1970:Double(linked[i].when)/1000),style:.time).font(.caption)
                        }
                    }.disabled(pc.library?.version != info.version)
                } else {
                    Button {pc.stop();player.start(history,at:i);dismiss()} label:{SongRow(song:history[i])}
                }
            }
        }
    }
    private func load() async {
        let id = user.id
        style = MobileProfileStyle()
        customize=false
        summary=nil
        cover=nil
        async let styling=MobileProfileStyle.request(owner:id)
        async let cloud=CloudSummary.fetch(id)
        async let picture=CloudSummary.cover(id)
        player.recap.tick(player.playing && !player.following && player.connectCommand == nil,speed:player.speed,account:id)
        let prefix = Recap.prefix(id), library = music
        let stats = await Task.detached(priority:.utility) { () -> ([String],[Song]) in
            let prefs = UserDefaults.standard
            var seconds = 0.0, keys = Set<String>()
            for (key,value) in prefs.dictionaryRepresentation() where key.hasPrefix(prefix) {
                if key.hasSuffix(".seconds") { seconds += value as? Double ?? 0 }
                if let range = key.range(of:".track.") { keys.insert(String(key[range.upperBound...])) }
            }
            let recent = prefs.stringArray(forKey:prefix+"recent") ?? []
            let needed = Set(recent)
            var found = [String:Song]()
            for song in library { if let file = song.file,needed.contains(file) { found[file] = song } }
            return ([String(format:"%d:%02d",Int(seconds)/3600,Int(seconds)/60%60),String(prefs.integer(forKey:prefix+"lifetime")),String(keys.count)],recent.compactMap { found[$0] })
        }.value
        if Task.isCancelled { return }
        (metrics,history) = stats
        let prefs=UserDefaults.standard
        marks=(prefs.bool(forKey:prefix+"replay") ? 1 : 0) | (prefs.integer(forKey:prefix+"lifetime")>=727 ? 2 : 0) | (prefs.double(forKey:prefix+"winter")>=900 ? 4 : 0)
        if let result=await styling,room.profile?.id==id,!Task.isCancelled {style=result}
        await readPC(id)
        guard !Task.isCancelled,room.profile?.id==id else {return}
        let cache=prefix+"pcCounts"
        if let linked=info {
            prefs.set([linked.plays,Int(linked.seconds.rounded()),linked.tracks],forKey:cache)
        }
        if let account=await cloud,!Task.isCancelled,room.profile?.id==id {
            summary=account
            marks |= account.badges
            if info == nil {
                let minutes=Int(account.seconds/60)
                var tracks=account.tracks
                if let saved=prefs.array(forKey:cache) as? [Int],saved.count==3,
                   saved[0]==account.plays,saved[1]==Int(account.seconds.rounded()) {tracks=saved[2]}
                metrics=[String(format:"%d:%02d",minutes/60,minutes%60),String(account.plays),String(tracks)]
            }
        }
        if let banner=await picture,!Task.isCancelled,room.profile?.id==id {cover=banner}
    }
    private var ranked:some View {
        LazyVStack(alignment:.leading,spacing:10) {
            if let songs=summary?.top,!songs.isEmpty {
                Text(L("Топ треков","Top tracks")).font(.headline)
                ForEach(songs.indices,id:\.self){ i in
                    let song=songs[i]
                    let url=song.set>0 ? URL(string:"https://assets.ppy.sh/beatmaps/\(song.set)/covers/list@2x.jpg") : nil
                    HStack {
                        AsyncImage(url:url){ image in image.resizable().scaledToFill() } placeholder:{Image(systemName:"music.note")}
                            .frame(width:44,height:44).background(.white.opacity(0.06)).clipShape(RoundedRectangle(cornerRadius:7))
                        VStack(alignment:.leading){
                            Text(song.title).font(.headline)
                            Text(song.artist).foregroundStyle(WaveDesign.muted).font(.caption)
                        }.lineLimit(1)
                        Spacer()
                        Text("×\(song.plays)").font(.caption)
                        if song.set>0,let link=URL(string:"https://osu.ppy.sh/beatmapsets/\(song.set)") {
                            Link(destination:link){Image(systemName:"arrow.up.right").frame(width:40,height:44)}
                        }
                    }
                }
            }
        }
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment:.leading,spacing:18) {
                    card
                    links
                    Divider()
                    Button {showAwards.toggle()} label:{
                        HStack{
                            Text(L("Достижения и синхронизация","Achievements & sync"))
                            Spacer()
                            Image(systemName:showAwards ? "chevron.down" : "chevron.right").foregroundStyle(WaveDesign.accent)
                        }
                    }
                    if showAwards {badges(true)}
                    Divider()
                    Text(info != nil ? "osu!wave Connect · PC" : (summary == nil ? L("На этом устройстве","On this device") : "osu!wave Connect")).font(.caption).foregroundStyle(WaveDesign.muted)
                    HStack {
                        let names = [L("Время","Time"),L("Прослушивания","Plays"),L("Треки","Tracks")]
                        ForEach(names.indices,id:\.self) { i in
                            VStack(alignment:.leading,spacing:6) {
                                Text(metrics[i]).font(WaveDesign.font(21,740))
                                Text(names[i]).font(.caption).foregroundStyle(WaveDesign.muted)
                            }.frame(maxWidth:.infinity,alignment:.leading)
                        }
                    }
                    Button { wrapped = true } label: { ConnectRow(title:"osu!wave Wrapped",icon:"waveform",primary:true) }
                    HStack {
                        Text(info == nil ? L("Недавние на устройстве","Recent on device") : L("Недавние","Recently played")).font(.headline)
                        Spacer()
                        if count > 4 {
                            Button(expanded ? L("Свернуть","Collapse") : L("История","History")) { expanded.toggle() }.buttonStyle(WaveAction())
                        }
                    }
                    if count == 0 { Text(L("Здесь появятся прослушанные треки","No recent plays yet")).foregroundStyle(WaveDesign.muted) }
                    recent
                    ranked
                    if room.wire == nil {
                        Button(confirm ? L("Подтвердить выход","Confirm sign out") : L("Выйти из osu!","Sign out of osu!")) {
                            if confirm { room.logout(); dismiss() } else { confirm = true }
                        }.buttonStyle(WaveAction(selected:confirm))
                    }
                }.buttonStyle(.plain).padding(18)
            }.scrollIndicators(.visible,axes:.vertical).background(VinylSurface(name:"pc_paper")).toolbarBackground(.hidden,for:.navigationBar).navigationTitle(L("Профиль osu!","osu! profile")).navigationBarTitleDisplayMode(.inline)
                .toolbar { Button(L("Готово","Done")) { dismiss() } }
        }.preferredColorScheme(.dark)
        .sheet(isPresented:$customize) {
            if style.supporter,room.profile?.id == user.id {
                ProfileStyleSheet(owner:user.id,username:user.username,selection:style) { saved in style = saved }
            }
        }
        .sheet(isPresented:$wrapped) { RecapPage(owner:user.id,account:summary) }
        .task(id:"\(user.id)-\(reload)-\(pc.library?.version ?? 0)") { await load() }
    }
}

private struct LinkedArtwork: View {
    let group:PCList.Group
    let link:PCTransport?
    let first:PCSong?
    @State private var cover: UIImage?
    var body: some View {
        Group {
            if let cover { Image(uiImage:cover).resizable().scaledToFill() }
            else if let first { SongThumbnail(file:nil,title:first.title,remote:first,connection:link) }
            else { Image(systemName:"music.note.list").frame(width:48,height:48).background(WaveGraphite()) }
        }.frame(width:52,height:52).clipShape(RoundedRectangle(cornerRadius:9))
        .task(id:group.art) {
            cover=nil
            guard let key=group.art,key.range(of:"^[0-9a-f]{32}$",options:.regularExpression) != nil,
                  let link,let bytes=try? await link.read("/playlist-art/"+key,limit:3<<20) else {return}
            let value=await Task.detached(priority:.utility){ Art.thumbnail(bytes,edge:192) }.value
            if !Task.isCancelled,let value {cover=UIImage(data:value)}
        }
    }
}

struct DesktopGallery: View {
    @ObservedObject var pc:PCModel
    @ObservedObject var player:Player
    @Environment(\.dismiss) private var dismiss
    @State private var collections = false
    @State private var selected:String?
    @State private var draft = ""
    @State private var error = false
    @State private var saving = false
    @State private var lookup:[Int:PCSong] = [:]
    @Environment(\.scenePhase) private var phase
    @State private var picking=false
    @State private var query=""
    @State private var artwork:PCList.Group?
    @State private var chooseCover=false
    @State private var cursor=0
    @State private var submitted=0
    private func watch(_ client:PCTransport,version:Int) async {
        cursor=0
        while !Task.isCancelled,phase == .active,pc.link === client,pc.library?.version == version {
            do {
                let bytes=try await client.read("/playlists/"+String(cursor),limit:4<<20)
                let update=try JSONDecoder().decode(PCList.PlaylistIndex.self,from:bytes)
                guard !Task.isCancelled,pc.link === client,var list=pc.library,list.version == version else {return}
                if update.version != version {try await pc.refresh(client);return}
                if let groups=update.groups,groups.count<=3000,groups.allSatisfy({ $0.kind=="playlist" && $0.key != nil && $0.ids.count<=50000 }) {
                    if let id=selected,let old=list.groups.first(where:{$0.identity==id}),
                       let current=groups.first(where:{$0.key==id}),draft==old.name {draft=current.name}
                    list.groups.removeAll(where:{$0.kind=="playlist"})
                    list.groups+=groups
                    pc.library=list;cursor=update.cursor
                }
            }catch{ if Task.isCancelled{return} }
            try? await Task.sleep(nanoseconds:850_000_000)
        }
    }
    private func commit(_ row: PCList.Group,_ changes:[String:Any]){
        guard !saving,let link=pc.link,let version=pc.library?.version else{return}
        saving=true;error=false
        Task {
            defer { saving=false;submitted+=1 }
            do {try await link.edit(row,version:version,changes:changes)}
            catch {self.error=true}
        }
    }
    private func picture(_ url:URL,group:PCList.Group) {
        Task {
            let data=await Task.detached(priority:.utility){ () -> Data? in
                let access=url.startAccessingSecurityScopedResource()
                defer {if access {url.stopAccessingSecurityScopedResource()}}
                guard let size=try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize,size<=16<<20,
                      let raw=try? Data(contentsOf:url),let thumb=Art.thumbnail(raw,edge:640),
                      let image=UIImage(data:thumb) else{return nil}
                return Art.systemCover(image).jpegData(compressionQuality:0.87)
            }.value
            guard let data,data.count<=384000 else {error=true;return}
            commit(group,["op":"cover","jpeg":data.base64EncodedString()])
        }
    }
    private func matches(_ item:PCList.Group) -> Bool {
        if let kind = item.kind { return kind == (collections ? "collection" : "playlist") }
        return item.name != "♥" && item.name != "osu!wave · PC" && item.name.hasPrefix("osu! · ") == collections
    }
    private func rename(_ name:String,client:PCTransport,version:Int) {
        let title = draft.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !title.isEmpty,title.count <= 54 else { error = true; return }
        saving = true
        Task {
            defer { saving = false }
            do {
                try await client.rename(name,to:title,version:version)
                try await Task.sleep(nanoseconds:950_000_000)
                let updated = try await client.catalog()
                if pc.link === client { pc.library = updated; selected = nil }
            } catch { self.error = true }
        }
    }
    @ViewBuilder private func detail(_ group:PCList.Group, _ list:PCList) -> some View {
        let canEdit = !collections && group.key != nil && pc.saved != nil && pc.link?.localBackgrounds == true
        HStack {
            Button { selected=nil;picking=false;query="" } label: { WaveGlyph("back",20).frame(width:44,height:44) }
            Button { artwork=group;chooseCover=true } label: {
                LinkedArtwork(group:group,link:pc.link,first:group.ids.first.flatMap{lookup[$0]})
            }.disabled(!canEdit || saving)
            if !collections,list.renamePlaylists == true,let version = list.version,let client = pc.link,client.localBackgrounds,pc.saved != nil {
                TextField(L("Название","Name"),text:$draft).padding(10).background(WaveGraphite())
                Button(L("Сохранить","Save")) {
                    if canEdit {commit(group,["op":"rename","to":draft.trimmingCharacters(in:.whitespacesAndNewlines)])}
                    else {rename(group.name,client:client,version:version)}
                }.buttonStyle(WaveAction()).disabled(saving || group.name == draft || draft.isEmpty || draft.utf16.count>54)
            } else {Text(group.name).font(.headline)}
        }
        if canEdit {
            HStack {
                Button(picking ? L("Готово","Done") : L("Треки","Tracks")) {picking.toggle();query=""}
                    .buttonStyle(WaveAction(selected:picking))
                Button(L("Обложка","Artwork")) { artwork=group;chooseCover=true }.buttonStyle(WaveAction())
                if group.art != nil {
                    Button {commit(group,["op":"cover","jpeg":""])} label:{Image(systemName:"arrow.counterclockwise")}.buttonStyle(WaveAction())
                }
                if saving {ProgressView()}
            }.disabled(saving)
            if picking {TextField(L("Поиск","Search"),text:$query).padding(12).background(WaveGraphite())}
        }
        if error {Text(L("Изменения не сохранены. Проверь плейлист и связь с ПК.","Could not save. Check the playlist and connection.")).foregroundStyle(WaveDesign.accent)}
        let members=Set(group.ids)
        let rows=picking && canEdit ? list.songs.filter{query.isEmpty || ($0.artist+" "+$0.title).localizedCaseInsensitiveContains(query)} : group.ids.compactMap{lookup[$0]}
        ScrollView {
            LazyVStack {
                ForEach(rows.indices,id:\.self) { i in
                    let song=rows[i]
                    HStack {
                        Button {pc.play(song,ms:0,on:true,local:player)} label:{
                            HStack {
                                SongThumbnail(file:nil,title:song.title,remote:song,connection:pc.link)
                                VStack(alignment:.leading){
                                    Text(song.title).font(.headline)
                                    Text(song.artist).foregroundStyle(WaveDesign.muted)
                                }.lineLimit(1)
                                Spacer()
                            }.frame(minHeight:60).contentShape(Rectangle())
                        }
                        if canEdit {
                            let on=members.contains(song.id)
                            Button {
                                commit(group,["op":"tracks","add":on ? [] : [song.id],"remove":on ? [song.id] : []])
                            } label: {Image(systemName:on ? "minus.circle" : "plus.circle").frame(width:44,height:44)}
                            .foregroundStyle(WaveDesign.accent).disabled(saving)
                        }
                    }
                }
            }
        }
    }
    var body: some View {
        VStack {
            HStack {
                ForEach([false,true],id:\.self) { on in
                    Button { collections = on; selected = nil;picking=false;query="" } label: {
                        Text(on ? L("Коллекции","Collections") : L("Плейлисты","Playlists"))
                            .frame(maxWidth:.infinity,minHeight:44).overlay(alignment:.bottom) {
                                if collections == on { Rectangle().fill(WaveDesign.accent).frame(height:2) }
                            }
                    }
                }
            }
            if let list = pc.library {
                if let group = list.groups.first(where:{ matches($0) && $0.identity == selected }) {
                    detail(group,list)
                } else {
                    ScrollView {
                        LazyVStack {
                            ForEach(list.groups.indices,id:\.self) { i in
                                let group = list.groups[i]
                                if matches(group) {
                                    Button { draft = group.name; selected = group.identity; error = false } label: {
                                        HStack {
                                            LinkedArtwork(group:group,link:pc.link,first:group.ids.first.flatMap{lookup[$0]})
                                            Text(group.name).font(.headline)
                                            Spacer()
                                            Text(String(group.ids.count)).foregroundStyle(WaveDesign.muted)
                                        }.frame(minHeight:60).contentShape(Rectangle())
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                Button("osu!wave Connect") { dismiss(); DispatchQueue.main.asyncAfter(deadline:.now()+0.4) { pc.open = true } }.buttonStyle(WaveAction())
                Spacer()
            }
        }.fileImporter(isPresented:$chooseCover,allowedContentTypes:[.image]) { result in
            if let artwork,case .success(let url)=result {picture(url,group:artwork)}
        }.task(id:"\(pc.library?.version ?? 0)-\(phase == .active)-\(submitted)") {
            if let link=pc.link,let list=pc.library,let version=list.version,list.playlistSync==true,link.localBackgrounds,pc.saved != nil {
                await watch(link,version:version)
            }
        }.task(id:pc.library?.version) {
            let songs = pc.library?.songs ?? []
            let index = await Task.detached(priority:.utility) { Dictionary(songs.map { ($0.id,$0) },uniquingKeysWith:{ first,_ in first }) }.value
            if !Task.isCancelled { lookup = index }
        }
    }
}
