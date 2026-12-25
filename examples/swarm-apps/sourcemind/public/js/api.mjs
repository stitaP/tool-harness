// Frontend API client + SSE progress subscription.

export async function apiFetch(url, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };
  if (!isFormData && options.body && typeof options.body === 'object') {
    headers['content-type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  const res = await fetch(url, { credentials: 'same-origin', ...options, headers });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function connectProgressStream(streamId, onEvent) {
  if (typeof EventSource === 'undefined') return () => {};
  const es = new EventSource(`/api/events?streamId=${encodeURIComponent(streamId)}`);
  for (const evName of ['source-progress', 'chat-progress', 'audio-progress']) {
    es.addEventListener(evName, (ev) => {
      try {
        onEvent(evName, JSON.parse(ev.data));
      } catch {
        // ignore malformed event
      }
    });
  }
  return () => es.close();
}
