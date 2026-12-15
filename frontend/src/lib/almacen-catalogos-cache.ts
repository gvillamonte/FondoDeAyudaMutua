import api from '@/lib/api';
import { AlmacenCatalogos } from '@/types/almacen';

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos

let cacheData: AlmacenCatalogos | null = null;
let cacheExpiresAt = 0;
let inflightPromise: Promise<AlmacenCatalogos> | null = null;

/**
 * Obtiene el catálogo completo de unidades SUNAT (68 códigos Catálogo 03)
 * y categorías de almacén usando caché en memoria para minimizar peticiones al backend.
 */
export async function obtenerCatalogosAlmacen(forceRefresh = false): Promise<AlmacenCatalogos> {
  const now = Date.now();
  if (!forceRefresh && cacheData && now < cacheExpiresAt) {
    return cacheData;
  }

  if (!forceRefresh && inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = api
    .get('/almacen/catalogos')
    .then((res) => {
      const data: AlmacenCatalogos = res.data?.data || { unidades: [], categorias: [] };
      cacheData = data;
      cacheExpiresAt = Date.now() + CACHE_TTL_MS;
      return data;
    })
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export function limpiarCacheCatalogosAlmacen(): void {
  cacheData = null;
  cacheExpiresAt = 0;
}
