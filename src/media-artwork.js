// The audio document outlives the UI. Keep only the active cover, never the
// child window, a track object or an image element from a detached frame.
function createMediaArtwork(session,missingCover){
  let active,pending=Promise.resolve()
  function encode(image){
    const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height
    const crop=Math.min(w,h),size=Math.min(192,crop)
    if(!size)return
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=size
    try{
      const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
      ctx.drawImage(image,(w-crop)/2,(h-crop)/2,crop,crop,0,0,size,size)
      return {src:canvas.toDataURL('image/jpeg',.9),sizes:size+'x'+size,type:'image/jpeg'}
    }finally{canvas.width=canvas.height=0}
  }
  async function load(entry){
    const {cover,controller}=entry
    if(entry!==active||entry.art)return
    const response=await fetch(cover,{signal:controller.signal})
    const limit=16*1024*1024
    if(!response.ok||Number(response.headers.get('content-length'))>limit){
      await response.body?.cancel()
      return
    }
    const blob=await response.blob()
    if(active!==entry||blob.size>limit)return
    // File extensions are optional in lazer. Let the decoder inspect the bytes.
    const bitmap=await createImageBitmap(blob,{resizeWidth:352,resizeQuality:'medium'})
    try{if(active===entry)return encode(bitmap)}
    finally{bitmap.close()}
  }
  function apply(entry,art){
    if(entry!==active||entry.art||!art)return
    entry.art=art
    session.metadata.artwork=[art]
  }
  // Reuse a decoded sleeve. null means it is still loading. Without
  // a sleeve (tray, guest, custom mini background), read the cover here.
  return function update(title,artist,cover,image){
    if(title==null){
      active?.controller?.abort()
      active=undefined
      session.metadata=null
      return
    }
    // Chromium can retain the previous mpris:artUrl when sent an empty list.
    // Reuse the local logo for coverless tracks, including in the tray.
    if(!cover&&missingCover){
      cover=missingCover
      image=undefined
    }
    if(!active||active.cover!==cover){
      active?.controller?.abort()
      active={cover}
    }
    const entry=active
    if(entry.title!==title||entry.artist!==artist){
      entry.title=title
      entry.artist=artist
      session.metadata=new MediaMetadata({title,artist,artwork:entry.art?[entry.art]:[]})
    }
    if(!cover||entry.art||typeof cover!=='string')return
    try{
      if(/^https:\/\/assets\.ppy\.sh\//.test(cover))return apply(entry,{src:cover})
      if(!/^file:\/\/\/(?!\/)/.test(cover)&&!/^data:image\/(jpeg|png|webp|gif);base64,/.test(cover))return
      if(image!==undefined){
        if(image?.naturalWidth)apply(entry,encode(image))
        return
      }
      // Only one tray decode at a time, even while skipping through a queue.
      // Remember failures until the next cover to avoid retrying on each seek.
      if(entry.requested||cover.length>12*1024*1024)return
      entry.requested=true
      entry.controller=new AbortController()
      pending=pending.then(()=>load(entry)).then(art=>apply(entry,art))
        .catch(()=>{}).finally(()=>{entry.controller=null})
    }catch{} // Missing or unreadable art must never block audio or controls.
  }
}
if(typeof module!=='undefined')module.exports=createMediaArtwork
