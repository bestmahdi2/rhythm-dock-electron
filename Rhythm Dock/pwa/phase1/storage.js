// Deliberately isolated feasibility schema, not the eventual production library.
export class LabStorage {
  async open() {
    const database = indexedDB.open('rhythm-offline-lab-phase1', 1);
    database.onupgradeneeded = () => {
      for (const name of ['tracks', 'media', 'settings']) database.result.createObjectStore(name, {keyPath: name === 'settings' ? 'key' : 'id'});
    };
    this.db = await new Promise((resolve, reject) => {
      database.onsuccess = () => resolve(database.result);
      database.onerror = () => reject(database.error);
      database.onblocked = () => reject(new Error('Close other lab tabs to open storage.'));
    });
    this.db.onversionchange = () => this.db.close();
    try {
      const root = await navigator.storage?.getDirectory?.();
      this.directory = root && await root.getDirectoryHandle('rhythm-phase1-audio', {create: true});
      if (this.directory) {
        const probe = await this.directory.getFileHandle('.write-probe', {create: true});
        const writer = await probe.createWritable(); await writer.close();
        await this.directory.removeEntry('.write-probe');
      }
    } catch (_) { this.directory = null; /* IndexedDB Blob fallback is validated by each import write. */ }
    for (const track of await this.list()) if (track.availability === 'importing') {
      await this.removeBytes(track);
      await this.put('tracks', {...track, availability: 'failed', error: 'Interrupted import; select the original again.'});
    }
    return this;
  }
  transaction(store, mode, work) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, mode);
      let request;
      try { request = work(tx.objectStore(store)); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = tx.onerror = () => reject(tx.error || request?.error || new Error('Storage transaction failed.'));
    });
  }
  put(store, record) { return this.transaction(store, 'readwrite', target => target.put(record)); }
  get(store, key) { return this.transaction(store, 'readonly', target => target.get(key)); }
  async list() { return (await this.transaction('tracks', 'readonly', target => target.getAll())).sort((a, b) => a.createdAt - b.createdAt); }
  async setting(key, fallback) { return (await this.get('settings', key))?.value ?? fallback; }
  setSetting(key, value) { return this.put('settings', {key, value}); }
  async import(file) {
    if (!file.size) throw new Error('The selected file is empty.');
    const track = {id: crypto.randomUUID(), name: file.name, type: file.type, bytes: file.size,
      createdAt: Date.now(), backend: this.directory ? 'opfs' : 'indexeddb', availability: 'importing'};
    await this.put('tracks', track);
    try {
      if (track.backend === 'opfs') {
        const handle = await this.directory.getFileHandle(track.id, {create: true});
        const writer = await handle.createWritable();
        await file.stream().pipeTo(writer);
        if ((await handle.getFile()).size !== file.size) throw new Error('Audio copy is incomplete.');
      } else {
        await this.put('media', {id: track.id, blob: file});
        if ((await this.get('media', track.id))?.blob?.size !== file.size) throw new Error('Audio copy is incomplete.');
      }
      track.availability = 'ready';
      await this.put('tracks', track);
      return track;
    } catch (error) {
      await this.removeBytes(track);
      await this.put('tracks', {...track, availability: 'failed', error: error.name === 'QuotaExceededError' ? 'Storage full; free space and reimport.' : 'Import failed; reimport the original.'});
      throw error;
    }
  }
  async file(track) {
    let file;
    try {
      file = track.backend === 'opfs' ? await (await this.directory.getFileHandle(track.id)).getFile() : (await this.get('media', track.id))?.blob;
    } catch (_) { /* Mark unavailable below; never claim ready when bytes vanished. */ }
    if (!file || file.size !== track.bytes) {
      await this.put('tracks', {...track, availability: 'missing'});
      throw new Error('Saved audio is missing. Remove this entry and reimport the original.');
    }
    return file;
  }
  async removeBytes(track) {
    if (track.backend === 'opfs') {
      try { await this.directory?.removeEntry(track.id); } catch (error) { if (error.name !== 'NotFoundError') throw error; }
    } else await this.transaction('media', 'readwrite', target => target.delete(track.id));
  }
  async remove(track) {
    await this.removeBytes(track);
    await this.transaction('tracks', 'readwrite', target => target.delete(track.id));
  }
}
