import {LabStorage} from './storage.js';
const $ = id => document.getElementById(id);
const audio = $('audio');
const storage = new LabStorage();
const boot = performance.now();
let tracks = [], current = null, sourceURL = null, sourceGeneration = 0, cancelImport = false;
let evidence, session, saved = {}, lastSave = 0, evidenceWrites = Promise.resolve(), stateWrites = Promise.resolve();
let installPrompt = null, importing = false;
const supportedActions = [];
const say = message => { $('status').textContent = message; };
const size = bytes => `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
function record(kind, details = {}) {
  if (!evidence) return;
  evidence.events.push({at: new Date().toISOString(), session: session.id, kind, ...details});
  evidence.events = evidence.events.slice(-500);
  const copy = structuredClone(evidence);
  evidenceWrites = evidenceWrites.then(() => storage.setSetting('evidence', copy)).catch(() => say('Could not save test evidence. Check available storage.'));
}
function reportError(error) {
  say(error.name === 'QuotaExceededError' ? 'Storage is full. Remove saved tracks or free device space, then reimport.' : error.message || 'This operation failed.');
  record('operation-error', {name: error.name, message: error.message});
}
async function refreshTracks() { tracks = await storage.list(); render(); }
function render() {
  $('queue').replaceChildren();
  $('empty').hidden = tracks.length > 0;
  $('library-count').textContent = `${tracks.length} tracks · ${size(tracks.reduce((sum, track) => sum + track.bytes, 0))}`;
  for (const track of tracks) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.className = 'track'; button.type = 'button'; button.dataset.trackId = track.id;
    button.setAttribute('aria-current', String(current?.id === track.id));
    const title = document.createElement('span'); title.textContent = track.name; title.dir = 'auto';
    const detail = document.createElement('small');
    detail.textContent = `${track.availability === 'ready' ? 'Saved offline · playback needs validation' : track.availability} · ${size(track.bytes)} · ${track.backend}`;
    if (track.error) detail.textContent += ` · ${track.error}`;
    button.append(title, detail); button.disabled = importing || track.availability !== 'ready';
    button.addEventListener('click', () => choose(track, true).catch(reportError));
    const remove = document.createElement('button'); remove.className = 'remove'; remove.textContent = 'Remove'; remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${track.name}`); remove.disabled = importing;
    remove.addEventListener('click', async () => {
      try {
        if (!confirm(`Delete the app-owned copy of “${track.name}”? Your original file is kept.`)) return;
        if (current?.id === track.id) { stopSource(); current = null; $('now-heading').textContent = 'Choose a track'; }
        await storage.remove(track); await saveState(); await refreshTracks(); await refreshStorage(); record('removed', {id: track.id});
      } catch (error) { reportError(error); }
    });
    row.append(button, remove); $('queue').append(row);
  }
  for (const id of ['play', 'next', 'previous']) $(id).disabled = importing || !tracks.some(track => track.availability === 'ready');
}
function stopSource() {
  sourceGeneration++;
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (sourceURL) URL.revokeObjectURL(sourceURL);
  sourceURL = null;
}
async function choose(track, play, position = 0) {
  const ticket = ++sourceGeneration;
  let file;
  try { file = await storage.file(track); } catch (error) { await refreshTracks(); throw error; }
  if (ticket !== sourceGeneration) return;
  audio.pause();
  const oldURL = sourceURL;
  current = track;
  sourceURL = URL.createObjectURL(file);
  audio.src = sourceURL;
  audio.playbackRate = Number($('speed').value);
  if (oldURL) URL.revokeObjectURL(oldURL);
  $('now-heading').textContent = track.name;
  $('track-status').textContent = `${size(track.bytes)} · ${track.backend} · ${track.type || 'unspecified MIME'}`;
  const restored = () => {
    if (ticket !== sourceGeneration) return;
    if (Number.isFinite(audio.duration) && position > 0) audio.currentTime = Math.min(position, Math.max(0, audio.duration - .1));
    saveState().catch(reportError);
  };
  audio.addEventListener('loadedmetadata', restored, {once: true});
  audio.load(); render();
  if ('mediaSession' in navigator && 'MediaMetadata' in window) navigator.mediaSession.metadata = new MediaMetadata({title: track.name, artist: 'Local audio', album: 'Rhythm Dock offline lab', artwork: [{src: new URL('./icon-512.png', location.href).href, sizes: '512x512', type: 'image/png'}]});
  record('source', {id: track.id, name: track.name, bytes: track.bytes, type: track.type, backend: track.backend, canPlayType: audio.canPlayType(track.type || mimeFor(track.name)), requestedPlayback: play});
  await saveState();
  if (play && ticket === sourceGeneration) {
    try { await audio.play(); say('Playing from device storage.'); }
    catch (error) { record('play-rejected', {name: error.name, id: track.id}); say(error.name === 'NotAllowedError' ? 'Tap Play to allow playback.' : 'The browser could not play this audio. Try a different codec or file.'); }
  }
}
function mimeFor(name) {
  const ext = name.split('.').pop().toLowerCase();
  return ({mp3:'audio/mpeg', m4a:'audio/mp4', aac:'audio/aac', wav:'audio/wav', flac:'audio/flac', ogg:'audio/ogg', opus:'audio/ogg; codecs="opus"', webm:'audio/webm'})[ext] || '';
}
async function advance(delta, automatic = false) {
  const queue = tracks.filter(track => track.availability === 'ready');
  if (!queue.length) return;
  let index = queue.findIndex(track => track.id === current?.id) + delta;
  if (index >= queue.length && automatic && !$('repeat').checked) { record('queue-ended'); await saveState(); return; }
  index = (index + queue.length) % queue.length;
  record('queue-transition', {automatic, from: current?.id, to: queue[index].id});
  await choose(queue[index], true);
}
async function playCurrent() {
  if (importing) return;
  if (!current) { const track = tracks.find(track => track.availability === 'ready'); if (track) return choose(track, true); return; }
  try { await audio.play(); } catch (error) { reportError(error); }
}
function saveState() {
  const state = {id: current?.id || null, position: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
    speed: Number($('speed').value), repeat: $('repeat').checked};
  stateWrites = stateWrites.catch(() => {}).then(() => storage.setSetting('playback', state));
  return stateWrites;
}
function positionState() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.playbackState = !current ? 'none' : audio.paused ? 'paused' : 'playing';
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    try { navigator.mediaSession.setPositionState({duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate}); } catch (_) { /* Unsupported action/position implementation. */ }
  }
}
function seek(seconds) { if (Number.isFinite(audio.duration)) { audio.currentTime = Math.min(audio.duration, Math.max(0, seconds)); positionState(); } }
function mediaSession() {
  if (!('mediaSession' in navigator)) return;
  const handlers = {play: playCurrent, pause: () => audio.pause(), stop: () => {audio.pause(); seek(0);},
    previoustrack: () => advance(-1), nexttrack: () => advance(1), seekbackward: data => seek(audio.currentTime - (data.seekOffset || 10)),
    seekforward: data => seek(audio.currentTime + (data.seekOffset || 10)), seekto: data => seek(data.seekTime)};
  for (const [action, handler] of Object.entries(handlers)) try {
    navigator.mediaSession.setActionHandler(action, details => {
      record('media-action', {action}); Promise.resolve(handler(details)).catch(reportError);
    }); supportedActions.push(action);
  } catch (_) { /* Each action is independently optional. */ }
}
async function refreshStorage() {
  const estimate = await navigator.storage?.estimate?.() || {};
  const persistent = await navigator.storage?.persisted?.() || false;
  const audioBytes = tracks.filter(track => track.availability === 'ready').reduce((sum, track) => sum + track.bytes, 0);
  session.storage = {usage: estimate.usage, quota: estimate.quota, usageDetails: estimate.usageDetails, persistent, audioBytes};
  $('storage').textContent = `${size(audioBytes)} saved audio · ${estimate.usage === undefined ? 'usage unavailable' : size(estimate.usage) + ' origin usage'} · ${estimate.quota === undefined ? 'quota unavailable' : size(estimate.quota) + ' quota'} · persistence ${persistent ? 'granted' : 'not granted'}. Backend: ${storage.directory ? 'OPFS' : 'IndexedDB Blob'}.`;
  showMetrics();
}
function showMetrics() {
  session.heapBytes = performance.memory?.usedJSHeapSize ?? null;
  $('metrics').textContent = JSON.stringify({session, supportedMediaActions: supportedActions, recentEvents: evidence.events.slice(-12)}, null, 2);
}
async function offlineShell() {
  if (!('serviceWorker' in navigator)) throw new Error('Service workers unavailable; use HTTPS or localhost.');
  const registration = await navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'});
  const check = async () => {
    if (!navigator.serviceWorker.controller) return;
    const reply = await new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => {channel.port1.close(); reject(new Error('Offline readiness check timed out.'));}, 5000);
      channel.port1.onmessage = event => {clearTimeout(timer); channel.port1.close(); resolve(event.data);};
      navigator.serviceWorker.controller.postMessage('SHELL_STATUS', [channel.port2]);
    });
    if (!reply.complete) throw new Error('Offline shell incomplete; reconnect and reload.');
    session.shell = reply; session.shellReadyMs = Math.round(performance.now() - boot);
    $('offline-badge').textContent = 'Shell ready offline'; $('offline-badge').classList.add('ready');
    record('shell-ready', reply); showMetrics();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => check().catch(reportError));
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'redundant') { $('offline-badge').textContent = 'Offline update failed; reconnect and reload'; record('shell-update-failed'); }
      if (worker.state === 'installed' && navigator.serviceWorker.controller) say('A new lab version is ready. Close all lab windows after your session to apply it.');
    });
  });
  await check();
}
async function importFiles(files) {
  if (importing || !files.length) return;
  importing = true; cancelImport = false;
  $('import').disabled = true; $('cancel-import').hidden = false; $('import-progress').hidden = false; render();
  const start = performance.now(); let count = 0, failed = 0;
  audio.pause();
  audio.controls = false;
  try {
    const estimate = await navigator.storage?.estimate?.();
    const bytes = files.reduce((sum, file) => sum + file.size, 0);
    if (estimate && bytes > (estimate.quota - estimate.usage) * .9) throw new Error('Not enough estimated storage for this batch. Import fewer tracks or free space.');
    for (const file of files) {
      if (cancelImport) break;
      say(`Saving ${file.name} (${count + failed + 1}/${files.length})…`);
      try { const track = await storage.import(file); record('imported', {id: track.id, name: track.name, bytes: track.bytes, backend: track.backend}); count++; }
      catch (error) { failed++; record('import-failed', {name: error.name, file: file.name}); if (error.name === 'QuotaExceededError') throw error; }
      $('import-progress').value = (count + failed) / files.length;
    }
    session.lastImport = {count, failed, cancelled: cancelImport, elapsedMs: Math.round(performance.now() - start)};
    say(`${count} saved, ${failed} failed${cancelImport ? ' · import cancelled' : ''}. Test playback before relying on a format.`);
  } catch (error) { reportError(error); }
  finally {
    importing = false; $('import').disabled = false; $('cancel-import').hidden = true; $('import-progress').hidden = true; $('import').value = '';
    audio.controls = true;
    await refreshTracks(); await refreshStorage();
    if (!current && tracks.some(track => track.availability === 'ready')) await choose(tracks.find(track => track.availability === 'ready'), false);
  }
}
async function exportReport() {
  await refreshStorage();
  try { const battery = await navigator.getBattery?.(); if (battery) session.battery = {level: battery.level, charging: battery.charging}; } catch (_) { /* Browser may not expose battery. */ }
  record('report-export'); await evidenceWrites;
  const payload = {...evidence, exportedAt: new Date().toISOString(), notes: $('notes').value, tracks,
    origin: location.origin, path: location.pathname, warning: 'Desktop automation does not certify physical-phone background playback.'};
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'}));
  const link = document.createElement('a'); link.href = url; link.download = 'rhythm-phase1-evidence.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function start() {
  if (navigator.locks) await new Promise((resolve, reject) => {
    navigator.locks.request('rhythm-phase1-owner', {ifAvailable: true}, lock => {
      if (!lock) {reject(new Error('The lab is already open in another tab/window. Close it before testing here.')); return;}
      resolve(); return new Promise(() => {}); // Released automatically when this document closes.
    }).catch(reject);
  });
  await storage.open();
  evidence = await storage.setting('evidence', {format: 'rhythm-phase1-evidence', version: 1, sessions: [], events: []});
  session = {id: crypto.randomUUID(), startedAt: new Date().toISOString(), userAgent: navigator.userAgent,
    standalone: matchMedia('(display-mode: standalone)').matches, secureContext: isSecureContext, viewport: {width: innerWidth, height: innerHeight},
    onlineAtStart: navigator.onLine};
  evidence.sessions.push(session); evidence.sessions = evidence.sessions.slice(-20);
  saved = await storage.setting('playback', {});
  if ([.5,.75,1,1.25,1.5,2].includes(saved.speed)) $('speed').value = saved.speed;
  $('repeat').checked = Boolean(saved.repeat);
  $('notes').value = await storage.setting('notes', '');
  await refreshTracks();
  const restore = tracks.find(track => track.id === saved.id && track.availability === 'ready');
  if (restore) try { await choose(restore, false, saved.position); } catch (error) { reportError(error); await refreshTracks(); }
  mediaSession();
  session.supportedMediaActions = [...supportedActions];
  session.startupMs = Math.round(performance.now() - boot);
  record('startup', {restoredId: restore?.id, autoplay: false});
  await refreshStorage(); $('import').disabled = false;
  say('Ready. Import audio, then test playback online and offline.');
  offlineShell().catch(error => { $('offline-badge').textContent = 'Shell not ready offline'; reportError(error); });
  $('play').addEventListener('click', () => (audio.paused ? playCurrent() : audio.pause())?.catch?.(reportError));
  $('previous').addEventListener('click', () => advance(-1).catch(reportError));
  $('next').addEventListener('click', () => advance(1).catch(reportError));
  $('speed').addEventListener('change', () => {audio.playbackRate = Number($('speed').value); saveState().catch(reportError);});
  $('repeat').addEventListener('change', () => saveState().catch(reportError));
  $('import').addEventListener('change', event => importFiles([...event.target.files]).catch(reportError));
  $('cancel-import').addEventListener('click', () => {cancelImport = true;});
  $('persist').addEventListener('click', async () => {
    try { const granted = await navigator.storage?.persist?.(); record('persistence-request', {granted: Boolean(granted)}); await refreshStorage(); say(granted ? 'Persistent storage granted. Clearing site data still removes music.' : 'Persistence was not granted. Keep your original files and backups.'); } catch (error) {reportError(error);}
  });
  $('save-note').addEventListener('click', () => storage.setSetting('notes', $('notes').value).then(() => say('Notes saved on this device.')).catch(reportError));
  $('export').addEventListener('click', () => exportReport().catch(reportError));
  audio.addEventListener('ended', () => advance(1, true).catch(reportError));
  for (const kind of ['playing', 'pause', 'waiting', 'stalled', 'ended', 'loadedmetadata', 'seeked', 'ratechange', 'error']) audio.addEventListener(kind, () => {
    $('play').textContent = audio.paused ? 'Play' : 'Pause';
    record(`audio-${kind}`, {id: current?.id, time: audio.currentTime, duration: Number.isFinite(audio.duration) ? audio.duration : null, code: audio.error?.code});
    if (kind === 'error' && current) say('This file cannot be decoded or read by this browser. Try another format; see the report for its error code.');
    positionState(); saveState().catch(reportError); showMetrics();
  });
  audio.addEventListener('timeupdate', () => {
    if (performance.now() - lastSave > 5000) {lastSave = performance.now(); saveState().catch(reportError); positionState();}
  });
  document.addEventListener('visibilitychange', () => {record('visibility', {state: document.visibilityState, time: audio.currentTime, paused: audio.paused}); saveState().catch(reportError);});
  window.addEventListener('pagehide', () => {record('pagehide', {time: audio.currentTime}); saveState().catch(() => {});});
}
const connection = () => {$('connection').textContent = navigator.onLine ? 'Browser reports online' : 'Browser reports offline'; record('connectivity', {online: navigator.onLine});};
window.addEventListener('online', connection); window.addEventListener('offline', connection); connection();
window.addEventListener('beforeinstallprompt', event => {event.preventDefault(); installPrompt = event; $('install').hidden = false;});
$('install').addEventListener('click', async () => {if (installPrompt) {await installPrompt.prompt(); installPrompt = null; $('install').hidden = true;}});
window.addEventListener('appinstalled', () => {record('installed'); $('install').hidden = true;});
start().catch(reportError);
