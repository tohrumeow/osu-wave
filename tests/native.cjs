const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const native=require('../src/native.cjs')

test('native Rust addon loads and matches JS parity across parsers and audio analysis',async t=>{
  if(process.env.OSUWAVE_NO_NATIVE==='1')return t.skip('OSUWAVE_NO_NATIVE=1')
  assert.ok(native,'expected native/osu-wave-native.node to be built')

  // 1. Tempo parser
  const osu='osu file format v14\r\n[General]\r\nAudioFilename: song.mp3\r\nMode: 0\r\n[Metadata]\r\nTitle:Test\r\nArtist:Art\r\nCreator:Map\r\nVersion:Hard\r\nBeatmapID:123\r\nBeatmapSetID:456\r\n[Events]\r\n0,0,"bg.jpg",0,0\r\n[TimingPoints]\r\n0,500,4,2,1,80,1,0\r\n1000,-50,4,1,0,90,0,0\r\n2000,333.3333,4,1,0,100,1,0\r\n[HitObjects]\r\n0,0,250,1,10,0:3:0:0:\r\n'
  assert.deepEqual(native.parseTempo(osu),{bpm:120,low:120,high:180})
  const meta=native.parseOsuMetadata(Buffer.from(osu),true)
  assert.equal(meta.audioFilename,'song.mp3')
  assert.equal(meta.cover,'bg.jpg')
  assert.equal(meta.setId,456)
  assert.equal(meta.mapId,123)
  assert.match(meta.md5,/^[a-f0-9]{32}$/)

  // 2. Hitsounds parser
  const hits=native.parseHitsounds(osu)
  assert.equal(hits.events.length,1)
  assert.equal(hits.events[0].time,250)
  assert.equal(hits.events[0].volume,80)
  assert.deepEqual(hits.sounds.map(s=>s.bank+'-'+s.kind),['soft-normal','drum-whistle','drum-clap'])

  // 3. Native WAV decoding -> 1200-bar peaks + 8 kHz mono PCM
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wave-native-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const rate=16000,samples=rate*14
  const wav=Buffer.alloc(44+samples*2)
  wav.write('RIFF',0);wav.writeUInt32LE(36+samples*2,4);wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
  wav.write('data',36);wav.writeUInt32LE(samples*2,40)
  for(let i=0;i<samples;i++)wav.writeInt16LE(Math.round(12000*Math.sin(i*0.09)+5000*Math.sin(i*0.23)),44+i*2)
  const wavFile=path.join(dir,'tone.wav')
  fs.writeFileSync(wavFile,wav)
  const analysis=await native.decodeAudioFile(wavFile)
  assert.ok(analysis)
  assert.equal(analysis.sampleRate,16000)
  assert.equal(analysis.peaks.length,1200)
  assert.ok(Math.abs(analysis.mono8k.length-8000*14)<=2)
  assert.ok(Math.abs(analysis.duration-14)<0.01)

  // 4. Audio fingerprinting parity
  const wave=native.sampleWaveform(analysis.mono8k)
  assert.ok(wave&&wave.length>20000)
  assert.equal(native.sameRecording(wave,wave,false),true)
  const bands=native.extractBands(analysis.mono8k)
  assert.equal(bands.length,Math.floor(analysis.mono8k.length/160)*6)
})
