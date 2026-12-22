import axios from 'axios';
import Swal from 'sweetalert2';
import { swalAdvertencia, swalError, swalExito } from '@/lib/swal';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('accessToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

let isRefreshing = false;
let failedQueue: { resolve: (token: string) => void; reject: (err: any) => void }[] = [];

function processQueue(error: any, token: string | null) {
  failedQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else prom.resolve(token!);
  });
  failedQueue = [];
}

api.interceptors.response.use(
  (response) => {
    if (typeof window !== 'undefined') {
      const method = String(response.config?.method || 'get').toLowerCase();
      const url = String(response.config?.url || '');
      const silent = Boolean(response.config?.headers?.['x-silent-swal']);
      const esAccionLecturaOAuth =
        url.includes('/auth/') ||
        url.includes('/validar') ||
        url.includes('/consulta') ||
        url.includes('/buscar') ||
        url.includes('/exportar') ||
        url.includes('/whatsapp') ||
        url.includes('/notificaciones') ||
        url.includes('/firma-remota') ||
        url.includes('/reporte');
      if (!silent && !esAccionLecturaOAuth && ['post', 'put', 'patch', 'delete'].includes(method)) {
        const msgServidor = response.data?.message;
        const msgDefault =
          method === 'delete'
            ? 'Registro eliminado correctamente.'
            : method === 'put' || method === 'patch'
              ? 'Cambios actualizados correctamente.'
              : 'Registro guardado correctamente.';
        const texto = typeof msgServidor === 'string' && msgServidor.trim() ? msgServidor : msgDefault;
        setTimeout(() => {
          if (!Swal.isVisible()) {
            swalExito(texto, 'Operación Exitosa');
          }
        }, 0);
      }
    }
    return response;
  },
  async (error) => {
    // Si no hay respuesta del servidor (error de red, conexión rechazada o caída)
    if (!error.response) {
      const baseUrl = error.config?.baseURL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
      const requestedUrl = error.config?.url || '';
      const fullUrl = requestedUrl.startsWith('http')
        ? requestedUrl
        : `${baseUrl.replace(/\/$/, '')}/${requestedUrl.replace(/^\//, '')}`;

      error.isConnectionError = true;
      error.targetUrl = fullUrl;
      error.friendlyMessage = `No se pudo conectar con el servidor en ${fullUrl}. Verifique que el backend esté activo y que la red/puerto sean accesibles.`;
      if (typeof console !== 'undefined') {
        console.error(`[API Conexión Fallida]`, {
          url: fullUrl,
          code: error.code,
          message: error.message,
        });
      }
    }

    const originalRequest = error.config;
    const reqUrl = String(originalRequest?.url || '');
    const isPublicPortalRequest =
      reqUrl.includes('/actualizacion-datos/auth/') ||
      reqUrl.includes('/actualizacion-datos/captcha') ||
      reqUrl.includes('/actualizacion-datos/politica-privacidad') ||
      reqUrl.includes('/actualizacion-datos/catalogos') ||
      reqUrl.includes('/actualizacion-datos/solicitar-actualizacion') ||
      reqUrl.includes('/actualizacion-datos/confirmar-otp') ||
      reqUrl.includes('/actualizacion-datos/reenviar-otp');
    const isPublicPortalPage =
      typeof window !== 'undefined' &&
      (window.location.pathname.startsWith('/actualizar-datos') ||
        window.location.pathname.startsWith('/recuperar-password') ||
        window.location.pathname.startsWith('/login'));

    if (error.response?.status === 401 && !originalRequest._retry && !isPublicPortalRequest && !isPublicPortalPage) {
      if (typeof window === 'undefined') return Promise.reject(error);

      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('user');
        window.location.href = '/login';
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshUrl = `${(process.env.NEXT_PUBLIC_API_URL || '/api').replace(/\/$/, '')}/auth/refresh`;
        const { data } = await axios.post(
          refreshUrl,
          { refreshToken },
        );

        const newToken = data.accessToken;
        const newRefreshToken = data.refreshToken || refreshToken;

        localStorage.setItem('accessToken', newToken);
        localStorage.setItem('refreshToken', newRefreshToken);

        processQueue(null, newToken);

        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('user');
        window.location.href = '/login';
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    if (typeof window !== 'undefined' && !originalRequest?.headers?.['x-silent-swal']) {
      const status = error.response?.status;
      if (status !== 401) {
        const raw =
          error.response?.data?.error ||
          error.response?.data?.message ||
          error.friendlyMessage ||
          'Ocurrió un error al procesar la solicitud.';
        const texto = Array.isArray(raw) ? raw.join('. ') : String(raw);
        setTimeout(() => {
          if (!Swal.isVisible()) {
            if (!error.response) {
              swalAdvertencia(texto, 'SIN CONEXIÓN');
            } else {
              swalError(texto, 'Atención');
            }
          }
        }, 0);
      }
    }

    return Promise.reject(error);
  },
);

export default api;
