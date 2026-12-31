const themeFile=(()=>{
  const motifs='none moon orbit note bolt cat snow bloom sun leaf pumpkin star heart upload'.split(' ')
  const fields='name accent tint shade motif rightMotif iconSize iconOpacity photo motifImage rightMotifImage'.split(' ')
  function check(ok){if(!ok)throw Error('Invalid theme')}
  async function picture(url,icon){
    check(typeof url==='string'&&url.length<=(icon?131072:2999999))
    const mime=/^data:(image\/(?:png|jpeg|webp));base64,/.exec(url)?.[1]
    check(mime&&(!icon||mime==='image/png'))
    const binary=atob(url.slice(url.indexOf(',')+1))
    check(btoa(binary)===url.slice(url.indexOf(',')+1))
    check(mime==='image/png'?binary.startsWith('\x89PNG\r\n\x1a\n'):mime==='image/jpeg'?binary.startsWith('\xff\xd8\xff'):binary.startsWith('RIFF')&&binary.slice(8,12)==='WEBP')
    const data=new Uint8Array(binary.length)
    for(let i=0;i<data.length;i++)data[i]=binary.charCodeAt(i)
    const limit=icon?96:1280
    const view=new DataView(data.buffer)
    if(mime==='image/png')check(Math.max(view.getUint32(16),view.getUint32(20))<=limit)
    const decoder=new ImageDecoder({type:mime,data,preferAnimation:true})
    try{
      await decoder.tracks.ready
      check(decoder.tracks.selectedTrack.frameCount===1)
      const {image}=await decoder.decode({frameIndex:0})
      try{check(Math.max(image.displayWidth,image.displayHeight)<=limit)}
      finally{image.close()}
    }finally{decoder.close()}
  }
  async function parse(raw){
    check(typeof raw==='string'&&raw.length<=4194304&&new TextEncoder().encode(raw).length<=4194304)
    const file=JSON.parse(raw),t=file.theme
    check(file.format==='osu!wave-theme'&&file.version===1&&file.target==='mini'&&Object.keys(file).length===4)
    check(Object.keys(t).every(k=>fields.includes(k)))
    check((raw.match(/"(?:\\.|[^"\\])*"\s*:/g)||[]).length===Object.keys(t).length+4)
    check(typeof t.name==='string'&&t.name.trim()===t.name&&t.name.length&&t.name.length<=24&&!/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(t.name))
    for(const c of [t.accent,t.tint])check(typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))
    for(const [n,min,max] of [[t.shade,15,90],[t.iconSize,14,36],[t.iconOpacity,0,100]])check(Number.isInteger(n)&&n>=min&&n<=max)
    for(const key of ['motif','rightMotif']){
      check(motifs.includes(t[key]))
      if(t[key]==='upload')await picture(t[key+'Image'],true)
      else check(!Object.hasOwn(t,key+'Image'))
    }
    if(Object.hasOwn(t,'photo'))await picture(t.photo,false)
    return t
  }
  async function encode(draft,name){
    const theme={name}
    for(const k of fields.slice(1,8))theme[k]=['shade','iconSize','iconOpacity'].includes(k)?Number(draft[k]):draft[k]
    if(draft.photo)theme.photo=draft.photo
    for(const key of ['motif','rightMotif'])if(theme[key]==='upload')theme[key+'Image']=draft[key+'Image']
    const raw=JSON.stringify({format:'osu!wave-theme',version:1,target:'mini',theme},null,2)
    await parse(raw)
    return raw
  }
  return {parse,encode}
})()
if(typeof module!=='undefined')module.exports=themeFile
