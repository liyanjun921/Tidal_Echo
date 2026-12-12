/* Runs inside the pinned cinema page. The embedding page keeps the credential. */
(() => {
  'use strict';
  const protocol = 'emoi-cinema-workspace';
  const localFetch = window.fetch.bind(window);
  const pending = new Map();
  const subscriptions = new Map();
  const players = new WeakMap();
  let host;
  let resolveHost;
  const ready = new Promise(resolve => { resolveHost = resolve; });

  function send(type, data = {}) {
    parent.postMessage({ protocol, type, ...data }, host);
  }

  window.addEventListener('message', event => {
    if (event.source !== parent || parent === window || event.data?.protocol !== protocol) return;
    const { type, id, result, error, state } = event.data;
    if (type === 'connect' && !host) {
      host = event.origin;
      resolveHost();
      return;
    }
    if (event.origin !== host) return;
    if (type === 'event') {
      const subscription = subscriptions.get(id);
      if (!subscription) return;
      if (state === 'open') subscription.onopen?.();
      else if (state === 'error') subscription.onerror?.();
      else subscription.onmessage?.({ data: JSON.stringify(result) });
      return;
    }
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error));
    else request.resolve(result);
  });

  async function call(type, data, signal) {
    if (parent === window) throw new Error('请从 Émoi 或同帧的影院页面打开完整影院。');
    await ready;
    signal?.throwIfAborted();
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        pending.delete(id);
        send('cancel', { id });
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        pending.delete(id);
        signal?.removeEventListener('abort', abort);
        send('cancel', { id });
        reject(new Error('影院请求超时，请重试。'));
      }, data.options?.body instanceof Blob ? 20 * 60_000 : 180_000);
      const finish = callback => value => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        callback(value);
      };
      pending.set(id, { resolve: finish(resolve), reject: finish(reject) });
      signal?.addEventListener('abort', abort, { once: true });
      send(type, { id, ...data });
    });
  }

  async function fetch(path, options = {}) {
    if (path === './viewing-guide.md') return localFetch(path, options);
    const { method, body, signal } = options;
    const headers = Object.fromEntries(new Headers(options.headers));
    if (/^\/api\/media\/[a-f0-9]{24}\/subtitles\/[A-Za-z0-9_-]+$/.test(path)
        && (!method || method === 'GET')) {
      const ticket = await call('ticket', { path }, signal);
      return localFetch(ticket.url, { signal, referrerPolicy: 'no-referrer' });
    }
    if (method === 'POST' && /^\/api\/rooms\/[a-f0-9-]{36}\/notebook$/.test(path)) {
      headers['idempotency-key'] = crypto.randomUUID();
    }
    const result = await call('request', { path, options: { method, body, headers } }, signal);
    return new Response(result.body, { status: result.status, headers: result.headers });
  }

  class EventSource {
    constructor(path) {
      const id = crypto.randomUUID();
      this.close = () => {
        if (subscriptions.delete(id)) send('unsubscribe', { id });
      };
      subscriptions.set(id, this);
      ready.then(() => {
        if (subscriptions.has(id)) send('subscribe', { id, path });
      });
    }
  }

  function play(video, path, onError) {
    players.get(video)?.abort();
    const controller = new AbortController();
    players.set(video, controller);
    const { signal } = controller;
    let timer;
    let ticketUrl;
    let loading = false;
    let canRetry = true;
    function renew(force = false) {
      if (loading || signal.aborted || (ticketUrl && video.src !== ticketUrl)) return;
      loading = true;
      call('ticket', { path, force }, signal).then(ticket => {
        if (ticketUrl && video.src !== ticketUrl) return;
        if (ticketUrl && video.src !== ticket.url) {
          const position = video.currentTime;
          const paused = video.paused;
          video.addEventListener('loadedmetadata', () => {
            if (signal.aborted || video.src !== ticket.url) return;
            video.currentTime = Math.min(position, video.duration || position);
            if (!paused) video.play().catch(onError);
          }, { once: true, signal });
        }
        ticketUrl = ticket.url;
        if (video.src !== ticketUrl) video.src = ticketUrl;
        clearTimeout(timer);
        timer = setTimeout(() => renew(true), Math.max(1000, ticket.expiresAt * 1000 - Date.now() - 300_000));
      }).catch(error => {
        if (!signal.aborted) onError(error);
      }).finally(() => { loading = false; });
    }
    video.addEventListener('error', () => {
      if (canRetry) {
        canRetry = false;
        renew(true);
      }
    }, { signal });
    window.addEventListener('online', () => renew(true), { signal });
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    video.removeAttribute('src');
    renew();
  }

  async function resource(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error('影院资源暂时不可用');
    return response;
  }

  async function image(block) {
    const response = await resource(block.url);
    const url = URL.createObjectURL(await response.blob());
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return url;
  }

  async function download(path, filename) {
    const response = await resource(path);
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  window.CinemaWorkspace = { fetch, EventSource, play, image, download };
  if (window !== parent) parent.postMessage({ protocol, type: 'ready' }, '*');
})();
