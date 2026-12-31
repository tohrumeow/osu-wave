const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {join}=require('node:path')
const {existsSync}=require('node:fs')
const capsule=require('./capsule.js')

// Horizontal bars can use a measured gap on either edge of the display.
function placement(display,gap,options,edge='bottom'){
  const area=display.workArea
  const {y:origin,height:screenHeight}=display.bounds
  const bottom=origin+screenHeight
  if(gap && Math.abs(edge==='top'?gap.y-origin:bottom-gap.y-gap.height)<=3){
    // Clip rounded DPI measurements to the visible strip and leave the
    // notification area and running app buttons their own click targets.
    const {size,position}=capsule.read(options)
    const [maxWidth,maxHeight]=capsule.sizes[size]
    const left=Math.ceil(Math.max(area.x,gap.x))+8
    const right=Math.floor(Math.min(area.x+area.width,gap.x+gap.width))-8
    const width=Math.min(maxWidth,right-left)
    const y=Math.max(origin,gap.y)
    const available=Math.min(bottom,gap.y+gap.height)-y
    if(width>=114 && available>=29 && available<=106){
      const height=Math.min(maxHeight,Math.floor(available)-4)
      const x=left+Math.round((right-left-width)*position/100)
      return {x,y:Math.round(y+(available-height)/2),width,height}
    }
  }
  return null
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

function nearestGap(display,strip,gaps,options,edge){
  const desired=placement(display,strip,options,edge)
  if(!desired)return null
  const centre=desired.x+desired.width/2
  let best,distance=Infinity
  for(const gap of gaps){
    const first=placement(display,gap,{...options,align:'left'},edge)
    if(!first)continue
    const last=placement(display,gap,{...options,align:'right'},edge)
    const x=Math.max(first.x,Math.min(last.x,Math.round(centre-first.width/2)))
    const delta=Math.abs(x+first.width/2-centre)+(first.width<desired.width?display.workArea.width:0)
    if(delta<distance){distance=delta;best={...first,x}}
  }
  return best
}

function besideBar(display,strip,options,edge){
  const {bounds,workArea}=display
  const {size,position}=capsule.read(options)
  const [width,height]=capsule.sizes[size]
  if(edge==='left'||edge==='right'){
    const left=edge==='left'
    const offset=left?strip.x-bounds.x:strip.x+strip.width-bounds.x-bounds.width
    if(Math.abs(offset)>3||strip.width<24||strip.width>=strip.height||
       strip.y<bounds.y-3||strip.y+strip.height>bounds.y+bounds.height+3)return null
    const travel=workArea.height-16-height
    const x=left?Math.ceil(Math.max(strip.x+strip.width,workArea.x))+6:
      Math.floor(Math.min(strip.x,workArea.x+workArea.width))-width-6
    if(travel<0||x<workArea.x||x+width>workArea.x+workArea.width)return null
    return {x,y:workArea.y+8+Math.round(travel*position/100),width,height}
  }
  const top=edge==='top'
  const offset=top?strip.y-bounds.y:strip.y+strip.height-bounds.y-bounds.height
  if(strip.height<24||strip.height>160||Math.abs(offset)>3||
     strip.x<bounds.x-3||strip.x+strip.width>bounds.x+bounds.width+3)return null
  const travel=workArea.width-16-width
  const y=top?Math.ceil(Math.max(strip.y+strip.height,workArea.y))+6:
    Math.floor(Math.min(strip.y,workArea.y+workArea.height))-height-6
  if(travel<0||y<workArea.y||y+height>workArea.y+workArea.height)return null
  return {x:workArea.x+8+Math.round(travel*position/100),y,width,height}
}

function positionCapsule(win,screen,line,options){
  const parts=line.split(' ')
  const edge=['top','bottom','left','right'].includes(parts[0])?parts.shift():'bottom'
  const vertical=edge==='left'||edge==='right'
  const fields=parts.map(Number)
  const [x,y,right,bottom,covered,...ranges]=fields
  const hide=()=>{if(win.isVisible())win.hide()}
  if(!fields.every(Number.isSafeInteger)||fields.length<5||ranges.length%2||right<=x||bottom<=y||
     ![-1,0,1].includes(covered)||covered===-1&&ranges.length)return hide()
  const convert=(start,end)=>screen.screenToDipRect(null,{x:start,y,width:end-start,height:bottom-y})
  const gap=convert(x,right),gaps=[]
  for(let i=0;i<ranges.length;i+=2){
    const start=ranges[i],end=ranges[i+1]
    if(start<(i?ranges[i-1]:x)||start>=end||end>right)return hide()
    gaps.push(convert(start,end))
  }
  const display=screen.getDisplayMatching?.(gap)??screen.getPrimaryDisplay()
  const inside=!vertical&&covered!==-1&&options?.panel!=='above'&&
    (gaps.length?nearestGap(display,gap,gaps,options,edge):placement(display,gap,options,edge))
  const adjacent=options?.panel==='above'||options?.panel==='auto'||covered===-1&&options?.panel!=='gap'
  const rect=inside||adjacent&&besideBar(display,gap,options,edge)
  if(!rect)return hide()
  win.setBounds(rect)
  // On Windows a hidden window can lose its topmost flag when shown.
  if(!win.isVisible())win.showInactive()
  const area=display.workArea
  const start=inside?Math.ceil(Math.max(area.x,gap.x))+8:area.x+8
  const travel=vertical?area.height-16-rect.height:
    inside?Math.floor(Math.min(area.x+area.width,gap.x+gap.width))-start-8-rect.width:area.width-16-rect.width
  const layout={...contentBox(rect,win.getBounds()),travel}
  if(vertical)layout.vertical=true
  else if(gaps.length&&travel>0)layout.position=100*(rect.x-start)/travel
  win.webContents.send('pill-layout',layout)
  if(!win.isAlwaysOnTop()||inside&&covered===1){
    win.setAlwaysOnTop(true,'screen-saver')
    win.moveTop()
  }
  if(!vertical)return Math.round(x+(rect.x+rect.width/2-gap.x)*(right-x)/gap.width)
}

function followDisplay(player,screen,send){
  if(!player)return ()=>{}
  let previous
  function follow(){
    if(player.isDestroyed()||player.isMinimized())return
    const rect=player.getBounds()
    if(!rect)return
    const {bounds}=screen.getDisplayMatching(rect)
    const point=screen.dipToScreenPoint({x:bounds.x+Math.floor(bounds.width/2),y:bounds.y+Math.floor(bounds.height/2)})
    const line='display '+point.x+' '+point.y
    if(line!==previous){send(line);previous=line}
  }
  const events=['move','show','restore']
  for(const name of events)player.on(name,follow)
  screen.on('display-metrics-changed',follow)
  screen.on('display-removed',follow)
  screen.on('display-added',follow)
  follow()
  return ()=>{
    for(const name of events)player.off(name,follow)
    screen.off('display-metrics-changed',follow)
    screen.off('display-removed',follow)
    screen.off('display-added',follow)
  }
}

function attach(win,screen,getStyle,player){
  const exe=join(__dirname,'..','bar-metrics.exe')
  const child=spawn(existsSync(exe)?exe:join(__dirname,'..','dist','bar-metrics.exe'),[],{windowsHide:true})
  let last='missing',closed=false,previous
  child.stdin.on('error',()=>position('missing'))
  const stopFollowing=followDisplay(player,screen,line=>{
    if(child.stdin.writable)child.stdin.write(line+'\n')
  })
  function position(line){
    if(closed||win.isDestroyed())return
    last=line
    const point=positionCapsule(win,screen,line,{panel:'auto',...getStyle()})
    if(Number.isInteger(point)&&point!==previous&&child.stdin.writable)child.stdin.write(point+'\n')
    previous=point
  }
  const relayout=()=>position(last)
  const lines=createInterface({input:child.stdout})
  lines.on('line',position)
  child.once('error',()=>position('missing'))
  child.once('exit',()=>position('missing'))
  const events=['display-added','display-removed','display-metrics-changed']
  for(const name of events)screen.on(name,relayout)
  function detach(){
    closed=true
    stopFollowing()
    for(const name of events)screen.off(name,relayout)
    lines.close()
    child.stdin.end()
  }
  detach.relayout=relayout
  return detach
}

// X11 exposes reserved desktop edges, but not individual panel applets.
// Never fall back to a floating controller inside the work area.
function panelRect({bounds,workArea},options){
  if(!bounds||!workArea)return null
  const bottom=workArea.y+workArea.height
  const strips=[{y:bottom,height:bounds.y+bounds.height-bottom},
    {y:bounds.y,height:workArea.y-bounds.y}]
  const strip=strips.find(r=>r.height>=26&&r.height<=106)
  if(!strip)return null
  const {size,position}=capsule.read(options)
  const [width,h]=capsule.sizes[size]
  const margin=Math.max(12,Math.min(240,Math.round(workArea.width*.2)))
  const travel=workArea.width-2*margin-width
  if(travel<0)return null
  const height=Math.min(h,strip.height-2)
  const rect={x:workArea.x+margin+Math.round(travel*position/100),y:strip.y+Math.floor((strip.height-height)/2),width,height}
  return {rect,travel,position,strip}
}

// On X11 Electron can see the reserved edges but not individual applets.
// Prefer the player's monitor and fall back only to a screen with a panel.
function panelTarget(screen,options,player){
  const bounds=player&&!player.isDestroyed()&&player.getBounds()
  const primary=screen.getPrimaryDisplay()
  const preferred=bounds?screen.getDisplayMatching(bounds):primary
  for(const display of new Set([preferred,primary,...(screen.getAllDisplays?.()||[])])){
    const inline=panelRect(display,options)
    if(inline&&options.panel!=='above')return inline
    if(options.panel==='gap')continue
    const {bounds:b,workArea:a}=display
    const {position}=capsule.read(options)
    for(const [edge,strip] of [
      ['bottom',{x:a.x,y:a.y+a.height,width:a.width,height:b.y+b.height-a.y-a.height}],
      ['top',{x:a.x,y:b.y,width:a.width,height:a.y-b.y}],
      ['left',{x:b.x,y:a.y,width:a.x-b.x,height:a.height}],
      ['right',{x:a.x+a.width,y:a.y,width:b.x+b.width-a.x-a.width,height:a.height}]
    ]){
      const rect=besideBar(display,strip,options,edge)
      if(rect)return {rect,position,strip:a,travel:['left','right'].includes(edge)?0:a.width-16-rect.width}
    }
  }
  return null
}
function attachPanel(win,screen,options,wayland,player){
  const hide=()=>{if(win.isVisible())win.hide()}
  function relayout(){
    if(win.isDestroyed())return
    const target=!wayland&&panelTarget(screen,options(),player)
    if(!target)return hide()
    const {rect,travel,position,strip}=target
    win.setBounds(rect)
    const actual=win.getBounds()
    if(actual.y<strip.y||actual.y+actual.height>strip.y+strip.height||actual.x!==rect.x||Math.abs(actual.y-rect.y)>1)return hide()
    win.webContents.send('pill-layout',{...contentBox(rect,actual),travel,position})
    if(!win.isVisible())win.showInactive()
    if(!win.isAlwaysOnTop())win.setAlwaysOnTop(true)
  }
  const events=['display-added','display-removed','display-metrics-changed']
  for(const name of events)screen.on(name,relayout)
  let last
  function follow(){
    if(player.isDestroyed()||player.isMinimized())return
    const id=screen.getDisplayMatching(player.getBounds()).id
    if(last!==id){last=id;relayout()}
  }
  for(const name of ['move','show','restore'])player?.on(name,follow)
  function detach(){
    for(const name of events)screen.removeListener(name,relayout)
    for(const name of ['move','show','restore'])player?.removeListener(name,follow)
  }
  detach.relayout=relayout
  relayout()
  return detach
}
module.exports={attachPanel,panelRect,panelTarget,attach,placement,nearestGap,contentBox,positionCapsule,followDisplay}
