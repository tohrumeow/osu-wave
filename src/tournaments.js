const tournaments=(()=>{
  let catalogue,fetching,year,offline=false,scroll=0
  const get=id=>document.getElementById(id)
  const rounds={'Grand Finals':'Гранд-финал','Finals':'Финал','Semifinals':'Полуфинал',
    'Quarterfinals':'Четвертьфинал','Round of 16':'1/8','Round of 32':'1/16',
    'Group stage':'Групповой этап','Qualifiers':'Квалификация','3rd Place Playoffs':'За 3-е место'}
  const round=s=>{const [key,n]=s.split(' week ');return tr(rounds[key]||key)+(n?' · '+n:'')}
  let mode='osu'
  const modes={osu:'osu!',mania4K:'mania 4K',mania7K:'mania 7K',catch:'catch',taiko:'taiko'}
  const cups={osu:'OWC',mania4K:'MWC 4K',mania7K:'MWC 7K',catch:'CWC',taiko:'TWC'}
  const edition=(y,m=mode)=>(cups[m]||'OWC')+' '+(y<4?'#':'')+y
  const matches=t=>(t.mode||'osu')===mode
  const labels={Rice:'RC',Hybrid:'HY',Extreme:'EX'}
  const modName=m=>m==='Q'?round('Qualifiers'):m
  const active=()=>filter==='owc'&&!!year
  const choices=(id,items,value)=>{
    const select=get(id)
    select.replaceChildren(...items.map(([id,text])=>new Option(text,id)))
    if(items.some(([id])=>String(id)===value))select.value=value
  }
  async function prepare(){
    if(!catalogue){
      fetching??=player.catalogue()
      catalogue=await fetching
    }
    return catalogue
  }
  function options(){
    if(!catalogue||!active())return
    const entries=catalogue.filter(t=>matches(t)&&t.year===year)
    const stages=[...new Set(entries.map(t=>t.stage))]
    const mods=[...new Set(entries.map(t=>t.mod))]
    choices('stage',[['',tr('Все этапы')],...stages.map(s=>[s,round(s)])],get('stage').value)
    choices('mod',[['',tr('Все моды')],...mods.map(m=>[m,modName(m)])],get('mod').value)
    get('onDisk').setAttribute('aria-pressed',String(offline))
  }
  function reset(){
    year=null
    offline=false
    get('stage').value=''
    get('mod').value=''
  }
  function gallery(root){
    get('libraryTitle').textContent=(mode==='osu'?'osu!':'osu!'+modes[mode])+' World Cup'
    get('libraryTitle').title=get('libraryTitle').textContent
    if(!catalogue)return
    const tabs=tag('div','','cupModes')
    for(const [key,name] of Object.entries(modes)){
      const tab=tag('button',name)
      tab.dataset.cup=key
      tab.setAttribute('aria-pressed',String(mode===key))
      tab.onclick=()=>{
        mode=key
        reset()
        scroll=0
        render()
        root.scrollTop=0
        root.querySelector('[data-cup="'+key+'"]').focus({preventScroll:true})
      }
      tabs.append(tab)
    }
    root.append(tabs)
    const pool=catalogue.filter(matches)
    for(const y of [...new Set(pool.map(t=>t.year))].sort((a,b)=>b-a)){
      const entries=pool.filter(t=>t.year===y)
      const b=tag('button','','edition'),art=tag('div','','banner'),img=new Image()
      img.loading='lazy'
      img.alt=''
      const src=mode==='osu'?y+([2017,2014,3,2,1].includes(y)?'.png':'.jpg'):entries[0].banner
      if(src){
        img.src='assets/owc/'+src
        if(mode==='osu'?y<2018:y<2020)art.classList.add('vintage')
        art.append(img)
      }else{
        art.classList.add('cupClassic')
        art.append(tag('strong','osu!catch'),tag('span','WORLD CUP  ·  '+y))
      }
      const line=tag('div','','editionTitle')
      line.append(tag('b',edition(y)),tag('small',entries.length))
      for(const m of new Set(entries.map(t=>t.mod))){
        const badge=tag('span',m)
        badge.dataset.mod=m
        line.append(badge)
      }
      b.append(art,line)
      b.dataset.year=y
      b.onclick=()=>{scroll=root.scrollTop;year=y;options();render()}
      root.append(b)
    }
  }
  function index(){
    const resolve=music.index(all)
    return row=>({...resolve(row),pool:row})
  }
  function tracks(){
    const stage=get('stage').value,mod=get('mod').value
    return (catalogue||[]).filter(t=>matches(t)&&t.year===year&&(!stage||stage===t.stage)&&
      (!mod||t.mod===mod)).map(index()).filter(t=>!offline||t.source!=='превью')
  }
  function button(shape,title,action){
    const b=tag('button')
    b.innerHTML=icon(shape)
    b.title=tr(title)
    b.setAttribute('aria-label',b.title)
    b.onclick=e=>{e.stopPropagation();action()}
    return b
  }
  function decorate(el,t,meta){
    const item=t.pool
    const slot=(labels[item.mod]||item.mod)+(item.mod==='TB'?'':item.slot)
    el.classList.add('poolRow')
    el.firstChild.textContent=slot
    el.firstChild.dataset.mod=item.mod
    const info=round(item.stage)
    meta.lastChild.textContent=music.artist(t)+' · '+info
    el.title+=' · '+[edition(item.year,item.mode||'osu'),round(item.stage),modName(item.mod),slot].join(' · ')
    el.append(meta,tag('small',tr(t.source),'origin'))
    const open=()=>player.map('site',item.mapId).catch(()=>toast(tr('Не удалось открыть страницу карты на osu!')))
    const site=button('site','Открыть на osu!',open)
    if(t.source==='превью'){
      site.title=tr('Открыть страницу карты для скачивания')
      site.setAttribute('aria-label',site.title)
    }
    el.append(site)
  }
  get('stage').onchange=get('mod').onchange=()=>render()
  get('onDisk').onclick=()=>{offline=!offline;options();render()}
  get('downloads').onclick=()=>player.map('folder')
  return {edition,prepare,gallery,reset,title:()=>edition(year),previous:()=>scroll,tracks,options,active,decorate,index,button}
})()
