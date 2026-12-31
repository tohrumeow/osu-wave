// Desktop Preview. Chromium chooses its compositor before app.ready.
const fs=require('node:fs')
const path=require('node:path')

function linuxDefault(){
  let nodes
  try{nodes=fs.readdirSync('/dev/dri').filter(n=>/^renderD\d+$/.test(n))}
  catch{return false}
  if(nodes.length!==1)return nodes.length>0
  // VirtualBox exposes a VMSVGA render node even when Chromium cannot
  // initialize it. Avoid repeated GPU restarts on that single-adapter VM.
  // Preserve the usual default for VMware, passthrough GPUs and unknown hosts.
  const read=file=>fs.readFileSync(file,'utf8').trim()
  try{
    const device='/sys/class/drm/'+nodes[0]+'/device/'
    return !(read(device+'vendor')==='0x15ad'&&read(device+'device')==='0x0405'&&
      read('/sys/class/dmi/id/product_name')==='VirtualBox')
  }catch{return true}
}

module.exports=function graphicsMode(app,platform=process.platform){
  // Let real GPU drivers render by default. Software-only desktops and
  // virtual machines avoid an unnecessary software GL compositor.
  if(platform==='linux'){
    const config=path.join(app.getPath('userData'),'graphics-linux')
    let enabled
    try{
      const stored=fs.readFileSync(config,'utf8').trim()
      if(stored==='on'||stored==='off')enabled=stored==='on'
    }catch{}
    if(enabled===undefined)enabled=linuxDefault()
    if(!enabled)app.disableHardwareAcceleration()
    return value=>{
      if(typeof value==='boolean'&&value!==enabled){
        const temp=config+'.tmp'
        fs.writeFileSync(temp,value?'on':'off',{mode:0o600})
        fs.renameSync(temp,config)
        enabled=value
      }
      return enabled
    }
  }
  const file=path.join(app.getPath('userData'),'hardware-acceleration')
  let enabled=fs.existsSync(file)
  if(!enabled)app.disableHardwareAcceleration()
  // Keep the GPU compositor and accelerated media. Raster worker threads
  // paint the UI tiles without waiting behind cold driver shader compilation.
  else if(process.platform==='win32'&&app.commandLine&&!app.commandLine.hasSwitch('enable-gpu-rasterization')){
    app.commandLine.appendSwitch('disable-gpu-rasterization')
  }
  return value=>{
    if(typeof value==='boolean'&&value!==enabled){
      if(value)fs.writeFileSync(file,'1',{flag:'wx'})
      else fs.rmSync(file,{force:true})
      enabled=value
    }
    return enabled
  }
}
