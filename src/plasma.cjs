// KDE owns placement. Only the pixels of the existing capsule go into the panel.
const fs=require('node:fs')
const path=require('node:path')
const http=require('node:http')
const {randomBytes,randomInt}=require('node:crypto')
const {sizes}=require('./capsule.js')
const id='app.osuwave.capsule'

// Runs in plasmashell. Keep the script independent of track names and user input.
function ensurePanelWidget(){
  const plugin='app.osuwave.capsule'
  const all=panels()
  let target=null,best=-1
  for(const panel of all){
    if(panel.location!=='top'&&panel.location!=='bottom')continue
    const widgets=panel.widgets()
    let score=panel.location==='bottom'?1:0
    for(const widget of widgets){
      if(widget.type===plugin)return
      if(widget.type==='org.kde.plasma.taskmanager'||widget.type==='org.kde.plasma.icontasks')score+=4
      if(widget.type==='org.kde.plasma.systemtray')score+=2
    }
    if(!panel.locked&&score>best){target=panel;best=score}
  }
  if(target)target.addWidget(plugin)
}

function placeWidget(run=require('node:child_process').execFile){
  const script='('+ensurePanelWidget.toString()+')()'
  const service='org.kde.plasmashell',object='/PlasmaShell',method='org.kde.PlasmaShell.evaluateScript'
  const args=[service,object,method,script]
  const commands=[
    ['/usr/bin/qdbus6',args],['/usr/lib/qt6/bin/qdbus',args],
    ['/usr/bin/gdbus',['call','--session','--dest',service,'--object-path',object,'--method',method,script]],
    ['/usr/bin/busctl',['--user','call',service,object,'org.kde.PlasmaShell','evaluateScript','s',script]],
    ['/usr/bin/qdbus',args]
  ]
  let cancelled=false,child
  function next(){
    if(cancelled||!commands.length)return
    const [file,argv]=commands.shift()
    child=run(file,argv,{timeout:3500,maxBuffer:16384},error=>{
      if(error?.code==='ENOENT')next()
    })
  }
  next()
  return ()=>{cancelled=true;if(child?.exitCode===null)child.kill()}
}
exports.placeWidget=placeWidget

