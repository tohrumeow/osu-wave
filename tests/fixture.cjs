// Creates a tiny, synthetic lazer-style import. No osu! installation required.
const Realm=require('realm')
const {join}=require('node:path')
const fs=require('node:fs')
const root=fs.mkdtempSync(join(require('node:os').tmpdir(),'beatloop-lazer-'))
const hash='a'.repeat(64)
const mapHashA='1'.repeat(64),mapHashB='2'.repeat(64)
const schema=[
  {name:'File',properties:{Hash:'string'}},
  {name:'NamedFile',properties:{Filename:'string',File:'File'}},
  {name:'Metadata',properties:{Title:'string',Artist:'string',AudioFile:'string'}},
  {name:'Map',properties:{Metadata:'Metadata',Hash:'string?',MD5Hash:'string',OnlineMD5Hash:'string?',LastPlayed:'date?'}},
  {name:'Score',properties:{BeatmapHash:'string',Date:'date',DeletePending:'bool'}},
  {name:'BeatmapCollection',properties:{Name:'string',BeatmapMD5Hashes:'string[]'}},
  {name:'BeatmapSet',properties:{DateAdded:'date',Beatmaps:'Map[]',Files:'NamedFile[]'}}
]
const db=new Realm({path:join(root,'client.realm'),schema})
process.on('message',cmd=>{
  if(cmd==='offline'){
    const dir=join(root,'files','c','cc'),hash='c'.repeat(64)
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(join(dir,hash),'offline')
    db.write(()=>{
      const old=db.objects('BeatmapSet')
      db.delete(old[1])
      const beat=old[0].Beatmaps[0]
      beat.Metadata.Title='Edited'
      beat.MD5Hash='3'.repeat(32)
      db.create('BeatmapSet',{DateAdded:new Date(),
        Beatmaps:[{Metadata:{Title:'Offline',Artist:'Test',AudioFile:'song.mp3'},MD5Hash:'4'.repeat(32)}],
        Files:[{Filename:'song.mp3',File:{Hash:hash}}]})
    })
    process.send('changed')
  }
  if(cmd==='second'){
    const dir=join(root,'files','b','bb'),hash='b'.repeat(64)
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(join(dir,hash),'new')
    db.write(()=>db.create('BeatmapSet',{DateAdded:new Date(),
      Beatmaps:[{Metadata:{Title:'Another',Artist:'Test',AudioFile:'song.mp3'},MD5Hash:'2'.repeat(32)}],
      Files:[{Filename:'song.mp3',File:{Hash:hash}}]}))
    process.send('added')
  }
  if(cmd==='add'){
    const dir=join(root,'files','a','aa')
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(join(dir,hash),'')
    const metadata={Title:'Fixture',Artist:'Test',AudioFile:'audio.mp3'}
    db.write(()=>{
      db.create('BeatmapSet',{
        DateAdded:new Date(),
        Beatmaps:[{Metadata:metadata,Hash:mapHashA,MD5Hash:'1'.repeat(32)},
          {Metadata:metadata,Hash:mapHashB,MD5Hash:'a'.repeat(32),OnlineMD5Hash:'b'.repeat(32)}],
        Files:[{Filename:'audio.mp3',File:{Hash:hash}}]
      })
      db.create('BeatmapCollection',{Name:'+HD',BeatmapMD5Hashes:['A'.repeat(32)]})
      db.create('BeatmapCollection',{Name:'+NM',BeatmapMD5Hashes:['1'.repeat(32),'b'.repeat(32),'c'.repeat(32)]})
    })
    process.send('added')
  }else if(cmd==='score'){
    db.write(()=>{
      db.create('Score',{BeatmapHash:mapHashA.toUpperCase(),Date:new Date(1700000000000),DeletePending:false})
      db.create('Score',{BeatmapHash:mapHashB,Date:new Date(1710000000000),DeletePending:false})
      db.create('Score',{BeatmapHash:mapHashB,Date:new Date(1720000000000),DeletePending:true})
      const set=db.objects('BeatmapSet')[0]
      if(set?.Beatmaps[0])set.Beatmaps[0].LastPlayed=new Date(1715000000000)
    })
    process.send('scored')
  }
})
process.on('disconnect',()=>{
  db.close()
  fs.rmSync(root,{recursive:true,force:true})
  process.exit()
})
process.send(root)
