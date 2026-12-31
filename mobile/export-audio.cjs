// Preview-only offline export. Use your own local library-v1.json.
const fs = require('node:fs')
const path = require('node:path')
const {fileURLToPath} = require('node:url')
const {spawnSync} = require('node:child_process')
const {crc32} = require('node:zlib')
const assert = require('node:assert/strict')
const {encode,track} = require('./export-library.cjs')
const MB = 1024*1024
const rates = [64,96,128]
const formats = 'mp3,ogg,wav,flac,aac,mov,mp4,m4a,3gp,3g2,mj2,aiff'

// Classic ZIP, stored entries only. Names are generated locally, never taken from metadata.
// Stored ZIP sizes are exact before reading audio. A connected client can
// accept the transfer before the desktop has copied any of those files.
function zipSize(entries){
  return entries.reduce((sum,[name,data])=>sum+76+2*name.length+data.length,22)
}
function writeZip(filename, entries, offsets = {}) {
  assert(entries.length<=4096)
  const headers = []
  let offset = 0
  const memory=Buffer.isBuffer(filename)
  const fd = memory?null:fs.openSync(filename,'wx',0o600)
  function write(bytes,at){
    if(memory)bytes.copy(filename,at)
    else fs.writeFileSync(fd,bytes)
  }
  try {
    for (const [name,source] of entries) {
      assert(/^(?:[0-9]{6}\/)?[a-z0-9-]+\.[a-z0-9]+$/.test(name))
      const local = Buffer.alloc(30+name.length)
      local.writeUInt32LE(0x04034b50)
      local.writeUInt16LE(20,4)
      local.writeUInt16LE(33,12) // 1980-01-01
      // A lazy entry can read straight into its final place in the active part.
      const dest=memory?filename.subarray(offset+local.length,offset+local.length+source.length):null
      const data=Buffer.isBuffer(source)||source instanceof Uint8Array?source:source.read(dest)
      assert(data.length===source.length)
      local.writeUInt32LE(crc32(data),14)
      local.writeUInt32LE(data.length,18)
      local.writeUInt32LE(data.length,22)
      local.writeUInt16LE(name.length,26)
      local.write(name,30)
      const header = Buffer.alloc(46+name.length)
      header.writeUInt32LE(0x02014b50)
      header.writeUInt16LE(20,4)
      local.copy(header,6,4,30)
      header.writeUInt32LE(offset,42)
      header.write(name,46)
      headers.push(header)
      write(local,offset)
      if(name==='audio.m4a') offsets.audio=offset+local.length
      if(name==='cover.jpg') offsets.cover=offset+local.length
      if(data!==dest)write(data,offset+local.length)
      offset += local.length + data.length
    }
    const central = Buffer.concat(headers)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50)
    end.writeUInt16LE(entries.length,8)
    end.writeUInt16LE(entries.length,10)
    end.writeUInt32LE(central.length,12)
    end.writeUInt32LE(offset,16)
    write(central,offset)
    write(end,offset+central.length)
    if(memory)assert.equal(offset+central.length+22,filename.length)
    return offsets.audio
  } finally { if(fd!==null)fs.closeSync(fd) }
}

