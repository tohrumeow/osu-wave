// Shared by the demo and update history. The screenshot links also work without JS.
const box = document.querySelector('#lightbox')
for (const trigger of document.querySelectorAll('.screen, .release-image')) {
  trigger.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || !box.showModal) return
    const shot = trigger.querySelector('img:not([hidden])')
    if (!shot) return
    event.preventDefault()
    const full = shot.cloneNode(true)
    full.loading = 'eager'
    box.querySelector('div').replaceChildren(full)
    box.showModal()
  })
}
box.onclick = () => box.close()
const languages = document.querySelector('.lang')
document.addEventListener('click', event => {
  if (!languages.contains(event.target)) languages.open = false
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && languages.open) {
    languages.open = false
    languages.querySelector('summary').focus()
  }
})

// The user homepage lives in a separate repository on the same origin.
if (location.pathname === '/' || location.pathname === '/index.html') {
  fetch(new URL('latest.json', document.currentScript.src), {credentials:'omit'})
    .then(response => response.ok ? response.json() : null)
    .then(latest => {
      if (!latest || !latest.tag || !latest.title) return
      document.querySelectorAll('[data-version]').forEach(el => { el.textContent = latest.tag })
      document.querySelector('[data-latest]').textContent = latest.title
    })
    .catch(() => {}) // Keep the published snapshot when offline.
}

// The invite stays usable when Discord is slow or inaccessible.
;(() => {
  const link = document.querySelector('.mast .discord')
  if (!link) return
  const label = link.getAttribute('aria-label')
  const status = link.querySelector('small')
  const endpoint = 'https://discord.com/api/v10/invites/' + link.pathname.slice(1) + '?with_counts=true'
  let timer, pending = false, next = 0

  async function refresh() {
    clearTimeout(timer)
    if (document.hidden || pending) return
    if (Date.now() < next) {
      timer = setTimeout(refresh, next - Date.now())
      return
    }
    pending = true
    let delay = 60000
    try {
      const response = await fetch(endpoint, {credentials:'omit', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(6000)})
      if (!response.ok) {
        delay = Math.max(120000, (Number(response.headers.get('Retry-After')) || 0) * 1000)
        throw Error()
      }
      const {guild, approximate_presence_count:count} = await response.json()
      if (guild?.id !== '1585652389443141764' || !Number.isSafeInteger(count) || count < 0) throw Error()
      status.querySelector('b').textContent = String(count)
      status.hidden = false
      link.setAttribute('aria-label', label + ' · ' + status.textContent)
    } catch {
      status.hidden = true
      link.setAttribute('aria-label', label)
    } finally {
      pending = false
      next = Date.now() + delay
      if (!document.hidden) timer = setTimeout(refresh, delay)
    }
  }
  document.addEventListener('visibilitychange', refresh)
  refresh()
})()
