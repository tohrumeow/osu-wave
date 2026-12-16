const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {join}=require('node:path')
const {existsSync}=require('node:fs')

const MODES=new Set(['left','center','right','custom'])

function normalizeLayout(layout){
  const mode=MODES.has(layout?.mode)?layout.mode:'right'
  const raw=Number(layout?.offset)
  const offset=Number.isFinite(raw)?Math.max(0,Math.min(1,raw)):0.5
  return {mode,offset}
}

function parseLine(screen,line){
  if(!line || line==='missing')return {metrics:null,covered:false}
  const parts=line.trim().split(' ')
  if(parts.length<5)return {metrics:null,covered:false}
  const [x,y,right,bottom,covered]=parts.slice(0,5).map(Number)
  if(!(right>x && bottom>y))return {metrics:null,covered:false}
  if(parts.length===5){
    const gap=screen.screenToDipRect(null,{x,y,width:right-x,height:bottom-y})
    return {metrics:{bar:null,gaps:[gap]},covered:Boolean(covered)}
  }
  const bar=screen.screenToDipRect(null,{x,y,width:right-x,height:bottom-y})
  const gaps=[]
  if(parts[5] && parts[5]!=='-'){
    for(const pair of parts[5].split(',')){
      const [gl,gr]=pair.split(':').map(Number)
      if(gr>gl)gaps.push(screen.screenToDipRect(null,{x:gl,y,width:gr-gl,height:bottom-y}))
    }
  }
  return {metrics:{bar,gaps},covered:Boolean(covered)}
}

function barTrack(display,metrics){
  const ref=metrics?.bar || (Array.isArray(metrics?.gaps)?metrics.gaps[0]:metrics)
  const bottom=display.bounds.y+display.bounds.height
  const top=ref?ref.y:bottom
  if(!ref || Math.abs(bottom-ref.y-ref.height)>3 || bottom-top<25)return null
  const y=Math.max(top,ref.y)
  const available=Math.min(bottom,ref.y+ref.height)-y
  if(available<29 || available>106)return null
  const height=Math.min(32,Math.floor(available)-4)
  const area=display.workArea
  const barRect=metrics?.bar || {x:area.x,y:ref.y,width:area.width,height:ref.height}
  const minX=Math.ceil(Math.max(area.x,barRect.x)+8)
  const maxRight=Math.floor(Math.min(area.x+area.width,barRect.x+barRect.width)-8)
  const width=Math.min(162,maxRight-minX)
  if(width<114)return null
  return {
    y:Math.round(y+(available-height)/2),
    height,minX,maxX:maxRight-width,maxRight,width,
    center:(minX+maxRight)/2
  }
}

// Only place the capsule inside a visible strip of the primary taskbar.
function placement(display,metrics,layout){
  const {mode,offset}=normalizeLayout(layout)
  const track=barTrack(display,metrics)
  if(!track)return null
  if(mode==='custom'){
    const x=Math.round(track.minX+offset*Math.max(0,track.maxX-track.minX))
    return {x,y:track.y,width:track.width,height:track.height}
  }
  const area=display.workArea
  const rawGaps=Array.isArray(metrics?.gaps)?metrics.gaps:(metrics?[metrics]:[])
  const usable=[]
  for(const gap of rawGaps){
    if(!gap)continue
    // Clip rounded DPI measurements to the visible strip and leave the
    // notification area and running app buttons their own click targets.
    const left=Math.ceil(Math.max(area.x,gap.x)+8)
    const right=Math.floor(Math.min(area.x+area.width,gap.x+gap.width)-8)
    const width=Math.min(162,right-left)
    if(width>=114)usable.push({left,right,width})
  }
  if(!usable.length)return null
  if(mode==='left'){
    const gap=usable[0]
    return {x:gap.left,y:track.y,width:gap.width,height:track.height}
  }
  if(mode==='center'){
    let best=null,bestDist=Infinity
    for(const gap of usable){
      const x=Math.max(gap.left,Math.min(gap.right-gap.width,Math.round(track.center-gap.width/2)))
      const dist=Math.abs(x+gap.width/2-track.center)
      if(dist<bestDist){
        bestDist=dist
        best={x,y:track.y,width:gap.width,height:track.height}
      }
    }
    return best
  }
  const gap=usable[usable.length-1]
  return {x:gap.right-gap.width,y:track.y,width:gap.width,height:track.height}
}

