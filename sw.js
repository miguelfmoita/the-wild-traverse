const VERSION='2.15.0';
const CACHE='wild-traverse-v'+VERSION;
const ROUTES=[
  "./data/places.js",
  "./data/routes.js",
  "./data/tracks/knoydart-a.gpx",
  "./data/tracks/knoydart-b.gpx",
  "./data/tracks/knoydart-horseshoe.gpx",
  "./data/tracks/knoydart-inverie.gpx",
  "./data/tracks/skye-classic.gpx",
  "./data/tracks/skye-d6-valley.gpx",
  "./data/tracks/skye-master.gpx",
  "./data/tracks/whw-beinn.gpx",
  "./data/tracks/whw-mam.gpx",
  "./data/tracks/whw-master.gpx"
];
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon.svg','./segment-analysis.js','./v2/','./v2/index.html','./v2/trip.js','./v2/trip.css','./v2/app.js','./v2/segment-analysis.js','./v2/leaflet.js','./v2/leaflet.css',...ROUTES];
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(ASSETS.map(p=>new Request(new URL(p,self.registration.scope),{cache:'reload'})));await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{await Promise.all((await caches.keys()).filter(k=>k.startsWith('wild-traverse-')&&k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim()})()));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;e.respondWith((async()=>{const c=await caches.open(CACHE);try{const r=await fetch(e.request,{cache:'no-cache'});if(r.ok){try{await c.put(e.request,r.clone())}catch{}}if(r.ok||r.status<500)return r;throw Error('Network response unavailable')}catch{const saved=await c.match(e.request);if(saved)return saved;const u=new URL(e.request.url);if(u.pathname===new URL('./',self.registration.scope).pathname||u.pathname===new URL('./index.html',self.registration.scope).pathname)return (await c.match(new URL('./',self.registration.scope)))||Response.error();return (await c.match(e.request,{ignoreSearch:true}))||Response.error()}})())});