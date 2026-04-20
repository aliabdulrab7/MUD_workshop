// Thin fetch wrapper for the Workbench API. Reads the JWT from localStorage
// and throws structured errors mapped from the server's error envelope.

const API_BASE = import.meta.env.VITE_API_URL || '/api';
export const API_ORIGIN = API_BASE;
const TOKEN_KEY = 'wb:token';

export function getToken()        { return localStorage.getItem(TOKEN_KEY); }
export function setToken(token)   { localStorage.setItem(TOKEN_KEY, token); }
export function clearToken()      { localStorage.removeItem(TOKEN_KEY); }

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, { method = 'GET', body, headers, raw } = {}) {
  const opts = { method, headers: { ...(headers || {}) } };
  const token = getToken();
  if (token) opts.headers.Authorization = `Bearer ${token}`;

  if (body instanceof FormData) {
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const res = await fetch(API_BASE + path, opts);
  if (res.status === 204) return null;

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const err = data?.error || {};
    throw new ApiError(res.status, err.code || 'ERROR', err.message || res.statusText, err.details);
  }
  return raw ? res : data;
}

// Normalise paging aliases (`limit` → `take`) and drop empty values so the
// server's strict Zod schema doesn't reject a `?q=` with an empty value.
function buildQuery(query = {}) {
  const out = {};
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    const key = k === 'limit' ? 'take' : k === 'offset' ? 'skip' : k;
    out[key] = String(v);
  }
  const qs = new URLSearchParams(out).toString();
  return qs ? '?' + qs : '';
}

export const api = {
  // Auth
  login:    (email, password) => request('/auth/login', { method: 'POST', body: { email, password } }),
  me:       ()                => request('/auth/me'),
  changePassword: (currentPassword, newPassword) =>
    request('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),

  // Admin — branches
  adminListBranches:   ()         => request('/admin/branches'),
  adminCreateBranch:   (data)     => request('/admin/branches', { method: 'POST', body: data }),
  adminUpdateBranch:   (id, data) => request(`/admin/branches/${id}`, { method: 'PATCH', body: data }),

  // Admin — users
  adminListUsers:      ()         => request('/admin/users'),
  adminCreateUser:     (data)     => request('/admin/users', { method: 'POST', body: data }),
  adminUpdateUser:     (id, data) => request(`/admin/users/${id}`, { method: 'PATCH', body: data }),
  adminResetPassword:  (id, newPassword) =>
    request(`/admin/users/${id}/reset-password`, { method: 'POST', body: { newPassword } }),

  // Orders
  listOrders:   (query = {}) => request('/orders' + buildQuery(query)),
  getOrder:     (id)         => request(`/orders/${id}`),
  trackOrder:   (orderNumber)=> request(`/orders/track/${orderNumber}`),
  createOrder:  (data)       => request('/orders', { method: 'POST', body: data }),
  updateOrder:  (id, data)   => request(`/orders/${id}`, { method: 'PATCH', body: data }),
  setStatus:    (id, status, note) => request(`/orders/${id}/status`, { method: 'PATCH', body: { status, note } }),
  deleteOrder:  (id)         => request(`/orders/${id}`, { method: 'DELETE' }),

  // Diagnosis & repair
  createDiagnosis: (data)      => request('/diagnosis', { method: 'POST', body: data }),
  getDiagnosis:    (orderId)   => request(`/diagnosis/${orderId}`),
  updateDiagnosis: (orderId, d)=> request(`/diagnosis/${orderId}`, { method: 'PUT', body: d }),

  createRepair:    (data)      => request('/repair', { method: 'POST', body: data }),
  getRepair:       (orderId)   => request(`/repair/${orderId}`),

  // Photos
  listPhotos:   (orderId)              => request(`/photos/${orderId}`),
  uploadPhoto:  (orderId, type, file)  => {
    const fd = new FormData();
    fd.append('orderId', orderId);
    fd.append('type', type);
    fd.append('file', file);
    return request('/photos', { method: 'POST', body: fd });
  },
  deletePhoto:  (id) => request(`/photos/${id}`, { method: 'DELETE' }),

  // Reference data
  branches:    () => request('/branches'),
  technicians: () => request('/technicians'),
  customers:   (q = '') => request('/customers' + (q ? '?q=' + encodeURIComponent(q) : '')),

  // Stats
  statusCounts: () => request('/stats/status'),

  // Bulk scanning
  // mode: 'arrival' | 'return' | 'lookup' | 'start' | 'finish'
  // workDone is required for 'finish' (becomes the RepairReport.workDone text).
  scan: (orderCode, mode = 'lookup', note, workDone) =>
    request('/scan', {
      method: 'POST',
      body: {
        orderCode,
        mode,
        ...(note ? { note } : {}),
        ...(workDone ? { workDone } : {}),
      },
    }),

  // Customer cost-approval (public — token is the capability, no JWT needed)
  getApproval:    (token) => request(`/orders/approve/${token}`),
  submitApproval: (token, decision, note) =>
    request('/orders/approve', {
      method: 'POST',
      body: { token, decision, ...(note ? { note } : {}) },
    }),

  // Workflow engine config + monitor
  getWorkflow:       ()  => request('/workflow'),
  recalcPriorities:  ()  => request('/orders/recalc-priority', { method: 'POST' }),
  monitorSnapshot:   ()  => request('/monitor/snapshot'),

  // WhatsApp
  listMessages:   (orderId) => request(`/whatsapp/order/${orderId}`),
  recentMessages: (take = 50) => request('/whatsapp' + buildQuery({ take })),
  sendMessage:    (orderId, message, phone) =>
    request('/whatsapp/send', {
      method: 'POST',
      body: { orderId, message, ...(phone ? { phone } : {}) },
    }),
  // Returns { orderId, trigger, phone, message } — does NOT enqueue. Used to
  // prefill the send-WA modal or build a wa.me deep-link.
  previewMessage: (orderId, trigger) =>
    request('/whatsapp/preview' + buildQuery({ orderId, trigger })),
};

// Resolve server-relative paths (e.g. photo URLs like "/uploads/x.jpg").
// When VITE_API_URL is a full origin, we route everything through that origin
// so images load from the API host in dev. In production the path stays
// server-relative — nginx handles /uploads/ independently of /api/.
export function assetUrl(path) {
  if (!path) return '';
  if (/^https?:/.test(path)) return path;
  const base = import.meta.env.VITE_API_URL || '';
  if (/^https?:/.test(base)) return base.replace(/\/$/, '') + path;
  return path;
}
