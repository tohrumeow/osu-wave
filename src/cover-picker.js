// Only opened for a local recording. Reuse the list's bounded thumbnail queue.
function openCoverPicker(track){
  const box=$('coverPicker'),grid=$('coverGrid'),hint=$('coverHint'),reset=$('coverReset')
  const prev=$('coverPrevious'),next=$('coverNext')
  const {targets,images}=music.coverOptions(track,lastResult?.tracks||[])
  const count=6
  let page=Math.max(0,Math.floor(images.findIndex(item=>item.url===track.cover)/count))
  function apply(choice){
    const saved=music.coverPreferences(localStorage.trackCovers)
    for(const audio of targets){
      if(choice)saved.set(audio,{url:choice.url,owner:choice.owner})
      else saved.delete(audio)
    }
    try{
      if(saved.size)localStorage.trackCovers=JSON.stringify([...saved])
      else localStorage.removeItem('trackCovers')
    }catch{hint.textContent=tr('Недостаточно места');return}
    const change=row=>{
      if(row&&targets.has(row.audio))music.chooseCover(row,choice)
    }
    for(const row of lastResult.tracks)change(row)
    for(const row of all){
      change(row)
      if(row.stableCopy)change(row.stableCopy)
      if(row.recordings||row.versions)for(const copy of music.copies(row))change(copy)
    }
    lineup.forEachTrack(change)
    change(track)
    if(current&&targets.has(current.audio)){
      change(current)
      refreshArtwork()
      theater.track(current)
      publish()
    }
    for(const row of rows.children){
      const i=Number(row.dataset.index)
      if(targets.has(visible[i]?.audio)){
        change(visible[i])
        row.replaceWith(drawRow(visible[i],i))
      }
    }
    queuePanel.draw()
    box.close()
  }
  function draw(){
    grid.replaceChildren()
    prev.hidden=next.hidden=images.length<=count
    prev.disabled=!page
    next.disabled=(page+1)*count>=images.length
    hint.textContent=images.length<2?tr('Других обложек в библиотеке нет.'):
      images.length>count?(page+1)+' / '+Math.ceil(images.length/count):''
    for(const [i,item] of images.slice(page*count,page*count+count).entries()){
      const b=tag('button'),img=tag('img')
      img.alt=''
      const text=[item.mapper,item.source].filter(Boolean).join(' · ')
      b.title=text+' · '+(page*count+i+1)
      b.setAttribute('aria-pressed',String(item.url===track.cover))
      b.disabled=true
      img.onload=()=>{b.disabled=false}
      img.onerror=()=>{b.title=tr('Обложка недоступна');b.lastChild.textContent=b.title}
      b.onclick=()=>apply(item)
      b.append(img,tag('span',text))
      grid.append(b)
      rowCover(img,item.url)
    }
  }
  $('coverSong').textContent=[music.artist(track),music.title(track)].filter(Boolean).join(' — ')
  prev.onclick=()=>{page--;draw()}
  next.onclick=()=>{page++;draw()}
  reset.disabled=!track.coverOwner
  reset.onclick=()=>apply(null)
  box.onbeforetoggle=event=>{
    if(event.newState!=='closed')return
    grid.replaceChildren()
    prev.onclick=next.onclick=reset.onclick=box.onbeforetoggle=null
  }
  draw()
  box.showModal()
}