function local(url) {
  const u = new URL(url)
  assert(u.protocol==='file:' && !u.host, 'Only local files are supported')
  const file = fileURLToPath(u)
  assert(fs.statSync(file).isFile(), 'Not a regular file')
  return file
}
function ffmpeg(input,types,args,probe=false) {
  const result = spawnSync(process.env.WAVE_FFMPEG || 'ffmpeg',
    ['-hide_banner','-nostdin','-nostats','-loglevel',probe?'info':'error','-n',
     '-protocol_whitelist','file','-format_whitelist',types,'-i',input,...args],
    {encoding:'utf8',windowsHide:true,timeout:probe?15000:600000})
  if(result.error) throw result.error
  if(!probe && result.status!==0) throw Error('FFmpeg conversion failed')
  return result.stderr
}
function duration(file) {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(ffmpeg(file,formats,[],true))
  return m ? +m[1]*3600 + +m[2]*60 + +m[3] : null
}
function charts(row,cover,audio='audio.m4a',image='cover.jpg') {
  const meta = track(row)
  const unique = new Map()
  for(const diff of [row,...(row.charts || [])]){
    const set = diff.setId===undefined ? row.setId : diff.setId
    const ids = track({...meta,setId:set,mapId:diff.mapId})
    if(!ids || (!ids.mapId && diff!==row)) continue
    const key = (ids.setId||0)+'/'+(ids.mapId||0)
    unique.set(key,Buffer.from([
      'osu file format v14','[General]','AudioFilename: '+audio,'WaveCompact:1',
      Number.isInteger(diff.mode)&&diff.mode>=0&&diff.mode<4?'Mode:'+diff.mode:'','[Metadata]',
      'Title:'+meta.title,'Artist:'+meta.artist,'BeatmapSetID:'+(ids.setId||0),
      'BeatmapID:'+(ids.mapId||0),'[Events]',cover?'0,0,"'+image+'",0,0':'','[HitObjects]',''
    ].join('\r\n')))
  }
  return [...unique.values()].map((data,n)=>['map-'+n+'.osu',data])
}

function plan(index,backup,onlyFavorites=false) {
  const summary = encode(index,backup)
  const {favorites} = JSON.parse(summary.payload)
  const rows = new Map()
  for(const row of index.tracks.flat()) if(row?.audio && track(row)) rows.set(row.audio,row)
  if(onlyFavorites) {
    assert(backup,'--favorites requires a .wavebackup')
    const indexByKey = new Map()
    const put = (key,row) => {
      if(!indexByKey.has(key)) indexByKey.set(key,row)
      else if(indexByKey.get(key)!==row) indexByKey.set(key,null)
    }
    const name = t => (t.artist+'\n'+t.title).toLowerCase()
    for(const row of rows.values()){
      put(name(track(row)),row)
      for(const chart of [row,...(row.charts||[])]) {
        const set = chart.setId===undefined ? row.setId : chart.setId
        if(set>0) {
          put(String(set),row)
          if(chart.mapId>0) put(set+'/'+chart.mapId,row)
        }
      }
    }
    const selected = new Set()
    for(const song of favorites) {
      const key = song.setId ? String(song.setId)+(song.mapId?'/'+song.mapId:'') : name(song)
      const match = indexByKey.get(key)
      if(match) selected.add(match)
      else summary.unresolved++
    }
    for(const [key,row] of rows) if(!selected.has(row)) rows.delete(key)
  }
  return {summary,rows:[...rows.values()]}
}

// Each volume opens independently. Keep each recording and its charts together.
function volumes(out,payload,target=96*MB,onPart) {
  let pending = payload ? [['catalog.waveindex',Buffer.from(payload)]] : []
  let bytes = pending[0]?.[1].length || 0
  let part = 0, songs = 0
  function flush() {
    if (!songs) return
    part++
    if(onPart)onPart(pending,zipSize(pending))
    else{
      const base=path.join(out,'Phone-'+String(part).padStart(4,'0'))
      try {
        writeZip(base+'.part',pending)
        fs.renameSync(base+'.part',base+'.zip')
      } finally { fs.rmSync(base+'.part',{force:true}) }
    }
    pending=[]
    bytes=0
    songs=0
  }
  function add(id,entries) {
    const group=entries.map(([name,data])=>[String(id).padStart(6,'0')+'/'+name,data])
    const size=group.reduce((sum,[,data])=>sum+data.length,0)
    if (songs && (bytes+size>target || pending.length+group.length>4096 || songs>=64)) flush()
    assert(bytes+size<=192*MB && pending.length+group.length<=4096,'Recording exceeds bundle limit')
    pending.push(...group)
    bytes+=size
    songs++
  }
  return {add,finish(){flush();return part}}
}

