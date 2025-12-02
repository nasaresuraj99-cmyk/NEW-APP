// Service Worker for Immunization Tracker PWA
// Version: 4.5.0

const CACHE_NAME = 'immunization-tracker-v4.5.0';
const STATIC_CACHE = 'static-cache-v4.5.0';
const DYNAMIC_CACHE = 'dynamic-cache-v4.5.0';

// URLs to cache on install
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap',
  'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js',
  'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js'
];

// Install event - cache static assets
self.addEventListener('install', event => {
  console.log('[Service Worker] Installing...');
  
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => {
        console.log('[Service Worker] Caching static assets');
        return cache.addAll(STATIC_ASSETS);
      })
      .then(() => {
        console.log('[Service Worker] Installation complete');
        return self.skipWaiting();
      })
      .catch(error => {
        console.error('[Service Worker] Installation failed:', error);
      })
  );
});

// Activate event - clean up old caches
self.addEventListener('activate', event => {
  console.log('[Service Worker] Activating...');
  
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          // Delete old caches
          if (cacheName !== CACHE_NAME && 
              cacheName !== STATIC_CACHE && 
              cacheName !== DYNAMIC_CACHE) {
            console.log('[Service Worker] Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    })
    .then(() => {
      console.log('[Service Worker] Activation complete');
      return self.clients.claim();
    })
  );
});

// Fetch event - serve from cache, fallback to network
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  
  // Skip Firebase requests and external resources for dynamic caching
  if (url.origin !== self.location.origin && 
      !url.href.includes('fonts.googleapis.com') &&
      !url.href.includes('gstatic.com/firebasejs')) {
    return;
  }
  
  // Handle API requests (Firebase) with network-first strategy
  if (request.url.includes('firebase')) {
    event.respondWith(
      fetch(request)
        .then(response => {
          // Clone the response for caching
          const responseClone = response.clone();
          
          // Cache Firebase responses for offline use
          caches.open(DYNAMIC_CACHE)
            .then(cache => {
              cache.put(request, responseClone);
            });
          
          return response;
        })
        .catch(() => {
          // If network fails, try cache
          return caches.match(request);
        })
    );
    return;
  }
  
  // For all other requests, use cache-first strategy
  event.respondWith(
    caches.match(request)
      .then(cachedResponse => {
        if (cachedResponse) {
          // Update cache in background
          fetchAndCache(request);
          return cachedResponse;
        }
        
        // If not in cache, fetch from network
        return fetch(request)
          .then(response => {
            // Don't cache non-successful responses
            if (!response || response.status !== 200) {
              return response;
            }
            
            // Clone the response for caching
            const responseClone = response.clone();
            
            // Add to dynamic cache
            caches.open(DYNAMIC_CACHE)
              .then(cache => {
                cache.put(request, responseClone);
              });
            
            return response;
          })
          .catch(() => {
            // If offline and not in cache, return offline page
            if (request.mode === 'navigate') {
              return caches.match('./');
            }
            
            return new Response('Offline', {
              status: 503,
              statusText: 'Service Unavailable',
              headers: new Headers({
                'Content-Type': 'text/html'
              })
            });
          });
      })
  );
});

// Background sync for offline data
self.addEventListener('sync', event => {
  console.log('[Service Worker] Background sync:', event.tag);
  
  if (event.tag === 'sync-immunization-data') {
    event.waitUntil(syncOfflineData());
  }
});

// Push notification event
self.addEventListener('push', event => {
  console.log('[Service Worker] Push received:', event);
  
  const options = {
    body: event.data ? event.data.text() : 'New notification from Immunization Tracker',
    icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="%23006400"/><text x="50" y="65" font-size="60" text-anchor="middle" fill="white">💉</text></svg>',
    badge: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><rect width="72" height="72" rx="36" fill="%23CE1126"/><text x="36" y="45" font-size="40" text-anchor="middle" fill="white">💉</text></svg>',
    vibrate: [200, 100, 200],
    data: {
      dateOfArrival: Date.now(),
      primaryKey: '1'
    },
    actions: [
      {
        action: 'open',
        title: 'Open App'
      },
      {
        action: 'close',
        title: 'Close'
      }
    ]
  };
  
  event.waitUntil(
    self.registration.showNotification('Immunization Tracker', options)
  );
});

// Notification click event
self.addEventListener('notificationclick', event => {
  console.log('[Service Worker] Notification click:', event);
  
  event.notification.close();
  
  if (event.action === 'open') {
    event.waitUntil(
      clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      }).then(clientList => {
        // Check if app is already open
        for (const client of clientList) {
          if (client.url === './' && 'focus' in client) {
            return client.focus();
          }
        }
        // If not open, open new window
        if (clients.openWindow) {
          return clients.openWindow('./');
        }
      })
    );
  }
});

// Helper function to fetch and cache
function fetchAndCache(request) {
  return fetch(request)
    .then(response => {
      if (!response || response.status !== 200) {
        return;
      }
      
      const responseClone = response.clone();
      caches.open(DYNAMIC_CACHE)
        .then(cache => {
          cache.put(request, responseClone);
        });
    })
    .catch(() => {
      // Ignore fetch errors for background updates
    });
}

// Sync offline data when back online
async function syncOfflineData() {
  console.log('[Service Worker] Syncing offline data...');
  
  try {
    // Get all clients
    const clients = await self.clients.matchAll();
    
    // Send sync message to all clients
    clients.forEach(client => {
      client.postMessage({
        type: 'SYNC_OFFLINE_DATA',
        timestamp: new Date().toISOString()
      });
    });
    
    return Promise.resolve();
  } catch (error) {
    console.error('[Service Worker] Sync failed:', error);
    return Promise.reject(error);
  }
}

// Periodically clean old cached data
async function cleanOldCache() {
  try {
    const cache = await caches.open(DYNAMIC_CACHE);
    const requests = await cache.keys();
    
    const weekAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);
    
    for (const request of requests) {
      const response = await cache.match(request);
      if (response) {
        const dateHeader = response.headers.get('date');
        if (dateHeader) {
          const responseDate = new Date(dateHeader).getTime();
          if (responseDate < weekAgo) {
            await cache.delete(request);
          }
        }
      }
    }
  } catch (error) {
    console.error('[Service Worker] Cache cleanup failed:', error);
  }
}

// Periodic cleanup (once a day)
self.addEventListener('periodicsync', event => {
  if (event.tag === 'cleanup-cache') {
    event.waitUntil(cleanOldCache());
  }
});

// Message event handler for communication with app
self.addEventListener('message', event => {
  console.log('[Service Worker] Message received:', event.data);
  
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  
  if (event.data && event.data.type === 'CACHE_DATA') {
    // Cache data for offline access
    const { key, data } = event.data;
    caches.open(DYNAMIC_CACHE)
      .then(cache => {
        const response = new Response(JSON.stringify(data), {
          headers: { 'Content-Type': 'application/json' }
        });
        cache.put(new Request(`/cache/${key}`), response);
      });
  }
  
  if (event.data && event.data.type === 'GET_CACHED_DATA') {
    // Get cached data
    const { key } = event.data;
    caches.open(DYNAMIC_CACHE)
      .then(cache => cache.match(new Request(`/cache/${key}`)))
      .then(response => {
        if (response) {
          return response.json();
        }
        return null;
      })
      .then(data => {
        // Send data back to client
        event.source.postMessage({
          type: 'CACHED_DATA',
          key,
          data
        });
      });
  }
});