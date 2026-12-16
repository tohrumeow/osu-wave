const $=id=>document.getElementById(id)
const level=$('barLevel')
const cover=$('barCover')
const sound=$('barSound')
let art

function drawVolume(){
  level.style.setProperty('--progress',level.value+'%')
  sound.innerHTML=icon(+level.value?'volume':'silent')
  sound.title=tr('Громкость')+' '+level.value+'% · '+tr(level.hidden?'Показать ползунок':'Скрыть ползунок')
  sound.setAttribute('aria-label',sound.title)
}
sound.onclick=()=>{
  level.hidden=!level.hidden
  $('barMedia').hidden=!level.hidden
  sound.setAttribute('aria-expanded',String(!level.hidden))
  drawVolume()
}
level.oninput=()=>{
  drawVolume()
  capsule.action('volume',Number(level.value))
}
const pill=$('pill')
pill.onwheel=e=>{
  e.preventDefault()
  level.value=Number(level.value)-Math.sign(e.deltaY)*5
  level.oninput()
}
let drag=null,suppressClick=false
function finishDrag(){
  if(!drag)return
  const active=drag.active,id=drag.id
  drag=null
  if(active){
    suppressClick=true
    setTimeout(()=>{suppressClick=false},0)
    pill.classList.remove('dragging')
    try{if(pill.hasPointerCapture(id))pill.releasePointerCapture(id)}catch{}
    capsule.action('drag','end')
  }
}
pill.addEventListener('pointerdown',e=>{
  if(e.button!==0 || e.target===level)return
  drag={id:e.pointerId,x:e.screenX,active:false}
})
window.addEventListener('pointermove',e=>{
  if(!drag || e.pointerId!==drag.id)return
  if(!(e.buttons&1)){finishDrag();return}
  if(!drag.active){
    if(Math.abs(e.screenX-drag.x)<6)return
    drag.active=true
    pill.classList.add('dragging')
    try{pill.setPointerCapture(e.pointerId)}catch{}
    capsule.action('drag','start')
  }
  capsule.action('drag','move')
})
window.addEventListener('pointerup',e=>{if(drag && e.pointerId===drag.id)finishDrag()})
window.addEventListener('pointercancel',e=>{if(drag && e.pointerId===drag.id)finishDrag()})
window.addEventListener('blur',finishDrag)
pill.addEventListener('click',e=>{
  if(!suppressClick)return
  e.preventDefault()
  e.stopImmediatePropagation()
  suppressClick=false
},true)
document.oncontextmenu=e=>{e.preventDefault();capsule.action('menu')}
document.onauxclick=e=>{if(e.button===1)capsule.action('hide')}
for(const id of ['Prev','Play','Next'])$('bar'+id).onclick=()=>capsule.action(id.toLowerCase())
for(const button of document.querySelectorAll('[data-win]'))button.onclick=()=>capsule.action(button.dataset.win)
const glow=$('barGlow')
cover.onerror=()=>{
  cover.removeAttribute('src')
  glow.removeAttribute('src')
}
capsule.listen(state=>{
  if(state.language!==language())setLanguage(state.language)
  document.documentElement.classList.toggle('custom',state.customCursor)
  document.body.classList.toggle('playing',state.playing)
  $('barReturn').title=state.label+' · '+tr('Библиотека')
  $('barMini').title=state.label+' · '+tr('Мини-плеер')
  $('barPlay').innerHTML=icon(state.playing?'pause':'play')
  if(art!==state.cover){
    art=state.cover
    for(const image of [cover,glow]){
      if(art)image.src=art
      else image.removeAttribute('src')
    }
  }
  if(!level.matches(':active'))level.value=state.volume
  drawVolume()
})