function install(data){
  const dir=path.join(data,'plasma','plasmoids',id)
  const ui=path.join(dir,'contents','ui')
  for(const folder of [dir,path.dirname(ui),ui]){
    fs.mkdirSync(folder,{recursive:true,mode:0o700})
    const info=fs.lstatSync(folder)
    if(!info.isDirectory()||process.getuid&&info.uid!==process.getuid())throw Error('Invalid widget folder')
    fs.chmodSync(folder,0o700)
  }
  const config=path.join(dir,'panel.json')
  if(!fs.existsSync(config))fs.writeFileSync(config,JSON.stringify({
    token:randomBytes(32).toString('hex'),port:randomInt(49152,65536)
  }),{flag:'wx',mode:0o600})
  const {token,port}=JSON.parse(fs.readFileSync(config,'utf8'))
  if(!Number.isInteger(port)||port<49152||port>65535||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid panel configuration')
  function publish(file,content){
    const tmp=file+'.'+process.pid
    fs.writeFileSync(tmp,content,{flag:'wx',mode:0o600})
    fs.renameSync(tmp,file)
  }
  publish(path.join(ui,'main.qml'),fs.readFileSync(path.join(__dirname,'plasma.qml'),'utf8')
    .replace('__PORT__',port).replace('__TOKEN__',token))
  publish(path.join(dir,'metadata.json'),JSON.stringify({
    KPackageStructure:'Plasma/Applet','X-Plasma-API-Minimum-Version':'6.0',
    KPlugin:{Id:id,Name:'osu!wave',Icon:'multimedia-player',Category:'Multimedia',Version:'1.0',Description:'osu!wave panel player'}
  }))
  return {token,port}
}

exports.attach=function(win,data,style,visible,failed,manual,gnome=false){
  const web=win.webContents,waiting=new Set(),session=randomBytes(8).toString('hex')
  let cancelPlacement,notice,width,frame,revision=0,idle,closed=false
  const server=http.createServer({requestTimeout:5000},(req,res)=>{
    const reject=()=>res.writeHead(403).end()
    if(closed||req.method!=='POST'||req.headers.host!=='127.0.0.1:'+port||
       req.headers['x-wave-panel']!==token||req.headers.origin&&req.headers.origin!=='null')return reject()
    res.setHeader('Cache-Control','no-store')
    if(req.url!=='/frame'){
      const input=/^\/(enter|leave|up|down|click\/\d{1,4}\/\d{1,4})$/.exec(req.url)
      if(!input||!detach.active)return reject()
      const [action,x,y]=input[1].split('/')
      if(+x>1000||+y>1000)return reject()
      web.send('panel-input',action,+x,+y)
      return res.writeHead(204).end()
    }
    let body=''
    req.on('data',chunk=>{if(chunk.length+body.length>80)req.destroy();else body+=chunk})
    req.on('end',()=>{
      if(closed||waiting.size>=4)return reject()
      if(!detach.active){
        clearTimeout(notice)
        detach.active=true
        web.startPainting()
        visible(true)
        web.invalidate()
      }
      clearTimeout(idle)
      idle=setTimeout(()=>{
        detach.active=false
        frame=null
        web.send('panel-input','leave')
        web.stopPainting()
        visible(false)
      },18000)
      if(frame&&body!==frame.id)return deliver(res)
      waiting.add(res)
      const timeout=setTimeout(()=>res.end(gnome?'':'{}'),15000)
      res.once('close',()=>{clearTimeout(timeout);waiting.delete(res)})
    })
  })
  let token,port
  function deliver(res){
    if(gnome){
      res.setHeader('Content-Type','application/octet-stream')
      res.setHeader('X-Wave-Frame',frame.id)
      res.setHeader('X-Wave-Size',frame.size)
      return res.end(frame.pixels)
    }
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(frame))
  }
  function paint(event,dirty,image){
    if(closed||!detach.active||image.isEmpty())return
    const id=session+':'+(++revision)
    if(gnome){
      // On x64 the Electron surface is already premultiplied BGRA, which
      // GNOME can paint directly without encoding or decoding PNG frames.
      const pixels=image.toBitmap(),size=image.getSize()
      if(!size.width||!size.height||pixels.length>524288)return
      const factor=Math.sqrt(pixels.length/(4*size.width*size.height))
      const w=Math.round(size.width*factor),h=Math.round(size.height*factor)
      if(w*h*4!==pixels.length)return
      frame={id,pixels,size:w+'x'+h}
    }else frame={width,id,image:'data:image/png;base64,'+image.toPNG().toString('base64')}
    for(const res of waiting)deliver(res)
    waiting.clear()
  }
  function detach(){
    closed=true
    clearTimeout(notice)
    cancelPlacement?.()
    clearTimeout(idle)
    web.removeListener('paint',paint)
    server.close()
    server.closeAllConnections()
    if(detach.active)visible(false)
    detach.active=false
  }
  detach.relayout=()=>{
    const [w,height]=sizes[style().size]
    width=w
    frame=null
    win.setSize(width,height)
    web.send('pill-layout',{width,height,left:0,top:0,travel:0,position:0})
    if(detach.active)web.invalidate()
  }
  try{
    if(gnome){
      token=randomBytes(32).toString('hex')
      port=0
    }else ({token,port}=install(data))
    web.setFrameRate(gnome?24:30)
    web.stopPainting()
    web.on('paint',paint)
    detach.relayout()
    server.on('error',failed)
    server.listen(port,'127.0.0.1',()=>{
      if(closed||!manual)return
      if(gnome){
        port=server.address().port
        try{cancelPlacement=require('./linux-gnome.cjs').publish({token,port})}
        catch{detach();failed();return}
      }else cancelPlacement=placeWidget()
      notice=setTimeout(()=>{if(!closed&&!detach.active)manual()},9000)
    })
  }catch{failed()}
  return detach
}
