import SwiftUI

struct MobileProfileStyle: Codable {
    static let frames = "classic orbit prism crown aurora pulse eclipse vinyl halo petal comet frost neko sakura seraph volt headset lunar snowfall candy laurel ace diamond orbitals valentine abyss imp sprite bamboo pixel".components(separatedBy:" ")
    static let colors = ["off","rose","ice","gold","mint","iris","ember","pearl"]
    static let motions = ["still","shimmer","fade","spin","spectrum"]
    var supporter:Bool = false
    var frame:String = "classic"
    var glow:String = "off"
    var motion:String = "still"
    var color:Color {
        let rgb = [0xfaf8fa,0xff8aba,0x94d6ff,0xffd47d,0x84f3d0,0xc2a1ff,0xff956d,0xfff5ed][Self.colors.firstIndex(of:glow) ?? 0]
        return Color(red:Double(rgb>>16)/255,green:Double((rgb>>8)&255)/255,blue:Double(rgb&255)/255)
    }
    static func image(_ name:String) -> some View {
        Image(uiImage:UIImage(named:"profile-icons/"+name+".png") ?? UIImage()).resizable().scaledToFit()
    }
    static func request(owner:Int, save:Self? = nil, denied:(@MainActor () -> Void)? = nil) async -> Self? {
        guard owner > 0, RoomLogin.profile()?.id == owner, let token = RoomLogin.cloud() else { return nil }
        var link = "https://osu-wave-connect.vercel.app/api/support?appearance=\(owner)"
        if let save {
            guard frames.contains(save.frame), colors.contains(save.glow), motions.contains(save.motion) else { return nil }
            link += "&frame=\(save.frame)&glow=\(save.glow)&motion=\(save.motion)"
        }
        guard let url = URL(string:link) else { return nil }
        var req = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:8)
        req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
        if save != nil {
            req.httpMethod = "PUT"
            req.setValue("application/json",forHTTPHeaderField:"Content-Type")
            req.httpBody = Data("{}".utf8)
        }
        guard let (bytes,response) = try? await URLSession.shared.data(for:req),
              response.url == url,RoomLogin.cloud() == token,RoomLogin.profile()?.id == owner,!Task.isCancelled,
              let http=response as? HTTPURLResponse else {return nil}
        if http.statusCode==401 || http.statusCode==403 {await denied?();return nil}
        guard http.statusCode==200,
              let value = try? JSONDecoder().decode(Self.self,from:bytes), value.supporter,
              frames.contains(value.frame),colors.contains(value.glow),motions.contains(value.motion) else { return nil }
        if let save,save.frame != value.frame || save.glow != value.glow || save.motion != value.motion {return nil}
        return value
    }
}

struct ProfileStyleSheet: View {
    let owner:Int
    let username:String
    @State var selection:MobileProfileStyle
    let apply:(MobileProfileStyle) -> Void
    @State private var saving = false
    @State private var failed = false
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing:16) {
                    AsyncImage(url:URL(string:"https://a.ppy.sh/\(owner)")){ image in
                        image.resizable().scaledToFill()
                    } placeholder: { WaveGlyph("user",28) }
                        .frame(width:64,height:64).clipShape(Circle())
                        .overlay {MobileProfileStyle.image(selection.frame).frame(width:86,height:86)}
                        .padding(.top,12)
                    Text(username).font(.title2.bold()).foregroundStyle(selection.color)
                        .shadow(color:selection.glow == "off" ? .clear : selection.color.opacity(0.7),radius:5)
                    Picker(L("Ник","Nickname"),selection:$selection.glow) {
                        ForEach(MobileProfileStyle.colors,id:\.self) { Text($0.capitalized).tag($0) }
                    }.pickerStyle(.menu).labelsHidden()
                    HStack {
                        Text(L("Эффект на ПК","Desktop effect"))
                        Picker(L("Эффект на ПК","Desktop effect"),selection:$selection.motion) {
                            ForEach(MobileProfileStyle.motions,id:\.self) { Text($0.capitalized).tag($0) }
                        }.labelsHidden()
                    }
                    if failed { Text(L("Не удалось сохранить","Could not save")).foregroundStyle(.pink) }
                    LazyVGrid(columns:[GridItem(.adaptive(minimum:74))],spacing:9) {
                        ForEach(MobileProfileStyle.frames,id:\.self) { frame in
                            Button { selection.frame = frame } label: {
                                MobileProfileStyle.image(frame).frame(width:72,height:72)
                                    .background(selection.frame == frame ? Color.pink.opacity(0.25) : Color.clear,in:RoundedRectangle(cornerRadius:12))
                            }.accessibilityLabel(frame)
                        }
                    }
                }.padding().disabled(saving)
            }.navigationTitle(L("Оформление профиля","Profile style")).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement:.cancellationAction) { Button(L("Назад","Back")) { dismiss() }.disabled(saving) }
                    ToolbarItem(placement:.confirmationAction) {
                        Button(L("Применить","Apply")) {
                            saving = true
                            Task {
                                defer { saving = false }
                                guard let saved = await MobileProfileStyle.request(owner:owner,save:selection,denied:{
                                    apply(MobileProfileStyle());dismiss()
                                }) else {failed=true;return}
                                apply(saved)
                                dismiss()
                            }
                        }.disabled(saving)
                    }
                }.interactiveDismissDisabled(saving)
        }
    }
}
