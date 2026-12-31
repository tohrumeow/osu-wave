// All timings use milliseconds on the source audio clock, independent of speed.
const lyrics=(()=>{
  const ms=(m,s,f='')=>(Number(m)*60+Number(s))*1000+Number(f.padEnd(3,'0'))
  function enhanced(raw,start){
    const tags=Array.from(raw.matchAll(/<(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?>/g))
    if(!tags.length)return {text:raw}
    let at=start,offset=0
    const words=[]
    for(const tag of tags){
      const next=ms(tag[1],tag[2],tag[3])
      if(tag.index>offset)words.push({text:raw.slice(offset,tag.index),at,end:next})
      at=next
      offset=tag.index+tag[0].length
    }
    if(offset<raw.length)words.push({at,text:raw.slice(offset)})
    const text=words.map(w=>w.text).join('')
    if(!words.length||words.length>512||words.some(w=>w.at<start||w.end<w.at))return {text:text.trim()}
    return {text,words}
  }
  function parse(raw){
    const timed=[],plain=[]
    let adjustment=0,expanded=0
    const code=/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g
    for(const line of raw.replace(/^\uFEFF/,'').split(/\r\n?|\n/)){
      if(line.length>4096)throw Error('Line too long')
      const meta=line.trim().match(/^\[offset:\s*([+-]?\d+)\]$/i)
      if(meta){adjustment=Math.max(-120000,Math.min(120000,Number(meta[1])));continue}
      const stamps=Array.from(line.matchAll(code))
      if(!stamps.length){
        if(!/^\s*\[(ar|ti|al|by|length|re|ve|la|au):/i.test(line)&&line.trim())plain.push(line.trim())
      }else{
        const start=ms(...stamps[0].slice(1))
        const {text,words}=enhanced(line.replace(code,'').trim(),start)
        expanded+=stamps.length*(text.length+(words?.length||0)*16)
        if(expanded>512*1024)throw Error('Lyrics too large')
        for(const stamp of stamps)timed.push({at:ms(...stamp.slice(1)),text,words,start})
      }
      if(timed.length+plain.length>4000)throw Error('Too many lines')
    }
    if(!timed.length)return {synced:false,lines:plain.map(text=>({text}))}
    const lines=[]
    for(const {at,text,words,start} of timed.sort((a,b)=>a.at-b.at)){
      const time=at-adjustment,last=lines[lines.length-1]
      if(last?.at===time){
        if(text&&last.text!==text){
          last.text=[last.text,text].filter(Boolean).join('\n')
          delete last.words
        }
      }else{
        const row={at:time,text}
        if(words)row.words=words.map(w=>({text:w.text,at:w.at+time-start,end:w.end==null?undefined:w.end+time-start}))
        lines.push(row)
      }
    }
    return {synced:true,lines}
  }
  function position(lines,time){
    let lo=0,hi=lines.length
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(lines[mid].at<=time)lo=mid+1
      else hi=mid
    }
    return lo-1
  }
  // Keep the TV qualifier when matching releases, even when the map author
  // used different brackets, dashes, spacing or full-width characters.
  function tvBase(title){
    const text=String(title||'').normalize('NFKC').trim()
    const match=text.match(/^(.+?)[\s([【~\-–—]+(?:tv[\s.-]*(?:ver(?:sion)?|size|edit|cut|short)?|テレビサイズ)[\s.)\]】~\-–—]*$/i)
    return match?.[1].trim()
  }
  function pair(primary,secondary){
    if(!secondary)return primary
    if(!primary.synced||!secondary.synced){
      // A plain translation can follow the timed original when every line
      // has a partner. Do not shift later verses across an instrumental gap.
      const a=primary.lines.filter(l=>l.text),b=secondary.lines.filter(l=>l.text)
      if(a.length!==b.length)return primary
      let n=0
      if(!primary.synced&&secondary.synced)return {synced:true,lines:secondary.lines.map(l=>
        l.text?{at:l.at,text:a[n++].text,secondary:l.text}:{...l})}
      return {...primary,lines:primary.lines.map(l=>l.text?{...l,secondary:b[n++].text}:{...l})}
    }
    // Independent LRC files can round the same timestamp differently.
    // Pair only mutually nearest cues, declining ties and larger offsets.
    function nearest(lines,at){
      const i=position(lines,at)
      const before=at-lines[i]?.at,after=lines[i+1]?.at-at
      if(before===after)return -1
      if(before<=180&&!(after<before))return i
      return after<=180?i+1:-1
    }
    return {...primary,lines:primary.lines.map((l,i)=>{
      const other=secondary.lines[nearest(secondary.lines,l.at)]
      return other&&l.text&&other.text&&nearest(primary.lines,other.at)===i?{...l,secondary:other.text}:l
    })}
  }
  // A plain file has no evidence of when the vocalist starts or stops.
  // Interpolate by line length between explicit taps, keeping the raw file intact.
  function mark(points,index,time){
    const next=points.filter(([i])=>i!==index)
    if(time!==null)next.push([index,Math.round(time)])
    next.sort((a,b)=>a[0]-b[0])
    if(next.some(([i,at],n)=>!Number.isInteger(i)||i<0||i>=4000||!Number.isSafeInteger(at)||at<0||
      at>86400000||n&&(at<=next[n-1][1]||i===next[n-1][0])))return null
    return next
  }
  function estimate(parsed,duration,marks=[]){
    if(!parsed||!Number.isFinite(duration)||duration<=0||!parsed.lines.length)return parsed
    const rows=parsed.lines
    if(parsed.synced){
      // Calibrate the actual word clock between taps. Outside the marked
      // interval retain the original tempo and use the nearest correction.
      const anchors=marks.filter(([i,at])=>rows[i]&&at<duration).map(([i,at])=>({at:rows[i].at,target:at}))
      if(!anchors.length)return parsed
      function adjust(time){
        const i=position(anchors,time)
        const a=anchors[Math.max(0,i)],b=anchors[i+1]
        if(i<0||!b)return time+a.target-a.at
        return Math.round(a.target+(time-a.at)*(b.target-a.target)/(b.at-a.at))
      }
      const fix=item=>({...item,at:adjust(item.at),...(item.end==null?{}:{end:adjust(item.end)})})
      return {...parsed,lines:rows.map(l=>({...fix(l),...(l.words?{words:l.words.map(fix)}:{})}))}
    }
    const weights=[0]
    for(const row of rows){
      const section=/^\[[^\]]{1,64}\]$/.test(row.text)
      const size=Math.sqrt(4+row.text.replace(/\s+/g,'').length)
      weights.push(weights.at(-1)+(section?1.5:Math.min(10,size)))
    }
    const points=marks.filter(([i,at])=>i<rows.length&&at<duration)
    if(!points.length||points[0][0]!==0)points.unshift([0,0])
    points.push([rows.length,duration])
    let part=0
    const lines=rows.map((row,i)=>{
      while(points[part+1][0]<=i)part++
      const [from,a]=points[part],[to,b]=points[part+1]
      return {...row,at:Math.round(a+(b-a)*(weights[i]-weights[from])/(weights[to]-weights[from]))}
    })
    return {synced:true,approximate:true,lines}
  }
  // Only actual LRC or manual cue starts may advance karaoke, in any script.
  function strictTiming(parsed,duration,marks){
    if(parsed.synced)return {...estimate(parsed,duration,marks),strict:true}
    const cues=marks.filter(([i,at])=>parsed.lines[i]&&at<duration).map(([index,at])=>({index,at}))
    const lines=parsed.lines.slice()
    for(const {index,at} of cues)lines[index]={...lines[index],at}
    return {strict:true,synced:cues.length>0,lines,cues}
  }
  const rest=/^(?:[\s♪♫♬🎵🎶…·.~-]*|[\[(【]\s*(?:instrumental(?: break)?|music|interlude|intro|outro|solo|break|проигрыш|инструментал|вступление|пауза|музыка|間奏|前奏|後奏|演奏|间奏|纯音乐|간주|موسيقى|instrumental solo|solo instrumental)\s*[\])】])$/iu
  function timeline(parsed,duration,marks=[],mode,title){
    if(parsed?.unverified&&!marks.length&&mode!=='karaoke')return parsed
    if(!parsed||mode!=='karaoke')return estimate(parsed,duration,marks)
    const data=strictTiming(parsed,duration,marks)
    if(!data.synced)return data
    // Keep the scrolling position on the last cue while its highlight is off.
    // Never invent an earlier start for the next lyric. Infer a missing end
    // only for a conspicuously long interval between *real* timestamps.
    const lines=data.lines.slice(),sequence=data.cues||lines
    for(let i=0;i<sequence.length;i++){
      const index=data.cues?sequence[i].index:i
      const row=lines[index],last=row.words?.at(-1)
      const next=sequence[i+1]?.at??duration
      if(rest.test(row.text.trim())){
        lines[index]={...row,rest:true}
        continue
      }
      const end=last?.end??row.end
      if(end!=null){
        lines[index]={...row,end}
        continue
      }
      const start=last?.at??row.at
      // Bound the estimated end of a phrase before an instrumental gap.
      const letters=row.text.match(/[\p{L}\p{N}]/gu)?.length||1
      const dense=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(row.text)
      const cap=last?1500:Math.min(7600,Math.max(1700,800+letters*(dense?310:130)))
      if(next-start<cap+720&&next-start<6500)continue
      const nearby=[]
      for(let j=Math.max(0,i-5);j<=Math.min(i+5,sequence.length-2);j++){
        if(j===i||rest.test(lines[data.cues?sequence[j].index:j].text.trim()))continue
        const span=sequence[j+1].at-sequence[j].at
        if(span>=500&&span<=10000)nearby.push(span)
      }
      nearby.sort((a,b)=>a-b)
      const typical=nearby[Math.floor(nearby.length/2)]??3000
      const length=last?cap:Math.min(cap,Math.max(2000,typical,letters*(dense?230:95)))
      if(start+length+720<=next)lines[index]={...row,end:start+length,estimatedEnd:true}
    }
    return {...data,lines}
  }
  function vocalAt(row,time){
    if(!row||row.rest||time<row.at||(row.end!=null&&time>=row.end))return false
    if(!row.words?.length)return true
    const part=row.words[position(row.words,time)]
    return !!part&&(part.end==null||time<part.end)
  }
  function activeLine(data,time){
    if(!data.cues)return position(data.lines,time)
    return data.cues[position(data.cues,time)]?.index??-1
  }
  let segmenter
  // Line-synced lyrics lack word boundaries. Use a small, bounded window
  // of the existing waveform to weight estimated parts away from silence.
  // Never move the line start, override explicit words or decode audio here.
  function phraseClock(start,end,peaks,duration,delay){
    const span=end-start,linear=f=>start+span*f
    if(!peaks?.length||!(duration>0)||span<450||start+delay<0||end+delay>duration)return linear
    const scale=peaks.length/duration
    const count=Math.min(96,Math.floor(span*scale))
    if(count<4)return linear
    const weights=new Float32Array(count+1)
    let max=0
    for(let i=0;i<count;i++){
      const n=peaks[Math.floor((linear((i+.5)/count)+delay)*scale)]||0
      weights[i+1]=n
      max=Math.max(max,n)
    }
    if(!max)return linear
    for(let i=1;i<=count;i++)weights[i]=weights[i-1]+.08+Math.sqrt(weights[i]/max)
    return f=>{
      if(f<=0||f>=1)return linear(f)
      const target=f*weights[count]
      let i=1
      while(i<count&&weights[i]<target)i++
      const position=(i-1+(target-weights[i-1])/(weights[i]-weights[i-1]))/count
      const limit=Math.min(.18,420/span)
      return linear(Math.max(f-limit,Math.min(f+limit,position)))
    }
  }
  function words(row,end,peaks,duration,delay=0){
    if(row.words?.length)return row.words
    if(!row.text)return []
    segmenter??=new Intl.Segmenter(undefined,{granularity:'word'})
    const chunks=[]
    for(const part of segmenter.segment(row.text)){
      if(!part.isWordLike&&chunks.length)chunks[chunks.length-1]+=part.segment
      else chunks.push(part.segment)
    }
    // Huge lines can be prose. Avoid building thousands of inline elements.
    if(chunks.length>256)return [{text:row.text,at:row.at,end}]
    // Do not race to the end of long lines with few words.
    const clock=phraseClock(row.at,Math.max(row.at+1,end),peaks,duration,delay)
    const weight=s=>Math.sqrt(s.trim().length+1)
    const total=chunks.reduce((n,s)=>n+weight(s),0)
    let sum=0
    return chunks.map(text=>{
      const at=clock(sum/total)
      sum+=weight(text)
      return {text,at,end:clock(sum/total)}
    })
  }
  return {parse,position,pair,words,estimate,mark,tvBase,timeline,activeLine,vocalAt}
})()
if(typeof module!=='undefined')module.exports=lyrics
