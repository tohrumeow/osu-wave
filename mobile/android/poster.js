function shift(path,dx){
  return path.replace(/([MLH])(-?\d+)/g,(_,cmd,x)=>cmd+String(Number(x)+dx))
}
const ctx=document.querySelector('canvas').getContext('2d',{alpha:false})
const music={title:s=>s.title,artist:s=>s.artist}
let locale='ru',version=0
function language(){return locale}
function tr(value){
  if(locale==='ru')return value
  return {'Чаще всего слушаю':'Most played','Самый популярный трек':'Top track','Топ исполнителей':'Top artists',
    'Прослушивания':'plays','Время прослушивания':'Listening time','Самый активный день':'Busiest day'}[value]||value
}
function cover(song,x,y,size){
  const img=song&&song.image
  if(img)ctx.drawImage(img,x,y,size,size)
  else{
    ctx.fillStyle='#25212a';ctx.fillRect(x,y,size,size)
    for(const [fill,r] of [['#101013',.46],['#ff80ab',.15],['#101013',.018]]){
      ctx.fillStyle=fill;ctx.beginPath();ctx.arc(x+size/2,y+size/2,size*r,0,Math.PI*2);ctx.fill()
    }
  }
}
function picture(url){
  return new Promise(resolve=>{
    const img=new Image()
    img.onload=()=>resolve(img)
    img.onerror=()=>resolve(null)
    img.src=url
  })
}
async function renderPoster(payload,cut){
  const task=++version
  const p=JSON.parse(decodeURIComponent(escape(atob(payload))))
  locale=p.locale
  const songs=p.songs
  const artists=[]
  for(const s of songs)if(s.artist&&!artists.some(a=>a.artist===s.artist))artists.push(s)
  const info={songs,artists,year:{partial:false},peak:p.peak}
  const fields=[[tr('Время прослушивания'),p.time],
    [locale==='ru'?'Треков в топе':'Top tracks',String(songs.length)],
    [locale==='ru'?'Артистов в топе':'Top artists',String(artists.length)],
    [tr('Прослушивания'),String(p.plays)]]
  await Promise.all(songs.slice(0,3).map(async s=>{if(s.art)s.image=await picture(s.art)}))
  await document.fonts.load('800 32px Manrope').catch(()=>{})
  const texture=cut?await picture('wrapped-cut.jpg'):null
  if(version!==task)return
  ctx.save()
  try{
    paint(ctx,info,fields,cut,texture)
    requestAnimationFrame(()=>{
      if(task!==version)return
      const box=ctx.canvas.getBoundingClientRect()
      document.title=box.width>0&&box.height>0?'ready-'+cut:'error layout '+box.width+'x'+box.height
    })
  }
  catch(e){document.title='error '+e.message}
  finally{ctx.restore()}
}
