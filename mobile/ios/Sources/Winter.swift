import SwiftUI

struct WinterControls: View {
    @AppStorage("snowEffect") private var snow = 0
    @AppStorage("stringLights") private var lights = false
    @AppStorage("showRecord") private var record = false
    @AppStorage("spinRecord") private var spin = false
    var body: some View {
        Toggle(L("Показывать пластинку","Show record"),isOn:$record)
        Toggle(L("Вращать этикетку","Spin record label"),isOn:$spin).disabled(!record)
        Picker(L("Зима","Winter"),selection:$snow) {
            Text(L("Выкл.","Off")).tag(0)
            Text(L("Снег","Classic")).tag(1)
            Text(L("Хлопья","Flakes")).tag(2)
            Text(L("Круги","Circles")).tag(3)
        }.pickerStyle(.segmented)
        Toggle(L("Гирлянда","String lights"),isOn:$lights)
    }
}

struct WinterShortcuts: View {
    let compact:Bool
    @AppStorage("snowEffect") private var snow = 0
    @AppStorage("stringLights") private var lights = false
    var body: some View {
        Menu {
            Picker(L("Зима","Winter"),selection:$snow) {
                Text(L("Выкл.","Off")).tag(0)
                Text(L("Снег","Classic")).tag(1)
                Text(L("Хлопья","Flakes")).tag(2)
                Text(L("Круги","Circles")).tag(3)
            }
            Toggle(L("Гирлянда","String lights"),isOn:$lights)
        } label:{
            Image(systemName:"snowflake").frame(width:44,height:44)
                .foregroundStyle(snow != 0 ? WaveDesign.accent : WaveDesign.copy)
        }.accessibilityLabel(L("Зима","Winter"))
        if !compact {
            Button { lights.toggle() } label:{
                Image(systemName:"lightbulb").frame(width:44,height:44)
                    .foregroundStyle(lights ? WaveDesign.accent : WaveDesign.copy)
            }.accessibilityLabel(L("Гирлянда","String lights"))
        }
    }
}

struct WinterLayer: View {
    @AppStorage("snowEffect") private var snow = 0
    @AppStorage("stringLights") private var lights = false
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced
    private static let palette = [Color.pink,Color.cyan,Color.yellow,Color.mint]
    var visible: Bool
    var body: some View {
        if lights {
            Canvas {context,size in
                let w=size.width,h=size.height
                guard w>0,h>0 else {return}
                let length = 2*(w+h)
                let count = max(1,Int(length/38))
                for i in 0..<count {
                    let a = CGFloat(i)*length/CGFloat(count)
                    let inset = 3 + CGFloat(i%3)*1.5
                    let x: CGFloat = a < w ? a : a < w+h ? w-inset : a < w*2+h ? w*2+h-a : inset
                    let y: CGFloat = a < w ? inset : a < w+h ? a-w : a < 2*w+h ? h-inset : length-a
                    let color = Self.palette[i%4]
                    context.fill(Path(ellipseIn:CGRect(x:x-5,y:y-5,width:10,height:10)),with:.color(color.opacity(0.17)))
                    context.fill(Path(ellipseIn:CGRect(x:x-2.5,y:y-2.5,width:5,height:5)),with:.color(color))
                }
            }.allowsHitTesting(false).accessibilityHidden(true)
        }
        if snow != 0 {
            TimelineView(.animation(minimumInterval:1.0/30,paused:snow == 0 || phase != .active || !visible || reduced || ProcessInfo.processInfo.isLowPowerModeEnabled)) { tick in
                Canvas { context,size in
                    let w = size.width, h = size.height
                    guard w > 0, h > 0 else { return }
                    guard snow != 0 else { return }
                    let time: Double = tick.date.timeIntervalSinceReferenceDate
                    let height = Double(h)
                    let period = height + 16.0
                    let count = min(60,max(14,Int(w*h/14000)))
                    for i in 0..<count {
                        let layer = Double(i%4)
                        let fraction = (Double(i) * 0.618034).truncatingRemainder(dividingBy: 1.0)
                        let drift = 11.0 * sin(time * 0.6 + Double(i))
                        let x = w * CGFloat(fraction) + CGFloat(drift)
                        let offset = height * (Double(i) * 0.37419).truncatingRemainder(dividingBy: 1.0)
                        let speed = 12.0 + layer * 7.0
                        let position = (offset + time * speed).truncatingRemainder(dividingBy: period)
                        let y = CGFloat(position) - 8
                        let radius: Double = snow == 3 ? 3 + layer : snow == 2 ? 3 + layer * 0.65 : 1 + layer * 0.44
                        let r = CGFloat(radius)
                        if snow == 2 {
                            var flake = Path()
                            for angle in [0.0,Double.pi/3,Double.pi*2/3] {
                                let dx = r*CGFloat(cos(angle)), dy = r*CGFloat(sin(angle))
                                flake.move(to:CGPoint(x:x-dx,y:y-dy))
                                flake.addLine(to:CGPoint(x:x+dx,y:y+dy))
                            }
                            context.stroke(flake,with:.color(.white.opacity(0.58)),lineWidth:1)
                        } else {
                            context.fill(Path(ellipseIn:CGRect(x:x-r,y:y-r,width:2*r,height:2*r)),with:.color(.white.opacity(snow == 3 ? 0.26 : 0.58)))
                        }
                    }
                }
            }.allowsHitTesting(false).accessibilityHidden(true)
        }
    }
}

struct RecordLabel: View {
    var playing: Bool
    var edge: CGFloat
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        TimelineView(.animation(minimumInterval:1.0/24,paused:!playing || phase != .active || reduced || ProcessInfo.processInfo.isLowPowerModeEnabled)) { tick in
            WaveDesign.graphic("desktop_label").resizable()
                .frame(width:edge*0.44,height:edge*0.44)
                .rotationEffect(.degrees(tick.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy:5)*72))
        }.accessibilityHidden(true)
    }
}
