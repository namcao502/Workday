// Web Push (payload: { title, body, url, tag, actions? }) and an offline page for navigations; nothing else is cached.
const CACHE_NAME = 'workmate-offline-v2' // bump when a precached file changes
const PRECACHE = ['/offline.html', '/icons/icon-192.png']
// 5xx from the tunnel or a proxy when the local server is down.
const DOWN_STATUSES = new Set([502, 503, 504, 530])

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))),
      )
      .then(() => self.clients.claim()),
  )
})

function offlinePage() {
  return caches.match('/offline.html').then((cached) => cached || Response.error())
}

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') {
    return
  }
  event.respondWith(
    fetch(event.request).then(
      (response) => (DOWN_STATUSES.has(response.status) ? offlinePage() : response),
      () => offlinePage(),
    ),
  )
})

function readPayload(event) {
  try {
    return event.data ? event.data.json() : {}
  } catch {
    return { body: event.data ? event.data.text() : '' }
  }
}

self.addEventListener('push', (event) => {
  const payload = readPayload(event)
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Workmate', {
      body: payload.body || '',
      tag: payload.tag || undefined,
      icon: '/icons/icon-192.png',
      // Buttons (the agent's Approve / Skip, a permission's Allow / Deny); a browser without them shows the plain notification.
      actions: (payload.actions || []).map((item) => ({ action: item.action, title: item.title })),
      data: { url: payload.url || '/', actions: payload.actions || [] },
    }),
  )
})

// A button answers without opening the app; if the answer fails, the app opens so it can be given there.
function answer(item, url) {
  const body = item.body && {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(item.body),
  }
  return fetch(item.path, { method: 'POST', credentials: 'same-origin', ...body }).then(
    (response) => (response.ok ? undefined : openApp(url)),
    () => openApp(url),
  )
}

function openApp(url) {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const open = windows.find((client) => 'focus' in client)
    if (open === undefined) {
      return self.clients.openWindow(url)
    }
    return open.focus().then((focused) => ('navigate' in focused ? focused.navigate(url) : focused))
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  const url = data.url || '/'
  const pressed = event.action
    ? (data.actions || []).find((item) => item.action === event.action)
    : undefined
  if (pressed !== undefined) {
    event.waitUntil(answer(pressed, url))
    return
  }
  // A link to the app on another origin (npm start vs dev) opens there instead of in this origin's window.
  if (new URL(url, self.location.origin).origin !== self.location.origin) {
    event.waitUntil(self.clients.openWindow(url))
    return
  }
  event.waitUntil(openApp(url))
})
