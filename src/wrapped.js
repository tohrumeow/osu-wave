// Local listening recap. A dated breakdown exists only for listens recorded since Preview 24.
const wrapped=(()=>{
  // Old installations kept daily totals before they recorded per-song months.
  function has2026(stats){
    for(const key in stats.periods)if(/^2026-(0[1-9]|1[012])$/.test(key))return true
    for(const key in stats.days)if(key.startsWith('2026-')&&stats.days[key]>0)return true
    return false
  }
  function periods(stats){
    const months=Object.keys(stats.periods||{}).filter(m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)).sort().reverse()
    return ['all',...Array.from(new Set(months.map(m=>m.slice(0,4)))).flatMap(y=>[y,...months.filter(m=>m.startsWith(y))])]
  }
  function summarize(stats,period,group=data=>Object.values(data.tracks)){
    const tracks={},modes={},days={}
    for(const [month,bucket] of Object.entries(stats.periods||{})){
      if(period!=='all'&&month!==period&&month.slice(0,4)!==period)continue
      for(const [d,sec] of Object.entries(bucket.days))days[month+'-'+d.padStart(2,'0')]=sec
      if(period==='all')continue
      for(const [id,[seconds,plays]] of Object.entries(bucket.tracks)){
        if(!stats.tracks[id])continue
        const row=tracks[id]??={...stats.tracks[id],time:0,plays:0}
        row.time+=seconds
        row.plays+=plays
      }
      for(const [key,val] of Object.entries(bucket.modes))modes[key]=(modes[key]||0)+val
    }
    const data=period==='all'?stats:{tracks,modes}
    const songs=group(data).slice().sort((a,b)=>b.plays-a.plays||b.time-a.time)
    const artists=new Map()
    let seconds=0,plays=0
    for(const song of songs){
      seconds+=song.time
      plays+=song.plays
      const key=song.artist?.trim().toLowerCase()
      if(!key)continue
      const artist=artists.get(key)||{song,time:0}
      artist.time+=song.time
      artists.set(key,artist)
    }
    const mode=Object.entries(data.modes).sort((a,b)=>b[1]-a[1])[0]?.[0]
    const ranked=[...artists.values()].sort((a,b)=>b.time-a.time).map(a=>a.song)
    let year
    if(period==='2026'){
      const months=Array(12).fill(0)
      let partial=false,streak=0,best=0,last
      for(const [key,seconds] of Object.entries(stats.days||{})){
        if(!/^2026-\d{1,2}-\d{1,2}$/.test(key)||!Number.isFinite(seconds)||seconds<=0)continue
        const [,m,d]=key.split('-').map(Number)
        const date=new Date(Date.UTC(2026,m-1,d))
        if(date.getUTCMonth()!==m-1||date.getUTCDate()!==d)continue
        const day=date.toISOString().slice(0,10)
        if(seconds>(days[day]||0)+.01)partial=true
        days[day]=Math.max(days[day]||0,seconds)
      }
      for(const key of Object.keys(days).sort()){
        if(!(days[key]>0))continue
        months[Number(key.slice(5,7))-1]+=days[key]
        const now=Date.parse(key)
        streak=now-last===86400000?streak+1:1
        last=now
        best=Math.max(best,streak)
      }
      seconds=months.reduce((sum,n)=>sum+n,0)||seconds
      year={months,partial,best,days}
    }
    const dates=period==='all'?stats.days:days
    const peak=Object.entries(dates).sort((a,b)=>b[1]-a[1])[0]?.[0]
    return {songs,artist:ranked[0],artists:ranked,seconds,plays,mode,peak,year,
      days:Object.keys(dates).length,first:Object.keys(days).sort()[0]}
  }
  // Angular, broken segments like a score display printed out of register.
  function displayType(c,word,x,y,scale,colour){
    const strokes=['M6 0H44L49 5L43 10H7L1 5Z','M50 7V43L45 48L40 42V13Z',
      'M50 53V91L40 85V56L45 50Z','M7 88H43L49 94L44 98H6L1 93Z',
      'M0 53L5 50L10 56V85L0 91Z','M0 7L10 13V42L5 48L0 43Z','M6 44H44L49 49L44 54H6L1 49Z']
    const font={'0':'012345','2':'01643','6':'056432'}
    const outline=new Path2D()
    let advance=0
    for(const ch of word){
      for(const i of font[ch]||'')outline.addPath(new Path2D(strokes[i]),new DOMMatrix().translate(advance,0))
      advance+=ch===' '?16:58
    }
    c.save()
    c.translate(x,y);c.scale(scale,scale);c.transform(1,0,-.116,1,7,0)
    for(const [dx,dy,ink] of [[-2,-1,'#ff1d52'],[3,3,'#5418b8'],[0,0,colour]]){
      c.save();c.translate(dx,dy);c.fillStyle=ink;c.fill(outline);c.restore()
    }
    c.lineWidth=.85;c.strokeStyle='#1b071c';c.stroke(outline)
    for(const [at,h,offset] of [[18,1,5],[41,3,-7],[69,2,4],[73,1,7]]){
      c.save();c.beginPath();c.rect(-18,at,advance+30,h);c.clip()
      c.translate(offset,0);c.fillStyle='#ff12bd';c.fill(outline);c.restore()
    }
    c.restore()
  }
  // Print the wordmark as seven cut paths.
  function wrappedLetters(){
    const P='M0 0H84L100 14V47L80 65H36L28 100H0ZM36 20V46H61L67 41V20Z'
    const letters=[
      'M-19 -9L32 0V58L48 7H65L70 60L82 0H108L85 87L53 100L48 62L34 97L4 105Z',
      P+'M41 59H77L105 109L63 97Z',
      'M-5 100L25 14L82 -6L106 100H69L66 82H33L27 100ZM39 63H63L54 21Z',
      P,P,'M0 0H104L90 22H34V39H95L77 59H34V78H99L89 100H0Z',
      'M0 0H73L102 16V77L80 100H0ZM36 20V78H56L66 68V26L59 20Z']
    const word=new Path2D()
    letters.forEach((path,i)=>word.addPath(new Path2D(path),new DOMMatrix().translate(i*105,0)))
    return word
  }
  function masthead(c,ink,pink){
    const word=wrappedLetters()
    c.save()
    c.transform(1.33,-.105,-.54,1.58,91,157)
    for(const [dx,dy,color] of [[-5,-1,'#ff1541'],[4,3,'#9b00cb'],[0,0,ink]]){
      c.save();c.translate(dx,dy);c.fillStyle=color;c.fill(word,'evenodd');c.restore()
    }
    for(const [y,h,dx] of [[17,1.6,10],[45,3.8,-14],[50,1,7],[78,1.8,-5]]){
      c.save()
      c.beginPath();c.rect(-30,y,800,h);c.clip()
      c.translate(dx,0);c.fillStyle=y===45?pink:ink;c.fill(word,'evenodd')
      c.restore()
    }
    c.fillStyle='#0c060f'
    c.fill(new Path2D('M-25 91L282 58L66 88ZM464 50L793 9L734 25Z'))
    c.restore()
  }
  // Use the player's localised duration, but give numbers and their units distinct weights.
  function listeningTime(c,duration,text){
    const tokens=duration.match(/[\p{N}.,]+|[^\p{N}.,\s]+/gu)||[]
    const runs=tokens.map(part=>{
      const number=/\p{N}/u.test(part)
      const size=number?112:30
      c.font='800 '+size+'px Manrope, sans-serif'
      c.letterSpacing=number?'-5px':'.4px'
      const value=number?part:part.toLocaleUpperCase()
      return {value,size,number,width:c.measureText(value).width}
    })
    const width=runs.reduce((w,s)=>w+s.width+(s.number?9:24),0)-24
    c.save()
    c.translate(-6,101)
    const scale=Math.min(1,480/Math.max(1,width))
    // Keep the baseline and cap height even with longer localised units.
    c.transform(scale,0,-.16,1,0,0)
    let x=0
    for(const run of runs){
      c.letterSpacing=run.number?'-5px':'.4px'
      text(run.value,x,0,run.size,800,run.number?'#fff5ed':'#ff68b2',run.width+5,true)
      x+=run.width+(run.number?9:24)
    }
    c.restore()
  }
  function cutRecap(c,info,fields,albums,text,cover,count,background){
    c.fillStyle='#100914';c.fillRect(0,0,1080,1350)
    if(background)c.drawImage(background,0,0,1080,1350)
    const shade=c.createLinearGradient(0,0,0,1350)
    for(const [at,color] of [[0,'#0c030a30'],[.56,'#0c030a0a'],[.73,'#0c030a60'],[.865,'#0c030a99'],[.91,'#0c030ae6'],[.977,'#0c030ae6'],[1,'#0c030a66']])
      shade.addColorStop(at,color)
    c.fillStyle=shade;c.fillRect(0,0,1080,1350)
    c.save()
    c.strokeStyle='#ff339ac9';c.lineWidth=1.6
    c.beginPath();c.ellipse(852,328,336,66,-.34,0,Math.PI*2);c.stroke()
    c.restore()
    const ink='#fff4f6',pink='#ff309c',dim='#d8c6d3'
    const songs=info.songs.slice(0,3)
    function plays(n){
      const locale=language()
      if(locale==='ru'){
        const form=new Intl.PluralRules('ru').select(n)
        return count(n)+' '+(form==='one'?'прослушивание':form==='few'?'прослушивания':'прослушиваний')
      }
      if(locale==='ja')return count(n)+' 回再生'
      return count(n)+' '+(locale==='en'&&n===1?'play':tr('Прослушивания'))
    }
    function tilt(x,y,angle,paint){
      c.save();c.translate(x,y);c.rotate(angle);paint();c.restore()
    }
    function label(value,x,y,width,color=pink,size=24){
      c.save()
      c.letterSpacing='1.3px'
      text(value.toLocaleUpperCase(),x,y,size,800,color,width,true)
      c.restore()
    }
    function title(value,x,y,size,width,color=ink){
      c.save()
      c.translate(x,y);c.transform(1,0,-.116,1,0,0)
      c.font='800 '+size+'px Manrope, sans-serif'
      c.letterSpacing=-size*.043+'px'
      const natural=c.measureText(value).width
      if(natural>width){
        const minimum=Math.min(size,Math.max(28,size*.56))
        size=Math.max(minimum,Math.floor(size*width/natural))
        c.letterSpacing=-size*.043+'px'
      }
      text(value,0,0,size,800,color,width)
      c.restore()
    }
    // A dark print edge keeps pale artwork legible. The offset pink edge
    // echoes the wordmark and sits outside the asynchronously painted cover.
    function jacket(song,x,y,side){
      const gap=side>200?6:4,edge=gap+3
      c.fillStyle=pink
      c.fillRect(x-2,y-2,side+edge+7,side+edge+7)
      c.fillStyle='#100914'
      c.fillRect(x-edge,y-edge,side+2*edge,side+2*edge)
      c.strokeStyle=ink;c.lineWidth=3
      c.strokeRect(x-gap,y-gap,side+2*gap,side+2*gap)
      cover(song,x,y,side)
    }
    function nextTrack(song,i){
      jacket(song,0,0,112)
      label('0'+(i+1)+'   /   '+plays(song.plays),140,20,320,'#ff77b6',22)
      const name=music.title(song)
      c.font='800 29px Manrope, sans-serif'
      let split=-1
      if(c.measureText(name).width>319){
        // Keep short mix credits together. Balance longer names across the two lines.
        split=name.indexOf(' (')
        if(split<1||c.measureText(name.slice(split+1)).width>319){
          const mid=Math.floor(name.length/2)
          const left=name.lastIndexOf(' ',mid),right=name.indexOf(' ',mid)
          split=right<0||left>0&&mid-left<=right-mid?left:right
        }
      }
      if(split>0){
        title(name.slice(0,split),138,54,32,319)
        title(name.slice(split+1),138,84,29,319)
      }else title(name,138,66,39,319)
      text(music.artist(song),140,112,25,650,dim,319)
    }
    function star(x,y,scale){
      c.save();c.translate(x,y);c.transform(scale,-.21*scale,-.25*scale,scale,0,0)
      c.fillStyle=pink
      c.fill(new Path2D('M0 -55L4 -7L23 -22L8 -4L62 0L7 4L23 22L4 7L0 55L-4 7L-23 22L-7 4L-62 0L-8 -4L-23 -22L-4 -7Z'))
      c.restore()
    }
    masthead(c,ink,pink)
    title('osu!wave',49,72,48,251)
    tilt(326,92,-.085,()=>{
      c.font='italic 700 36px "Segoe Script","Brush Script MT",cursive'
      for(const [offset,color] of [[-2,'#33fbeb'],[3,'#ff003e'],[0,ink]]){
        c.fillStyle=color;c.fillText('you are an angel',offset,0,365)
      }
    })
    star(973,39,.63)
    tilt(584,269,-.084,()=>displayType(c,'2026',0,0,1.91,pink))
    tilt(52,371,-.071,()=>{
      label(fields[0][0],0,0,475)
      listeningTime(c,fields[0][1],text)
    })
    if(songs.length){
      const first=songs[0]
      tilt(56,528,-.112,()=>jacket(first,0,0,302))
      tilt(416,526,-.061,()=>{
        title('01',0,53,60,96,pink)
        label(tr('Самый популярный трек'),99,48,486,ink,27)
        title(music.title(first),-6,158,99,584)
        text(music.artist(first),1,220,43,700,pink,574)
        label(plays(first.plays),1,276,458,dim,25)
      })
      star(949,751,1.08)
      if(songs[1])tilt(56,860,-.039,()=>nextTrack(songs[1],1))
      if(songs[2])tilt(559,837,.035,()=>nextTrack(songs[2],2))
      tilt(55,1025,-.038,()=>{
        label(tr('Топ исполнителей'),0,0,427)
        info.artists.slice(0,3).forEach((a,i)=>{
          const y=[77,126,166][i]
          text('0'+(i+1),0,y,22,800,pink)
          title(music.artist(a),53,y,[74,42,37][i],410)
        })
      })
      if(albums.length){
        tilt(565,1003,.023,()=>{
          label(tr(albums.length===1?'Главный альбом':'Топ альбомов'),0,0,465,ink)
          albums.forEach(({song,album},i)=>{
            const x=i*243
            jacket(song,x,20,98)
            text(album.album,x,158,27,800,ink,225)
            text(album.artist,x,187,23,650,dim,225)
          })
        })
      }else if(info.peak){
        tilt(564,1055,-.05,()=>{
          label(tr('Самый активный день'),0,0,430,ink)
          title(new Date(info.peak+'T12:00:00').toLocaleDateString(language(),{month:'long',day:'numeric'}),0,100,77,453,pink)
        })
      }
    }else{
      // Legacy profiles have daily listening totals but no per-song history.
      for(let i=1;i<4;i++)tilt(i%2?70:495,606+(i-1)*252,-.07,()=>{
        label(fields[i][0],0,0,523)
        title(String(fields[i][1]),0,151,165,512)
      })
      star(839,622,2.4);star(229,899,1.5)
    }
    if(songs.length){
      for(const [i,x] of [[1,52],[2,400],[3,748]]){
        const w=i===3?278:305
        c.fillStyle='#ffe2f05c';c.fillRect(x,1211,w,2)
        c.fillStyle=pink;c.fillRect(x,1210,43,4)
        label(fields[i][0],x,1245,w,ink,24)
        title(String(fields[i][1]),x-2,1309,68,w,'#ff86be')
      }
    }
  }
  async function loadTexture(signal){
    try{
      const response=await fetch('assets/wrapped-cut.jpg',{signal})
      if(!response.ok)return
      const blob=await response.blob()
      if(!signal.aborted)return await createImageBitmap(blob)
    }catch{/* Keep the dark base if the optional texture is unavailable. */}
  }
  function blossom(c,info,fields,albums,text,cover,count){
    const ink='#362136',berry='#871955',cream='#fff9ed',rose='#ff52ac'
    const songs=info.songs
    const paint=(path,fill,edge,width=1)=>{
      const p=new Path2D(path)
      if(fill){c.fillStyle=fill;c.fill(p)}
      if(edge){c.strokeStyle=edge;c.lineWidth=width;c.stroke(p)}
    }
    const center=(value,x,...rest)=>{
      c.save();c.textAlign='center';text(value,x,...rest);c.restore()
    }
    function spark(x,y,r,color=cream){
      c.save();c.translate(x,y);c.scale(r,r)
      paint('M0 -1Q.1 -.09 .82 0Q.09 .09 0 1Q-.1 .09 -.82 0Q-.09 -.09 0 -1',color)
      c.restore()
    }
    c.save()
    c.lineJoin='round';c.lineCap='round'
    const sky=c.createLinearGradient(0,0,290,1350)
    sky.addColorStop(0,'#ffb2ed');sky.addColorStop(.33,'#ff9bdf')
    sky.addColorStop(.61,'#ffc9df');sky.addColorStop(1,'#ff96cc')
    c.fillStyle=sky;c.fillRect(0,0,1080,1350)
    // Printed paper, a folded strip and a sprinkling of halftone squares.
    paint('M55 -20H217L493 605H331Z M263 -20H288L564 605H539Z M906 60L965 4 808 617 738 658Z','#ed469748')
    paint('M817 -10H1020V370L991 343 962 370 933 343 904 370 875 343 846 370 817 343Z','#ffb18a')
    paint('M871 -20L933 80 871 194 818 84Z M957 20L1019 130 957 237 899 126Z','#ffd16e')
    paint('M-42 502L0 467 30 500 60 467 90 500 120 467 150 500 180 467 210 500V724H-42Z','#ffcb79')
    paint('M-27 570L97 691 169 518 260 702H219L169 592 118 735H-18Z','#ff898a')
    paint('M1141 426L864 592 1156 713 M1101 539L953 624 1118 696',null,'#f975b0',47)
    c.save()
    c.beginPath();c.arc(-40,328,197,0,2*Math.PI);c.moveTo(1197,760);c.arc(1080,760,117,0,2*Math.PI);c.clip()
    c.fillStyle='#fffb'
    for(let i=0;i<1080;i+=36)c.fillRect(i,0,2,900)
    for(let i=0;i<900;i+=36)c.fillRect(0,i,1080,2)
    c.restore()
    for(let i=1;i<=88;i++){
      const x=(i*523)%1080,y=i*i*113%854
      if(y>565&&x>110&&x<970)continue
      c.fillStyle=[cream,'#fff6','#d64989','#ffdf61'][i%4]
      c.fillRect(x,y,4+i%6,4+i%6)
    }
    // Individual overlapping vanes taper towards the edge of the print.
    function wing(side){
      c.save();c.translate(540,436);c.scale(side,1)
      const line='#715661'
      paint('M88 25C216 -40 231 -165 346 -172Q449 -167 520 -210Q516 -162 456 -125Q457 -95 415 -65Q413 -23 380 -7Q337 104 111 108Z','#b598a3',line,6)
      const feather=(x,y,w,h,angle,shade)=>{
        c.save();c.translate(x,y);c.rotate(angle);c.scale(w/100,h/100)
        paint('M0 68C20 0 61 32 100 0Q94 29 78 46L86 41Q80 52 63 64Q41 87 0 86Z',shade,line,1.9)
        paint('M2 75Q27 59 64 42L54 54Q84 39 100 0Q84 53 53 68L58 61Q33 78 2 82Z','#9e82936b')
        paint('M11 59Q27 27 68 24L58 30Q44 32 11 59Z','#fffdf7')
        paint('M10 73Q55 56 88 23',null,'#b9999d',.94)
        c.restore()
      }
      for(let j=0;j<6;j++){
        const i=5-j
        feather(169-i*8,-203+i*27,358-i*28,132-i*10,i*.11-.05,i%2?'#f2dedc':'#fff4e8')
      }
      for(let i=4;i>=0;i--)feather(139-i*9,-156+i*33,247-i*27,116-i*8,.09*i-.09,i%2?'#f3dfe1':cream)
      for(let i=3;i>=0;i--)feather(121,-93+i*34,150-i*17,85-i*6,.12*i-.18,i%2?'#ead6dc':'#fff3ee')
      c.restore()
    }
    wing(-1);wing(1)
    c.save();c.translate(540,407);c.rotate(-.07)
    c.fillStyle='#a426694a';c.fillRect(-142,-137,303,303)
    c.fillStyle=ink;c.fillRect(-151,-151,302,302)
    c.fillStyle=cream;c.fillRect(-146,-146,292,292)
    cover(songs[0],-137,-137,274)
    c.restore()
    c.save();c.translate(686,280);c.rotate(.49)
    c.beginPath();c.ellipse(0,0,77,20,0,.4,6.12)
    c.strokeStyle=ink;c.lineWidth=11;c.stroke()
    spark(74,5,20,ink);c.restore()
    spark(310,516,37);spark(778,476,21);spark(341,472,15);spark(66,583,28);spark(1014,550,37)
    text('osu!wave',55,65,41,800,ink,355)
    c.save();c.transform(1.03,-.056,-.28,1.28,99,110)
    const word=wrappedLetters()
    for(const [dy,width,color] of [[10,14,ink],[6,12,rose],[0,11,ink],[0,5,cream]]){
      c.save();c.translate(0,dy);c.strokeStyle=color;c.lineWidth=width
      c.stroke(word);c.fillStyle=color;c.fill(word,'evenodd');c.restore()
    }
    c.restore()
    c.save();c.translate(938,165);c.rotate(.17)
    paint('M-96 -43L114 -43 98 42 -113 42Z','#ffdc6a',ink,6)
    center('2026',0,24,66,800,ink,169,true)
    c.restore()
    spark(990,55,34);spark(300,54,24,'#feec77')
    const date=info.peak&&new Date(info.peak+'T12:00:00').toLocaleDateString(language(),{month:'long',day:'numeric'})
    // Tighten type before truncating a long title. Keep all names in the
    // accessible description, even if they don't fit the printed sleeve.
    function fitted(label,max,min,width){
      c.font='800 '+max+'px Manrope, sans-serif'
      return Math.max(min,Math.min(max,Math.floor(max*width/c.measureText(label).width)))
    }
    function mini(song,x,y,n,title,artist){
      const size=94
      c.fillStyle=ink;c.fillRect(x-8,y-8,size+16,size+16)
      c.fillStyle=cream;c.fillRect(x-4,y-4,size+8,size+8)
      cover(song,x,y,size)
      if(n)text('0'+n+'   /   '+count(song.plays)+'×',x+121,y+13,23,800,berry,308)
      text(title,x+120,y+(n?55:36),fitted(title,34,28,328),800,ink,328)
      text(artist,x+120,y+(n?92:77),27,700,berry,328)
    }
    if(songs.length){
      paint('M286 562H813L788 617H262Z',ink)
      center('01   /   '+tr('Чаще всего слушаю').toUpperCase()+'   /   '+count(songs[0].plays)+'×',538,599,28,800,cream,480,true)
      center(music.title(songs[0]),540,687,fitted(music.title(songs[0]),64,43,949),800,ink,949)
      center(music.artist(songs[0]),540,737,39,740,berry,925)
      songs.slice(1,3).forEach((song,i)=>mini(song,68+498*i,786,i+2,music.title(song),music.artist(song)))
    }else{
      center(fields[0][0],540,654,38,800,berry,910,true)
      center(fields[0][1],540,797,137,800,ink,904,true)
    }
    if(songs.length===1){
      paint('M55 831H475M605 831H1025',null,'#b72e6a',3)
      spark(540,831,39,berry)
    }
    // A continuous strip of ticket paper holds the smaller type.
    let edge='M-10 943'
    for(let i=0;i<35;i++)edge+='l16 -15 16 15'
    paint(edge+'V1230H-10Z',cream)
    paint('M20 1200H1060',null,berry,2)
    if(songs.length){
      text(fields[0][0].toUpperCase(),64,993,27,800,berry,450,true)
      c.save();c.transform(1,0,-.12,1,63,1090)
      text(fields[0][1],0,0,94,800,ink,450,true)
      c.restore()
      if(date&&!albums.length){
        text(tr('Самый активный день'),64,1140,27,750,berry,450,true)
        text(date,62,1187,43,800,ink,448,true)
      }
    }else{
      text(fields[3][0],63,1010,31,720,berry,448,true)
      text(fields[3][1],61,1103,65,800,ink,445,true)
      if(date){
        text(tr('Самый активный день'),562,1010,31,720,berry,450,true)
        text(date,562,1103,65,800,ink,450,true)
      }
    }
    if(info.artists.length){
      text(tr('Топ исполнителей').toUpperCase(),563,993,27,800,berry,451,true)
      info.artists.slice(0,3).forEach((a,i)=>{
        const y=1051+i*61
        text('0'+(i+1),563,y,25,800,berry)
        text(music.artist(a),615,y,fitted(music.artist(a),41,30,410),800,ink,410)
      })
    }
    if(albums.length){
      // Drop the busiest-day line only when we have a real album to show.

      c.save();c.translate(65,1114);c.scale(.82,.82)
      mini(albums[0].song,0,0,0,albums[0].album.album,albums[0].album.artist)
      c.restore()
      text(tr('Главный альбом'),163,1117,21,740,berry,335,true)
    }
    c.fillStyle='#ffcb86';c.fillRect(0,1203,1080,147)
    fields.slice(1,songs.length?4:3).forEach(([label,value],i)=>{
      const x=(i+.5)*(songs.length?360:540)
      if(i)spark(x-(songs.length?180:270),1261,23,berry)
      center(label,x,1248,27,750,berry,302,true)
      center(String(value),x,1310,58,800,ink,306,true)
    })
    if(info.year.partial)center(tr('Неполная история треков'),540,1340,22,710,berry,932,true)
    c.restore()
  }
  async function annual(c,info,duration,text,journal,signal,skin){
    const soft=skin==='blossom',cut=!soft
    // Let the browser read the texture while we resolve albums and localise the totals.
    const texture=cut&&loadTexture(signal)
    const pink='#ff8ab2',white='#fff7f4'
    const {months,best,partial}=info.year
    const covers=new Map()
    function cover(song,x,y,size){
      c.fillStyle='#2d2930'
      c.beginPath();c.roundRect(x,y,size,size,cut?0:8);c.fill()
      c.beginPath();c.arc(x+size/2,y+size/2,size*.42,0,Math.PI*2);c.fillStyle='#111115';c.fill()
      c.beginPath();c.arc(x+size/2,y+size/2,size*.15,0,Math.PI*2);c.fillStyle=pink;c.fill()
      const url=song&&journal.resolve(song)?.cover
      if(!url?.startsWith('file:'))return
      if(!covers.has(url))covers.set(url,[])
      covers.get(url).push({x,y,size,transform:c.getTransform()})
    }
    const count=value=>value.toLocaleString(language())
    const detailed=info.songs.length>0
    const busy=detailed?'':new Date(2026,months.indexOf(Math.max(...months)),1).toLocaleDateString(language(),{month:'long'})
    let time=duration(info.seconds)
    if(cut&&info.seconds>=60&&info.seconds<3600)time+=' '+duration(info.seconds%60)
    const fields=[[tr('Время прослушивания'),time,48,325],
      [tr('Дней с музыкой'),info.days,393,191],[tr('Дней подряд'),best,605,222],
      detailed?[tr('Прослушивания'),count(info.plays),854,185]:[tr('Самый активный месяц'),busy,854,185]]
    let top=[]
    if(detailed){
      const albums=new Map(),index=artists.albumIndex()
      for(const song of info.songs){
        const album=index.get(song.setId)
        if(!album||artists.norm(artists.canonical(song.artist))!==artists.norm(album.artist))continue
        const row=albums.get(album)||{song,album,time:0}
        row.time+=song.time
        albums.set(album,row)
      }
      top=[...albums.values()].sort((a,b)=>b.time-a.time).slice(0,2)
    }
    if(soft){
      blossom(c,info,fields,top,text,cover,count)
    }else{
      const background=await texture
      try{
        if(signal.aborted)return
        cutRecap(c,info,fields,top,text,cover,count,background)
      }finally{background?.close()}
    }
    if(partial&&cut)text(tr('Неполная история треков'),330,1338,22,650,white,497,true)
    // Decode each local cover once even when the top song also illustrates its album.
    const remaining=covers.entries()
    async function paintCovers(){
      for(const [url,slots] of remaining){
        if(signal.aborted)return
        let image
        try{
          const response=await fetch(url,{signal})
          if(!response.ok||Number(response.headers.get('content-length'))>16*1024*1024){
            await response.body?.cancel()
            continue
          }
          const blob=await response.blob()
          if(signal.aborted)return
          if(blob.size>16*1024*1024)continue
          const width=Math.max(...slots.map(s=>s.size))*2
          image=await createImageBitmap(blob,{resizeWidth:width,resizeQuality:'medium'})
          if(signal.aborted)return
          const side=Math.min(image.width,image.height)
          for(const {x,y,size,transform} of slots){
            c.save()
            c.setTransform(transform)
            c.beginPath();c.roundRect(x,y,size,size,cut?0:8);c.clip()
            c.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,x,y,size,size)
            c.restore()
          }
        }catch{/* Keep the record placeholder for unavailable covers. */}
        finally{image?.close()}
      }
    }
    // Two small thumbnails at most. Keep heavy modes on one decoder.
    if(covers.size>1&&surface.mode()==='standard'&&!surface.saving())return Promise.all([paintCovers(),paintCovers()])
    return paintCovers()
  }
  async function draw(canvas,period,info,duration,journal,signal,skin){
    const c=canvas.getContext('2d',{alpha:false})
    const pink='#ff80a9',white='#fff9fd',dim='#c2b9c3',black='#17151b'
    const labels=[]
    function text(value,x,y,size,weight,color=white,width=956,fit=false){
      value=String(value||'—').replace(/\s+/g,' ')
      labels.push(value)
      c.font=weight+' '+size+'px Manrope, sans-serif'
      if(!fit&&c.measureText(value).width>width){
        const chars=Array.from(value)
        let low=0,high=chars.length
        while(high-low>1){
          const middle=(low+high)>>1
          if(c.measureText(chars.slice(0,middle).join('')+'…').width>width)high=middle
          else low=middle
        }
        value=chars.slice(0,low).join('')+'…'
      }
      c.fillStyle=color
      c.fillText(value,x,y,width)
    }
    if(info.year){
      if(skin==='angel')labels.push('you are an angel')
      if(skin==='blossom')labels.push('osu!wave Wrapped 2026')
      await annual(c,info,duration,text,journal,signal,skin)
      if(!signal.aborted)canvas.setAttribute('aria-label',labels.join(' · '))
      return
    }
    function circle(x,y,r,color,fill=false,line=1){
      c.beginPath()
      c.arc(x,y,r,0,Math.PI*2)
      if(fill){c.fillStyle=color;c.fill()}
      else{c.strokeStyle=color;c.lineWidth=line;c.stroke()}
    }
    const bg=c.createLinearGradient(0,0,610,1080)
    bg.addColorStop(0,'#37212f')
    bg.addColorStop(.58,black)
    bg.addColorStop(1,'#111015')
    c.fillStyle=bg;c.fillRect(0,0,1080,1350)
    for(let x=0;x<1080;x+=16)for(let y=0;y<385;y+=16)circle(x,y,(1-y/390)*3,'#ffb1d13a',true)
    // Draw the record from primitives so PNG export stays sharp, even offline.
    const cx=971,cy=114
    circle(cx,cy,352,'#0e0d11',true)
    circle(cx,cy,352,'#ffffff3d',false,2)
    for(let r=125;r<=346;r+=5)circle(cx,cy,r,r%25?'#28232c':'#403441',false,2)
    circle(cx,cy,117,pink,true)
    circle(cx,cy,88,'#df547f',false,3)
    circle(cx,cy,66,'#ff98ba',true)
    c.fillStyle=white;c.beginPath();c.moveTo(cx-23,cy-36);c.lineTo(cx+38,cy);c.lineTo(cx-23,cy+36);c.fill()
    text('osu!wave',62,93,58,800,pink)
    text('Wrapped',56,231,124,800)
    text(period,66,305,44,650,white,560)
    text(tr(info.artists.length>1?'Топ исполнителей':'Исполнитель'),64,413,33,600,dim,532)
    text(music.artist(info.artist),59,510,82,800,pink)
    if(info.artists.length>1)text(info.artists.slice(1,3).map((a,i)=>'0'+(i+2)+'   '+music.artist(a)).join('    /    '),64,566,33,650)
    text(tr('Чаще всего слушаю'),64,641,34,700,dim)
    info.songs.slice(0,3).forEach((song,i)=>{
      const y=722+i*135
      c.fillStyle='#ffffff22';c.fillRect(64,y-60,952,2)
      text('0'+(i+1),64,y,38,800,pink)
      text(music.title(song),159,y,45,800,white,852)
      text(music.artist(song),160,y+47,32,550,dim,852)
    })
    c.fillStyle=pink;c.fillRect(0,1090,1080,260)
    const speed=info.mode==='nm'?'1×':info.mode?.toUpperCase()
    const value=n=>n.toLocaleString(language())
    const [y,m,d]=info.peak?.split('-')||[]
    const peak=y?new Date(+y,m-1,+d).toLocaleDateString(language(),{month:'short',day:'numeric'}):'—'
    for(const [x,y,label,v] of [[56,1140,'Время прослушивания',duration(info.seconds)],[452,1140,'Прослушивания',value(info.plays)],
      [762,1140,'Треки',value(info.songs.length)],[56,1258,'Самый активный день',peak],[452,1258,'Дней с музыкой',value(info.days)],[762,1258,'Любимый режим',speed]]){
      text(tr(label),x,y,28,650,black,x===56?380:276)
      text(v,x,y+58,47,800,black,x===56?380:276)
    }
    canvas.setAttribute('aria-label',labels.join(' · '))
  }
  function open(stats,journal,duration){
    const select=$('wrappedPeriod'),art=$('wrappedArt'),button=$('wrappedExport'),status=$('wrappedInfo')
    const skin=$('wrappedSleeve'),copy=$('wrappedCopy')
    const busy=value=>{button.disabled=copy.disabled=value}
    skin.value=localStorage.wrappedSleeve==='blossom'?'blossom':'angel'
    const list=periods(stats)
    if(has2026(stats)&&!list.includes('2026'))list.splice(1,0,'2026')
    const date=key=>{const [y,m,d]=key.split('-');return new Date(+y,m-1,+d||1)}
    const label=key=>key==='all'?tr('За всё время'):key.length===4?key:
      date(key).toLocaleDateString(language(),{month:'long',year:'numeric'})
    select.replaceChildren(...list.map(key=>new Option(label(key),key)))
    if(list.includes('2026'))select.value='2026'
    let task
    skin.onchange=()=>{
      try{localStorage.wrappedSleeve=skin.value}catch{}
      return select.onchange()
    }
    select.onchange=async()=>{
      task?.abort()
      task=new AbortController()
      const {signal}=task
      busy(true)
      const info=summarize(stats,select.value,journal.totals)
      skin.hidden=!info.year
      status.textContent=info.year?tr(stats.includesPeers?'С учётом других устройств':'История на этом устройстве'):info.first?tr('Подробная статистика с')+' '+date(info.first).toLocaleDateString(language()):''
      try{await draw(art,label(select.value),info,duration,journal,signal,skin.value)}
      finally{if(!signal.aborted)busy(false)}
    }
    select.onchange()
    async function exportImage(toClipboard){
      const {signal}=task
      busy(true)
      const failed=toClipboard?'Не удалось скопировать изображение':'Не удалось сохранить PNG'
      try{
        const blob=await new Promise(resolve=>art.toBlob(resolve,'image/png'))
        const png=await blob.arrayBuffer()
        if(signal.aborted)return
        const result=await player.saveWrapped(png,toClipboard)
        if(!signal.aborted&&result)status.textContent=tr(result==='copied'?'Изображение скопировано':result==='saved'?'Сохранено':failed)
      }catch{if(!signal.aborted)status.textContent=tr(failed)}
      finally{if(!signal.aborted)busy(false)}
    }
    button.onclick=()=>exportImage(false)
    copy.onclick=()=>exportImage(true)
    $('wrappedView').showModal()
    $('wrappedView').onbeforetoggle=event=>{
      if(event.newState!=='closed')return
      task?.abort();select.onchange=null;skin.onchange=null;button.onclick=null;copy.onclick=null;$('wrappedView').onbeforetoggle=null
    }
  }
  return {periods,summarize,open,has2026}
})()
if(typeof module!=='undefined')module.exports=wrapped
