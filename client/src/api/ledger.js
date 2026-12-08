import { api } from './client';

/** Thin wrappers around the business-scoped API. All calls take the business id. */
const base = (bid) => `/businesses/${bid}`;

export const ledger = {
  list: (bid, path, params) => api.get(`${base(bid)}/${path}`, { params }).then((r) => r.data.items),
  get: (bid, path, id) => api.get(`${base(bid)}/${path}/${id}`).then((r) => r.data.item),
  create: (bid, path, body) => api.post(`${base(bid)}/${path}`, body).then((r) => r.data.item),
  update: (bid, path, id, body) => api.patch(`${base(bid)}/${path}/${id}`, body).then((r) => r.data.item),
  remove: (bid, path, id) => api.delete(`${base(bid)}/${path}/${id}`),
  action: (bid, path, id, action, body = {}) =>
    api.post(`${base(bid)}/${path}/${id}/${action}`, body).then((r) => r.data.item),
  summary: (bid, params) => api.get(`${base(bid)}/summary`, { params }).then((r) => r.data),
  materialsOfSupplier: (bid, supplierId) =>
    api.get(`${base(bid)}/suppliers/${supplierId}/materials`).then((r) => r.data.items),
  mapMaterial: (bid, supplierId, body) =>
    api.put(`${base(bid)}/suppliers/${supplierId}/materials`, body).then((r) => r.data.items),
  unmapMaterial: (bid, supplierId, materialId) =>
    api.delete(`${base(bid)}/suppliers/${supplierId}/materials/${materialId}`),
};

export const aging = (bid, params) => api.get(`/businesses/${bid}/aging`, { params }).then((r) => r.data);
ledger.aging = aging;

export const dashboard = {
  monthly: (bid, months = 12) => api.get(`/businesses/${bid}/dashboard/monthly`, { params: { months } }).then((r) => r.data.items),
  overdue: (bid) => api.get(`/businesses/${bid}/dashboard/overdue`).then((r) => r.data.items),
};

/** Downloads a report in csv, xlsx or pdf using the auth header, then saves it. */
export async function downloadReport(bid, key, format, params = {}) {
  const res = await api.get(`/businesses/${bid}/reports/${key}`, { params: { format, ...params }, responseType: 'blob' });
  const match = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '');
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = match ? match[1] : `${key}-${new Date().toISOString().slice(0, 10)}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const ml = {
  status: (bid) => api.get(`/businesses/${bid}/ml/status`).then((r) => r.data),
  cashForecast: (bid, horizon) => api.get(`/businesses/${bid}/ml/cash-forecast`, { params: { horizon } }).then((r) => r.data),
  customerRisk: (bid) => api.get(`/businesses/${bid}/ml/customer-risk`).then((r) => r.data.items),
  expenseAnomalies: (bid) => api.get(`/businesses/${bid}/ml/expense-anomalies`).then((r) => r.data),
};

export const copilot = {
  ask: (bid, question) => api.post(`/businesses/${bid}/copilot/ask`, { question }).then((r) => r.data),
};

export const notifications = {
  list: (bid) => api.get(`/businesses/${bid}/notifications`).then((r) => r.data),
  refresh: (bid) => api.post(`/businesses/${bid}/notifications/refresh`).then((r) => r.data),
  read: (bid, id) => api.post(`/businesses/${bid}/notifications/${id}/read`),
  readAll: (bid) => api.post(`/businesses/${bid}/notifications/read-all`),
};
