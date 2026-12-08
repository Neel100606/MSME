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
