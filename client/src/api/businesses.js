import { api } from './client';

export const listBusinesses = () => api.get('/businesses').then((r) => r.data.businesses);
export const createBusiness = (data) => api.post('/businesses', data).then((r) => r.data.business);
export const getBusiness = (id) => api.get(`/businesses/${id}`).then((r) => r.data.business);
