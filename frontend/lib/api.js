const base = '/api';

// Each workspace is opened by its access key (X-Workspace-Key). The server shows a new
// workspace's key once, on create, so the browser keeps it, together with the names of
// the workspaces created here (the server lists only the public demo workspace).
const STORE = 'dociq.workspaces';
let current = '';

function load() {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(STORE)) || {};
  } catch {
    return {};
  }
}

function remember(ws) {
  if (!ws?._id || !ws.accessKey) return;
  const all = load();
  all[ws._id] = { name: ws.name, key: ws.accessKey, isDemo: Boolean(ws.isDemo) };
  window.localStorage.setItem(STORE, JSON.stringify(all));
}

function send(path, opts, workspaceId) {
  const headers = {};
  if (opts.body && !(opts.body instanceof FormData)) headers['content-type'] = 'application/json';
  const key = load()[workspaceId]?.key;
  if (key) headers['x-workspace-key'] = key;
  return fetch(base + path, { ...opts, headers });
}

async function req(path, opts = {}, workspaceId = current) {
  const res = await send(path, opts, workspaceId);
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data;
}

/**
 * Ask over Server-Sent Events. onText gets the answer so far while it is being written; the
 * returned result ("done" event) has the refusal and citation checks applied and replaces it.
 */
async function queryStream(workspaceId, question, onText) {
  const res = await send('/query/stream', { method: 'POST', body: JSON.stringify({ workspaceId, question }) }, workspaceId);
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || `${res.status} ${res.statusText}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop();
    for (const raw of events) {
      const event = raw.match(/^event: (.*)$/m)?.[1];
      const data = JSON.parse(raw.match(/^data: (.*)$/m)?.[1] || 'null');
      if (event === 'token') onText((text += data.text));
      else if (event === 'error') throw new Error(data.error);
      else if (event === 'done') return data;
    }
  }
  throw new Error('The answer was cut off. Please ask again.');
}

export const api = {
  /** Sets the workspace whose key goes with document and query calls. */
  use: (workspaceId) => {
    current = workspaceId || '';
  },

  /** The demo workspace (its key is public) plus the workspaces created in this browser. */
  listWorkspaces: async () => {
    const demo = await req('/workspaces/demo', {}, '').catch(() => null);
    if (demo) remember(demo);
    const mine = Object.entries(load())
      .filter(([id, w]) => !w.isDemo && id !== demo?._id)
      .map(([_id, w]) => ({ _id, name: w.name }));
    return [...mine.reverse(), ...(demo ? [{ _id: demo._id, name: demo.name, isDemo: true }] : [])];
  },
  getWorkspace: (id) => req(`/workspaces/${id}`, {}, id),
  createWorkspace: async (name) => {
    const ws = await req('/workspaces', { method: 'POST', body: JSON.stringify({ name }) }, '');
    remember(ws);
    return ws;
  },
  updateSettings: (id, patch) =>
    req(`/workspaces/${id}/settings`, { method: 'PATCH', body: JSON.stringify(patch) }, id),
  history: (id) => req(`/workspaces/${id}/history`, {}, id),

  listDocuments: (workspaceId) => req(`/documents?workspaceId=${workspaceId}`, {}, workspaceId),
  uploadDocument: (workspaceId, file) => {
    const fd = new FormData();
    fd.append('workspaceId', workspaceId);
    fd.append('file', file);
    return req('/documents/upload', { method: 'POST', body: fd }, workspaceId);
  },
  docStatus: (id) => req(`/documents/${id}/status`),
  docRisks: (id) => req(`/documents/${id}/risks`),
  deleteDocument: (id) => req(`/documents/${id}`, { method: 'DELETE' }),

  queryStream,
  query: (workspaceId, question) =>
    req('/query', { method: 'POST', body: JSON.stringify({ workspaceId, question }) }, workspaceId),
};

export default api;