function run(argv) {
  const flags=argv.filter(x=>x.startsWith('--'))
  const [source,out,rate,backupFile] = argv.filter(x=>!x.startsWith('--'))
  assert(source && out && rates.includes(+rate) && flags.every(x=>['--estimate','--favorites','--bundle'].includes(x)),
    'Usage: node mobile/export-audio.cjs library-v1.json new-folder 96 [input.wavebackup] [--favorites] [--estimate] [--bundle]')
  const read = f=>JSON.parse(fs.readFileSync(f,'utf8'))
  const {summary,rows} = plan(read(source),backupFile && read(backupFile),flags.includes('--favorites'))
  assert(rows.length,'No matching recordings')
  const jobs = []
  let seconds=0, unknown=0, skipped=0, covers=0
  for(const row of rows){
    try {
      const input = local(row.audio)
      const length = duration(input)
      if(!length) unknown++
      seconds += length||0
      if(row.cover) covers++
      jobs.push({input,row})
    } catch (e) {
      if(e.syscall?.startsWith('spawn')) throw e
      skipped++
    }
  }
  const estimate = kbps=>Math.ceil((seconds*kbps*125*1.04+Buffer.byteLength(summary.payload)+covers*128*1024+jobs.length*4096)/MB)
  console.log({recordings:jobs.length,skipped,unknownDuration:unknown,unresolved:summary.unresolved,
    estimatedMiB:Object.fromEntries(rates.map(k=>[k,estimate(k)]))})
  if(flags.includes('--estimate')) return
  assert(jobs.length,'No local recordings available')
  const space = fs.statfsSync(path.dirname(path.resolve(out)))
  assert(space.bavail*space.bsize > (estimate(+rate)+8)*MB,'Not enough space on output volume')
  fs.mkdirSync(out,{mode:0o700})
  const bundle=flags.includes('--bundle') ? volumes(out,summary.payload) : null
  if(!bundle) fs.writeFileSync(path.join(out,'Library.osuwave'),summary.payload,{flag:'wx',mode:0o600})
  const songs=[]
  let written=0, noCover=0
  for(const [i,{input,row}] of jobs.entries()){
    const base=path.join(out,String(i+1).padStart(6,'0'))
    const audio=base+'.m4a', art=base+'.jpg', partial=base+'.part'
    let prepared
    try {
      ffmpeg(input,formats,['-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-map_chapters','-1',
        '-c:a','aac','-b:a',rate+'k','-ac','2','-ar','44100','-movflags','+faststart',audio])
      const size=fs.statSync(audio).size
      assert(size>0 && size<=128*MB,'Audio exceeds mobile limit')
      let image
      if(row.cover) try {
        ffmpeg(local(row.cover),'jpeg_pipe,png_pipe,webp_pipe,mjpeg,image2',
          ['-frames:v','1','-map_metadata','-1','-vf','scale=640:640:force_original_aspect_ratio=decrease','-q:v','5',art])
        if(fs.statSync(art).size<=MB) image=fs.readFileSync(art)
      } catch (e) { if(e.code==='ENOSPC') throw e }
      if(row.cover && !image) noCover++
      const entries=charts(row,!!image)
      entries.push(['audio.m4a',fs.readFileSync(audio)])
      if(image) entries.push(['cover.jpg',image])
      prepared=entries
    } catch (e) {
      if(e.code==='ENOSPC' || e.code==='EACCES') throw e
      skipped++
      console.warn('Skipped recording '+(i+1)+': '+e.message)
    } finally {
      for(const file of [audio,art]) fs.rmSync(file,{force:true})
    }
    if(!prepared) continue
    if(bundle) bundle.add(i+1,prepared)
    else {
      try {
        const offset=writeZip(partial,prepared)
        fs.renameSync(partial,base+'.zip')
        const audioData=prepared.find(([name])=>name==='audio.m4a')[1]
        songs.push({...track(row),id:i+1,offset,length:audioData.length,bytes:fs.statSync(base+'.zip').size})
      } finally { fs.rmSync(partial,{force:true}) }
    }
    written++
    console.log((i+1)+'/'+jobs.length)
  }
  if(bundle) console.log({volumes:bundle.finish()})
  else if(written) fs.writeFileSync(path.join(out,'Connect.json'),JSON.stringify({rate:+rate,songs}),{flag:'wx',mode:0o600})
  console.log({written,skipped,noCover})
  if(!written) process.exitCode=1
}

if(require.main===module) run(process.argv.slice(2))
module.exports={plan,charts,writeZip,volumes,zipSize}
