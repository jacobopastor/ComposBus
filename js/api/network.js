// Public network data only. No searches, GPS, arrival times or passenger identifiers.
const day = 86400000;
export async function networkData(key, load, signal) {
  let cache, url, saved;
  try {
    cache = await caches.open('composbus-network-v1');
    url = new URL('../../network/' + encodeURIComponent(key),import.meta.url).href;
    saved = await (await cache.match(url))?.json();
    if (saved && Date.now()-saved.date > 7*day) {
      saved = null;
      await cache.delete(url);
    }
  } catch { cache = null; }
  signal?.throwIfAborted();
  if (saved?.data?.length && Date.now()-saved.date < day) return saved.data;
  async function refresh() {
    const data = await load();
    if (cache && data.length) {
      try { await cache.put(url,Response.json({date:Date.now(),data})); } catch { /* Storage is optional. */ }
    }
    return data;
  }
  if (saved?.data?.length) {
    refresh().catch(()=>{});
    return saved.data;
  }
  return refresh();
}