// Windows may enlarge or shift a transparent host near the bottom edge.
// Align the painted capsule to the requested screen coordinates inside it.
function contentBox(target,host){
  const width=Math.min(target.width,host.width)
  const height=Math.min(target.height,host.height)
  return {
    left:Math.max(0,Math.min(target.x-host.x,host.width-width)),
    top:Math.max(0,Math.min(target.y-host.y,host.height-height)),
    width,height
  }
}

function positionCapsule(win,screen,line,layout){
  const {metrics,covered}=parseLine(screen,line)
  const rect=placement(screen.getPrimaryDisplay(),metrics,layout)
  if(!rect){if(win.isVisible())win.hide();return null}
  win.setBounds(rect)
  // On Windows a hidden window can lose its topmost flag when shown.
  if(!win.isVisible())win.showInactive()
  win.webContents.send('pill-layout',contentBox(rect,win.getBounds()))
  if(!win.isAlwaysOnTop()||covered){
    win.setAlwaysOnTop(true,'screen-saver')
    win.moveTop()
  }
  return rect
}

function attach(win,screen,initialLayout,onPositionChange){
  const exe=join(__dirname,'..','bar-metrics.exe')
  const child=spawn(existsSync(exe)?exe:join(__dirname,'..','dist','bar-metrics.exe'),[],{windowsHide:true})
  let last='missing',closed=false,currentRect=null,lastProbeX=null,dragState=null
  let layout=normalizeLayout(initialLayout)
  function syncProbe(rect){
    if(closed||!rect||!child.stdin.writable)return
    let px
    if(typeof screen.dipToScreenRect==='function'){
      const phys=screen.dipToScreenRect(win,rect)
      px=Math.round(phys.x+phys.width/2)
    }else{
      const scale=screen.getPrimaryDisplay().scaleFactor||1
      px=Math.round((rect.x+rect.width/2)*scale)
    }
    if(px!==lastProbeX){
      lastProbeX=px
      try{child.stdin.write(px+'\n')}catch{}
    }
  }
  function position(line){
    if(closed||win.isDestroyed())return
    last=line
    if(dragState){
      if(line==='missing'){
        dragState=null
        if(win.isVisible())win.hide()
        return
      }
      const {metrics}=parseLine(screen,line)
      const track=barTrack(screen.getPrimaryDisplay(),metrics)
      if(track)dragState.track=track
      return
    }
    currentRect=positionCapsule(win,screen,line,layout)
    syncProbe(currentRect)
  }
  const relayout=()=>position(last)
  const lines=createInterface({input:child.stdout})
  lines.on('line',position)
  child.once('error',()=>position('missing'))
  child.once('exit',()=>position('missing'))
  screen.on('display-metrics-changed',relayout)
  return {
    setPosition(next){
      layout=normalizeLayout(next)
      if(!dragState)relayout()
    },
    drag(phase){
      if(closed||win.isDestroyed())return
      if(phase==='start'){
        const {metrics}=parseLine(screen,last)
        const track=barTrack(screen.getPrimaryDisplay(),metrics)
        if(!track)return
        const cursorX=screen.getCursorScreenPoint().x
        const box=currentRect||win.getBounds()
        const anchorX=box.width===track.width
          ? cursorX-box.x
          : Math.round(((cursorX-box.x)/Math.max(1,box.width))*track.width)
        dragState={
          anchorX:Math.max(0,Math.min(track.width,anchorX)),
          track,offset:layout.offset,moved:false
        }
        return
      }
      if(phase==='move'){
        if(!dragState)return
        const {anchorX,track}=dragState
        const cursorX=screen.getCursorScreenPoint().x
        const x=Math.max(track.minX,Math.min(track.maxX,Math.round(cursorX-anchorX)))
        const offset=track.maxX>track.minX?(x-track.minX)/(track.maxX-track.minX):0.5
        dragState.offset=offset
        dragState.moved=true
        layout={mode:'custom',offset}
        const rect={x,y:track.y,width:track.width,height:track.height}
        win.setBounds(rect)
        currentRect=rect
        win.webContents.send('pill-layout',contentBox(rect,win.getBounds()))
        syncProbe(rect)
        return
      }
      if(phase==='end'){
        if(!dragState)return
        const {moved,offset}=dragState
        dragState=null
        if(moved){
          layout=normalizeLayout({mode:'custom',offset})
          onPositionChange?.(layout)
        }
        relayout()
      }
    },
    stop(){
      closed=true
      dragState=null
      screen.off('display-metrics-changed',relayout)
      lines.close()
      child.stdin.end()
    }
  }
}

module.exports={attach,placement,contentBox,positionCapsule,parseLine,barTrack,normalizeLayout}
