// Read-only geometry probe for the primary Windows taskbar.
// Emits physical pixels. No resizing or reparenting of Explorer windows.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Threading;
using System.Text;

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
    static bool Visible(IntPtr bar, Rect r) {
        if(bar==IntPtr.Zero || !IsWindowVisible(bar) || r.Top<0 ||
           r.Top+24>GetSystemMetrics(1) || r.Bottom>GetSystemMetrics(1)+2)return false;
        int y=(r.Top+r.Bottom)/2;
        // Test the tray itself, never a point inside our own capsule.
        var clock=GetAncestor(WindowFromPoint(new Point {X=r.Right-24,Y=y}),2);
        var start=GetAncestor(WindowFromPoint(new Point {X=r.Left+8,Y=y}),2);
        if(clock!=bar && start!=bar)return false;
        Rect bounds;
        var foreground=GetForegroundWindow();
        if(foreground!=bar && !IsIconic(foreground) && GetWindowRect(foreground,out bounds) &&
           bounds.Left<=r.Left+1 && bounds.Right>=r.Right-1 && bounds.Top<=0 && bounds.Bottom>=r.Bottom-1){
            var cls=new StringBuilder(128);
            GetClassName(foreground,cls,cls.Capacity);
            if(cls.ToString()!="Progman" && cls.ToString()!="WorkerW")return false;
        }
        return true;
    }
    static int ProbeSpot(Rect r, string gapsField) {
        int px = probeX;
        if(px >= r.Left && px < r.Right) return px;
        if(gapsField != "-"){
            string[] parts = gapsField.Split(',');
            string[] lastGap = parts[parts.Length - 1].Split(':');
            int gr;
            if(lastGap.Length == 2 && int.TryParse(lastGap[1], out gr))
                return Math.Max(r.Left + 8, Math.Min(r.Right - 8, gr - 50));
        }
        return Math.Max(r.Left + 8, r.Right - 50);
    }
    static string Read(bool debug) {
        IntPtr bar=FindWindow("Shell_TrayWnd",null);
        Rect r,tray;
        if(!GetWindowRect(bar,out r) || r.Right<=r.Left || r.Bottom<=r.Top)return "missing";
        int trayEdge=GetWindowRect(FindWindowEx(bar,IntPtr.Zero,"TrayNotifyWnd",null),out tray)
            ? tray.Left : r.Right;
        if(trayEdge<r.Left || trayEdge>r.Right)trayEdge=r.Right;
        if(debug)Console.Error.WriteLine("Taskbar {0},{1},{2},{3} Tray {4}",r.Left,r.Top,r.Right,r.Bottom,trayEdge);
        var root=AutomationElement.FromHandle(bar);
        var condition=new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ListItem),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.CheckBox),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.MenuItem));
        var occupied=new List<int[]>();
        foreach(AutomationElement e in root.FindAll(TreeScope.Descendants,condition)){
            var b=e.Current.BoundingRectangle;
            if(b.IsEmpty || b.Width<2 || b.Height<2 || b.Bottom<=r.Top || b.Top>=r.Bottom)continue;
            string cls=e.Current.ClassName;
            if(debug)Console.Error.WriteLine("{0} {1}",cls,b);
            if(cls.StartsWith("SystemTray.") || b.Left>=trayEdge)trayEdge=Math.Min(trayEdge,(int)b.Left);
            else occupied.Add(new int[]{(int)Math.Floor(b.Left),(int)Math.Ceiling(b.Right)});
        }
        if(trayEdge==r.Right || occupied.Count==0)return "missing";
        occupied.Sort((a,b)=>a[0]!=b[0]?a[0].CompareTo(b[0]):a[1].CompareTo(b[1]));
        var gaps=new List<string>();
        int cursor=r.Left;
        foreach(var item in occupied){
            int s=Math.Max(r.Left,item[0]);
            int e=Math.Min(trayEdge,item[1]);
            if(e<=s)continue;
            if(s-cursor>=40)gaps.Add(cursor+":"+s);
            if(e>cursor)cursor=e;
        }
        if(trayEdge-cursor>=40)gaps.Add(cursor+":"+trayEdge);
        string gapsField=gaps.Count>0?string.Join(",",gaps.ToArray()):"-";
        var spot=new Point { X=ProbeSpot(r,gapsField), Y=(r.Top+r.Bottom)/2 };
        // Explorer can jump ahead of topmost windows after a click in the tray.
        bool covered=GetAncestor(WindowFromPoint(spot),2)==bar;
        return string.Join(" ",r.Left,r.Top,r.Right,r.Bottom,covered?1:0,gapsField);
    }
    static void Main(string[] args){
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch(EntryPointNotFoundException){}
        if(args.Length>0){
            IntPtr bar=FindWindow("Shell_TrayWnd",null);
            Rect r;
            if(GetWindowRect(bar,out r)){
                int y=(r.Top+r.Bottom)/2;
                Console.WriteLine("Taskbar {0}, bounds {1}/{2}, screen {3}, visible {4}, window {5}",bar,r.Top,r.Bottom,GetSystemMetrics(1),Visible(bar,r),IsWindowVisible(bar));
                foreach(var x in new int[]{r.Left+8,r.Right-24}){
                    var handle=GetAncestor(WindowFromPoint(new Point {X=x,Y=y}),2);
                    var name=new StringBuilder(128);
                    GetClassName(handle,name,name.Capacity);
                    Console.WriteLine("{0}: {1} {2}",x,handle,name);
                }
            }
            Console.WriteLine(Read(true));return;
        }
        ThreadPool.QueueUserWorkItem(delegate {
            string line;
            while((line=Console.ReadLine())!=null){
                int x;
                if(int.TryParse(line.Trim(),out x))probeX=x;
            }
            Environment.Exit(0);
        });
        // UI Automation can block on Explorer. Measure the gap separately so the
        // visibility check keeps running when the foreground window changes.
        ThreadPool.QueueUserWorkItem(delegate {
            while(true){
                try { geometry=Read(false); } catch { geometry="missing"; }
                Thread.Sleep(1500);
            }
        });
        string last=null;
        while(true){
            IntPtr bar=FindWindow("Shell_TrayWnd",null);
            Rect r;
            string next="missing";
            if(GetWindowRect(bar,out r) && Visible(bar,r)){
                string[] fields=geometry.Split(' ');
                if(fields.Length==6 && int.Parse(fields[1])==r.Top && int.Parse(fields[3])==r.Bottom){
                    var spot=new Point {X=ProbeSpot(r,fields[5]),Y=(r.Top+r.Bottom)/2};
                    fields[4]=GetAncestor(WindowFromPoint(spot),2)==bar?"1":"0";
                    next=string.Join(" ",fields);
                }
            }
            if(next!=last){Console.WriteLine(next);last=next;}
            Thread.Sleep(24);
        }
    }
    static volatile string geometry="missing";
    static volatile int probeX=-1;
}
