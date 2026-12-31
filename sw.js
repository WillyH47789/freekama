/* FreeKama a déménagé : l'ancienne version hors ligne se retire et la page se recharge, ce qui mène à la nouvelle adresse. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("freekama")) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: "window" })) try { await c.navigate(c.url); } catch {}
})()));