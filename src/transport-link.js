// The non-desktop web player and standalone UI tests have no parent transport.
const transport=window.parent===window||location.protocol!=='file:'?null:window.parent.waveTransport
if(transport){
  const bridge=transport.connect(window)
  const request=bridge.connect
  // The IPC response belongs to the audio window. Give the UI a local
  // typed-array view so Connect can validate it without copying audio.
  bridge.connect=(action,data)=>{
    const result=request(action,data)
    if(action!=='peerRead'&&action!=='phoneAudio')return result
    return result.then(bytes=>bytes instanceof parent.Uint8Array
      ?new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength):bytes)
  }
  window.player=bridge
}
const playbackSession=transport?parent.navigator.mediaSession:navigator.mediaSession
