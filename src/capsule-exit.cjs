// Manual hide only. Losing the taskbar slot or quitting must remain immediate.
module.exports=function capsuleExit(){
  let pending,serial=0
  function clear(){
    if(!pending)return
    clearTimeout(pending.timer)
    pending=null
  }
  function finish(win,id){
    if(!pending||pending.win!==win||pending.id!==id)return
    clear()
    if(!win.isDestroyed())win.destroy()
  }
  function hide(win,animate){
    if(!animate){
      clear()
      win.destroy()
      return
    }
    if(pending)return
    const id=++serial
    // A throttled renderer may never dispatch transitionend.
    pending={win,id,timer:setTimeout(()=>finish(win,id),360)}
    win.webContents.send('pill-exit',id)
  }
  function cancel(win){
    if(!pending||pending.win!==win)return
    clear()
    win.webContents.send('pill-exit',0)
  }
  return {hide,cancel,finish,clear}
}
