// Keep notices in the desktop payload. No network or player runtime work.
const fs = require('node:fs')
const path = require('node:path')
const versions = {
  electron:'45.7.0', realm:'20.2.0', '@realm/fetch':'0.1.1',
  '@ffmpeg/core':'0.12.10', 'mpg123-decoder':'1.0.3',
  '@wasm-audio-decoders/ogg-vorbis':'0.1.20', '@wasm-audio-decoders/common':'9.0.7',
  'signalsmith-stretch':'1.3.2', 'qrcode-terminal':'0.12.0'
}
function stage(app, platform, lock = require('../package-lock.json')) {
  if (!['win32','linux'].includes(platform)) return
  for (const [name, version] of Object.entries(versions)) {
    if (lock.packages['node_modules/'+name]?.version !== version)
      throw Error('Review desktop notices for '+name+' before packaging')
  }
  const source = path.join(__dirname, '../licenses/desktop')
  const target = path.join(app, 'third-party')
  fs.mkdirSync(target, {recursive:true})
  const files = ['README.txt', 'shared.txt']
  if (platform === 'linux') files.push('linux.txt')
  for (const file of files) fs.copyFileSync(path.join(source,file), path.join(target,file))
}
module.exports = stage
