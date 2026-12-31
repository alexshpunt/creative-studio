// Tells all pages of this viewer what changes on the disk, over one connection. A browser opens only six connections to one
// address at a time. With a connection for each page, the pages after the sixth would wait for their files without an end.
const channel = new BroadcastChannel('events');

if ('SharedWorkerGlobalScope' in self) {
  const source = new EventSource('/events');
  source.onopen = () => channel.postMessage({ type: 'open' });
  source.onerror = () => channel.postMessage({ type: 'error' });
  source.onmessage = ({ data }) => channel.postMessage({ type: 'message', data });
}

/** Returns an object that calls its onopen, onerror and onmessage as an EventSource does. */
export function listen() {
  new SharedWorker(import.meta.url, { type: 'module' });
  const events = {};
  channel.onmessage = ({ data: { type, data } }) => events[`on${type}`]?.({ data });
  return events;
}
