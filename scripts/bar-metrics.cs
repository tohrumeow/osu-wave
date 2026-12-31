// Read-only Windows probes for the taskbar, mini-player monitor and osu! installation.
// Emits physical pixels. No resizing or reparenting of Explorer windows.
using System;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Threading;
using System.Text;
using System.Collections.Generic;

class BarMetrics {
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr FindWindow(string cls, string name);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr prev, string cls, string name);
    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr window,out Rect bounds);
    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hwnd);
    [StructLayout(LayoutKind.Sequential)]
    struct Point { public int X, Y; }
    [DllImport("user32.dll")]
    static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")]
    static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd,StringBuilder name,int length);

    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int index);
    [StructLayout(LayoutKind.Sequential)]
    struct MonitorInfo { public int size; public Rect bounds,work; public uint flags; }
    [DllImport("user32.dll")]
    static extern IntPtr MonitorFromWindow(IntPtr window,uint flags);
    [DllImport("user32.dll")]
    static extern IntPtr MonitorFromPoint(Point point,uint flags);
    [DllImport("user32.dll")]
    static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
    class Target { public Point centre; }
    class Layout {
        public IntPtr bar;
        public Rect screen,strip;
        public string edge,raw;
    }
    static volatile Target target;
    static readonly AutoResetEvent refresh=new AutoResetEvent(false);
    static IntPtr SelectBar() {
        IntPtr primary=FindWindow("Shell_TrayWnd",null);
        Target current=target;
        if(current==null)return primary;
        IntPtr monitor=MonitorFromPoint(current.centre,2);
        if(MonitorFromWindow(primary,2)==monitor)return primary;
        IntPtr bar=IntPtr.Zero;
        while((bar=FindWindowEx(IntPtr.Zero,bar,"Shell_SecondaryTrayWnd",null))!=IntPtr.Zero)
            if(MonitorFromWindow(bar,2)==monitor)return bar;
        // Windows can be configured to show a taskbar on the primary display only.
        return primary;
    }
    static string Edge(Rect r,Rect screen) {
        if(r.Left<screen.Left-3 || r.Top<screen.Top-3 || r.Right>screen.Right+3 || r.Bottom>screen.Bottom+3 ||
           r.Right-r.Left<24 || r.Bottom-r.Top<24)return null;
        if(r.Right-r.Left>r.Bottom-r.Top){
            if(Math.Abs(r.Bottom-screen.Bottom)<=3)return "bottom";
            if(Math.Abs(r.Top-screen.Top)<=3)return "top";
        }else{
            if(Math.Abs(r.Left-screen.Left)<=3)return "left";
            if(Math.Abs(r.Right-screen.Right)<=3)return "right";
        }
        return null;
    }
    static bool HitsBar(IntPtr bar,Rect r,bool side,int offset) {
        int start=side?r.Top:r.Left, end=side?r.Bottom:r.Right;
        int at=offset==0?(start+end)/2:offset<0?end+offset:start+offset;
        Point spot=side?new Point {X=(r.Left+r.Right)/2,Y=at}:new Point {X=at,Y=(r.Top+r.Bottom)/2};
        return GetAncestor(WindowFromPoint(spot),2)==bar;
    }
    static bool Visible(IntPtr bar, Rect r,Rect screen) {
        if(bar==IntPtr.Zero || !IsWindowVisible(bar))return false;
        bool side=r.Right-r.Left<r.Bottom-r.Top;
        // Test the tray itself, never a point inside our own capsule.
        // Split docks may have transparent outer corners. Check inside the
        // clock, centre group and search box only if both edge probes missed.
        if(!HitsBar(bar,r,side,-24) && !HitsBar(bar,r,side,8) && !HitsBar(bar,r,side,-72) &&
           !HitsBar(bar,r,side,0) && !HitsBar(bar,r,side,48))return false;
        Rect bounds;
        var foreground=GetForegroundWindow();
        if(foreground!=bar && !IsIconic(foreground) && GetWindowRect(foreground,out bounds) &&
           bounds.Left<=screen.Left+1 && bounds.Right>=screen.Right-1 &&
           bounds.Top<=screen.Top+1 && bounds.Bottom>=screen.Bottom-1){
            var cls=new StringBuilder(128);
            GetClassName(foreground,cls,cls.Capacity);
            if(cls.ToString()!="Progman" && cls.ToString()!="WorkerW")return false;
        }
        return true;
    }
    // Visible strip with no reliable usable gap. Never report it as free.
    static string NoGap(Rect r) {
        return string.Join(" ",r.Left,r.Top,r.Right,r.Bottom,-1);
    }
    static Layout Measure(bool debug) {
        IntPtr bar=SelectBar();
        Rect r;
        MonitorInfo info=new MonitorInfo {size=Marshal.SizeOf(typeof(MonitorInfo))};
        if(!GetWindowRect(bar,out r) || !GetMonitorInfo(MonitorFromWindow(bar,2),ref info))return null;
        string edge=Edge(r,info.bounds);
        if(edge==null)return null;
        string raw=NoGap(r);
        // Keep horizontal controls beside vertical taskbars. Never guess which
        // parts of a narrow strip belong to Explorer or notification icons.
        if(edge=="top" || edge=="bottom"){
            try { raw=Read(bar,r,debug); } catch { /* use the adjacent position */ }
        }
        return new Layout {bar=bar,screen=info.bounds,strip=r,edge=edge,raw=raw};
    }
    static string Read(IntPtr bar,Rect r,bool debug) {
        Rect tray;
        var occupied=new List<Rect>();
        int right=GetWindowRect(FindWindowEx(bar,IntPtr.Zero,"TrayNotifyWnd",null),out tray)
            ? tray.Left : r.Right;
        if(debug)Console.Error.WriteLine("Taskbar {0},{1},{2},{3} Tray {4}",r.Left,r.Top,r.Right,r.Bottom,right);
        var root=AutomationElement.FromHandle(bar);
        var condition=new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ListItem),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.CheckBox),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.MenuItem));
        foreach(AutomationElement e in root.FindAll(TreeScope.Descendants,condition)){
            var b=e.Current.BoundingRectangle;
            if(b.IsEmpty || b.Width<2 || b.Height<2 || b.Bottom<=r.Top || b.Top>=r.Bottom)continue;
            string cls=e.Current.ClassName;
            if(debug)Console.Error.WriteLine("{0} {1}",cls,b);
            if(b.Right<=r.Left || b.Left>=r.Right)continue;
            if(cls.StartsWith("SystemTray."))right=Math.Min(right,(int)Math.Floor(b.Left));
            else occupied.Add(new Rect { Left=(int)Math.Floor(b.Left), Right=(int)Math.Ceiling(b.Right) });
        }
        // A centred Windows taskbar can leave room on either side of Start.
        // Report only free ranges, never the text or identity of an app.
        if(right>=r.Right || right<=r.Left)return NoGap(r);
        occupied.Sort((a,b)=>a.Left.CompareTo(b.Left));
        int left=r.Left;
        var gaps=new StringBuilder();
        foreach(var app in occupied){
            if(app.Left>=right)break;
            if(app.Left>left)gaps.AppendFormat(" {0} {1}",left,app.Left);
            left=Math.Max(left,app.Right);
        }
        if(left==r.Left)return NoGap(r);
        if(left<right)gaps.AppendFormat(" {0} {1}",left,right);
        if(gaps.Length==0)return NoGap(r);
        var spot=new Point { X=right-50, Y=(r.Top+r.Bottom)/2 };
        // Explorer can jump ahead of topmost windows after a click in the tray.
        bool covered=GetAncestor(WindowFromPoint(spot),2)==bar;
        return string.Join(" ",r.Left,r.Top,right,r.Bottom,covered?1:0)+gaps.ToString();
    }
    // The mini player only needs the foreground rectangle, not any process
    // names or window titles. Do not start the taskbar UI Automation worker.
    static string ForegroundBounds(){
        var foreground=GetForegroundWindow();
        Rect r;
        if(foreground==IntPtr.Zero || !IsWindowVisible(foreground) ||
           IsIconic(foreground) || !GetWindowRect(foreground,out r))return "clear";
        var cls=new StringBuilder(128);
        GetClassName(foreground,cls,cls.Capacity);
        switch(cls.ToString()){
            case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd":
                return "clear";
        }
        return string.Join(" ",r.Left,r.Top,r.Right,r.Bottom);
    }
    static void WatchForeground(){
        ThreadPool.QueueUserWorkItem(delegate { Console.ReadLine(); Environment.Exit(0); });
        string previous=null;
        while(true){
            var next=ForegroundBounds();
            if(next!=previous){Console.WriteLine(next);previous=next;}
            Thread.Sleep(80);
        }
    }
    // Read only the installation path. Never execute the association command
    // or forward its arguments to the player.
    static void FindGame(){
        Console.OutputEncoding=new UTF8Encoding(false);
        foreach(var type in new[]{"osustable.File.osz","osustable.Uri.osu","osu.File.osz"}){
            try{
                string key=@"HKEY_CLASSES_ROOT\"+type+@"\shell\open\command";
                string command=Microsoft.Win32.Registry.GetValue(key,"",null) as string;
                if(String.IsNullOrEmpty(command))continue;
                var match=System.Text.RegularExpressions.Regex.Match(command,
                    @"^\s*""?([a-zA-Z]:\\[^""\r\n]*?\\osu!\.exe)(?:""|\s|$)",
                    System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                if(!match.Success)continue;
                string exe=match.Groups[1].Value;
                if(System.IO.File.Exists(exe))Console.WriteLine(System.IO.Path.GetDirectoryName(exe));
            }catch(System.Exception){ /* Optional association may be unavailable. */ }
        }
    }
    static void Main(string[] args){
        if(args.Length==1 && args[0]=="--find-osu"){FindGame();return;}
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch(EntryPointNotFoundException){}
        if(args.Length==1 && args[0]=="--mini"){WatchForeground();return;}
        if(args.Length>0){
            IntPtr bar=FindWindow("Shell_TrayWnd",null);
            Rect r;
            Layout sample=Measure(true);
            if(sample!=null && GetWindowRect(bar,out r)){
                int y=(r.Top+r.Bottom)/2;
                Console.WriteLine("Taskbar {0}, bounds {1}/{2}, screen {3}, visible {4}, window {5}",bar,r.Top,r.Bottom,GetSystemMetrics(1),Visible(bar,r,sample.screen),IsWindowVisible(bar));
                foreach(var x in new int[]{r.Left+8,r.Right-24}){
                    var handle=GetAncestor(WindowFromPoint(new Point {X=x,Y=y}),2);
                    var name=new StringBuilder(128);
                    GetClassName(handle,name,name.Capacity);
                    Console.WriteLine("{0}: {1} {2}",x,handle,name);
                }
            }
            Console.WriteLine(sample==null?"missing":sample.edge+" "+sample.raw);return;
        }
        // The player supplies the current capsule centre in physical pixels.
        // Closing the parent pipe still stops this helper immediately.
        ThreadPool.QueueUserWorkItem(delegate {
            string line;
            while((line=Console.ReadLine())!=null){
                int centre;
                if(int.TryParse(line,out centre))capsuleX=centre;
                else if(line.StartsWith("display ")){
                    var fields=line.Split(' ');
                    int x,y;
                    if(fields.Length==3 && int.TryParse(fields[1],out x) && int.TryParse(fields[2],out y)){
                        target=new Target {centre=new Point {X=x,Y=y}};
                        refresh.Set();
                    }
                }
            }
            Environment.Exit(0);
        });
        // UI Automation can block on Explorer. Measure the gap separately so the
        // visibility check keeps running when the foreground window changes.
        ThreadPool.QueueUserWorkItem(delegate {
            while(true){
                try { geometry=Measure(false); } catch { geometry=null; }
                refresh.WaitOne(1500);
            }
        });
        // The visibility poll is much faster than the UI Automation scan.
        // Parse positions and prepare both output lines just once per change.
        string last=null, parsed=null, edge=null, clear=null, obscured=null;
        int left=0, top=0, right=0, bottom=0;
        while(true){
            Layout layout=geometry;
            Rect r;
            string next="missing";
            if(layout!=null && GetWindowRect(layout.bar,out r) &&
               r.Left==layout.strip.Left && r.Top==layout.strip.Top && r.Right==layout.strip.Right &&
               r.Bottom==layout.strip.Bottom && Visible(layout.bar,r,layout.screen)){
                IntPtr bar=layout.bar;
                string snapshot=layout.raw;
                if(snapshot!=parsed || edge!=layout.edge){
                    edge=layout.edge;
                    parsed=snapshot;
                    clear=obscured=null;
                    string[] fields=snapshot.Split(' ');
                    if(fields.Length>=5){
                        left=int.Parse(fields[0]); top=int.Parse(fields[1]);
                        right=int.Parse(fields[2]); bottom=int.Parse(fields[3]);
                        if(fields[4]=="-1")clear=snapshot;
                        else if(fields.Length>=7){
                            fields[4]="0"; clear=string.Join(" ",fields);
                            fields[4]="1"; obscured=string.Join(" ",fields);
                        }
                        if(clear!=null)clear=edge+" "+clear;
                        if(obscured!=null)obscured=edge+" "+obscured;
                    }
                }
                if(clear!=null && left==r.Left && top==r.Top && bottom==r.Bottom){
                    if(obscured==null && right==r.Right)next=clear;
                    else if(obscured!=null && right<=r.Right){
                        int x=capsuleX;
                        var spot=new Point {X=x>left&&x<right?x:right-50,Y=(r.Top+r.Bottom)/2};
                        next=GetAncestor(WindowFromPoint(spot),2)==bar?obscured:clear;
                    }
                }
            }
            if(next!=last){Console.WriteLine(next);last=next;}
            Thread.Sleep(24);
        }
    }
    static volatile Layout geometry;
    static volatile int capsuleX=int.MinValue;
}
