import axios from 'axios';

export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
/** Live updates connect straight to the backend, because Vercel does not pass WebSockets on. */
export const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || API_URL).replace(/\/$/, '');
const client = axios.create({ baseURL: `${API_URL}/api`, withCredentials: true });

// The access token stays in memory only, so a script on another page can never read it from storage.
let token = null;
let onSignedOut = () => {};
export const getToken = () => token;
export const setToken = (value) => { token = value; };
export const setSignedOutHandler = (handler) => { onSignedOut = handler; };

client.interceptors.request.use((config) => {
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshing = null;
/** Gets a new access token from the refresh cookie. Parallel callers share one request. */
export function refreshSession() {
  refreshing ??= axios.post(`${API_URL}/api/auth/refresh`, {}, { withCredentials: true })
    .then(({ data }) => { token = data.access_token; return data.user; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

client.interceptors.response.use((response) => response, async (error) => {
  const { config, response } = error;
  if (response?.status === 401 && !config.retried && !config.url.startsWith('/auth/')) {
    try {
      await refreshSession();
    } catch {
      token = null;
      onSignedOut();
      throw error;
    }
    return client({ ...config, retried: true });
  }
  throw error;
});

const body = (promise) => promise.then((response) => response.data);
export const api = {
  get: (url, params) => body(client.get(url, { params })),
  post: (url, data = {}) => body(client.post(url, data)),
  put: (url, data) => body(client.put(url, data)),
  patch: (url, data) => body(client.patch(url, data)),
  delete: (url) => body(client.delete(url)),
  upload: (url, file) => { const form = new FormData(); form.append('file', file); return body(client.post(url, form)); },
};

export const errorMessage = (error) => error.response?.data?.error
  || (error.response ? 'Something went wrong. Please try again.' : 'Cannot reach the server. Check that the backend is running.');

/** Downloads a protected file and saves it under its own name. */
export async function download(url, params, fallbackName = 'download') {
  let response;
  try {
    response = await client.get(url, { params, responseType: 'blob' });
  } catch (error) {
    if (error.response?.data instanceof Blob) error.response.data = JSON.parse(await error.response.data.text());
    throw error;
  }
  const header = response.headers['content-disposition'] || '';
  const name = header.match(/filename\*=UTF-8''([^;]+)/)?.[1] || header.match(/filename="?([^";]+)"?/)?.[1];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(response.data);
  link.download = name ? decodeURIComponent(name) : fallbackName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
