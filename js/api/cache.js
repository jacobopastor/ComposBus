// Each subscriber can cancel independently. Abort the network only after the last one leaves.
export class RequestCache {
  entries = new Map();

  async read(key, ttl, load, signal) {
    signal?.throwIfAborted();
    let entry = this.entries.get(key);
    if (!entry || entry.expires <= Date.now()) {
      entry = {controller:new AbortController(), users:0, expires:Infinity};
      this.entries.set(key, entry);
      entry.promise = Promise.resolve().then(() => load(entry.controller.signal)).then(value => {
        entry.expires = Date.now() + ttl;
        return value;
      }).catch(error => {
        if (this.entries.get(key) === entry) this.entries.delete(key);
        throw error;
      });
    }
    entry.users++;
    let cancel;
    try {
      if (!signal) return await entry.promise;
      const aborted = new Promise((_, reject) => {
        cancel = () => reject(signal.reason);
        signal.addEventListener('abort', cancel, {once:true});
      });
      return await Promise.race([entry.promise, aborted]);
    } finally {
      if (cancel) signal.removeEventListener('abort', cancel);
      if (--entry.users === 0 && entry.expires === Infinity) {
        if (this.entries.get(key) === entry) this.entries.delete(key);
        entry.controller.abort();
      }
    }
  }
}
