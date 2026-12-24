// Read only en.md metadata from the pinned osu! wiki revision in README.
const fs=require('node:fs'),path=require('node:path')
const root=process.argv[2]||'dist/wiki221'
const art=fs.readdirSync('src/assets/owc')
const mods={nomod:'NM',hidden:'HD',hardrock:'HR',doubletime:'DT',freemod:'FM',mixedmod:'MM',tiebreaker:'TB',rice:'Rice',hybrid:'Hybrid',ln:'LN',longnote:'LN',sv:'SV',extreme:'Extreme'}
const rows=[]
for(const file of fs.readdirSync(root).sort()){
  const match=/^(CWC|TWC|MWC)-(\d+)(?:_(4K|7K))?\.md$/.exec(file)
  if(!match)continue
  const [,cup,id,keys]=match
  const year=Number(id==='3'?2013:id==='1'?2011:id)
  const banner=art.find(f=>f.startsWith(file.slice(0,-3)+'.'))
  const raw=fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r','')
  const body=raw.split(/^## Mappools?\s*$/mi)[1]?.split(/^## /m)[0]||''
  let stage,mod,slot,bracket=keys||'4K',count=0
  for(const line of body.split('\n')){
    if(/^### [47]K bracket/.test(line)){bracket=line.slice(4,6);continue}
    if(/^#{3,4} /.test(line)){stage=line.replace(/^#+ /,'').trim();mod=stage==='Qualifiers'?'Q':null;slot=0;continue}
    if(line.startsWith('- ')){
      mod=mods[line.slice(2).split(' (')[0].replace(/[ :]/g,'').toLowerCase()]
      slot=0
    }
    if(!line.includes('beatmapsets/'))continue
    const m=line.match(/\[(.+)\]\(https:\/\/osu\.ppy\.sh\/beatmapsets\/(\d+)#(osu|fruits|mania|taiko)\/?(\d+)/)
    if(!m||!stage||!mod)throw Error(file+' '+line)
    const [,label,set,ruleset,map]=m
    const song=label.replace(/\\([*[\]()_~<>#])/g,'$1')
    const clean=song.replace(/(\]) \([^)]+\)$/, '$1')
    const pieces=clean.match(/^(.+) \(([^()]*)\) \[.*\]$/)
    const text=pieces?.[1]||clean.replace(/ \[.*\]$/,'')
    const split=text.indexOf(' - ')
    const artist=split<0?'':text.slice(0,split),title=split<0?text:text.slice(split+3)
    const mode=cup==='MWC'?'mania'+bracket:cup==='CWC'?'catch':'taiko'
    rows.push({year,mode,ruleset,stage,mod,slot:++slot,setId:+set,mapId:+map,artist,title,mapper:pieces?.[2]||'',banner})
    count++
  }
  if(count!==(body.match(/beatmapsets\//g)||[]).length||(!count&&id!=='2027'))throw Error(file)
}
if(rows.length!==4845)throw Error('Incomplete catalogue '+rows.length)
fs.writeFileSync('src/cups.json','[\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n')
