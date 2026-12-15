/**
 * Almacenamiento local persistente en navegador (IndexedDB) para el módulo de Distintivo:
 * 1) borrador_actual: guarda por partes el avance del colegiado en atención (sobrevive recargas/cortes).
 * 2) cola_pendientes: guarda entregas completas cuando se pierde internet/conexión al servidor
 *    para regularizarlas y sincronizarlas posteriormente (p.ej. en la noche).
 */

const DB_NAME = 'cip_distintivo_offline_db';
const DB_VERSION = 1;
const STORE_BORRADOR = 'borrador_actual';
const STORE_COLA = 'cola_pendientes';

export interface EntregaOfflinePendiente {
  id: string;
  createdAt: string;
  cip: string;
  dni: string;
  nombreCompleto: string;
  numeroVale: string;
  numeroPadron?: string | null;
  tipoEntrega: 'TITULAR' | 'TERCERO';
  resumenProducto: string;
  payload: Record<string, any>;
  intentos: number;
  ultimoError?: string | null;
}

export interface BorradorEntregaDistintivo {
  updatedAt: string;
  termino: string;
  validacion: any;
  waCelularCustom: string;
  tipoEntrega: 'TITULAR' | 'TERCERO';
  terceroDni: string;
  terceroNombre: string;
  terceroCelular: string;
  terceroParentesco: string;
  autorizacionTercero: any;
  otpVerificado: boolean;
  docsRemotosTercero: any;
  huella: any;
  modoFirma: 'DIGITAL' | 'FISICA';
  firmaBase64: string | null;
  firmaRemota: any;
  historialFirmasRecibidas: { firmaRemotaId: number; firmaBase64: string }[];
  cartaPoderDoc: { nombre: string; dataUri: string } | null;
  dniColegiadoDoc: { nombre: string; dataUri: string } | null;
  dniTerceroDoc: { nombre: string; dataUri: string } | null;
  modoEntrega: 'combo' | 'productos';
  comboSeleccionadoId: number | null;
  comboCantidad: number;
  comboCodigosRef: Record<number, string>;
  productosSeleccionados: any[];
  almacenId: number | '';
  localId: number | '';
  descontarStock: boolean;
  numeroVale: string;
  numeroPadron: string;
  observaciones: string;
}

function abrirDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB no disponible en este navegador.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BORRADOR)) {
        db.createObjectStore(STORE_BORRADOR);
      }
      if (!db.objectStoreNames.contains(STORE_COLA)) {
        db.createObjectStore(STORE_COLA, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('No se pudo abrir IndexedDB.'));
  });
}

export async function guardarBorradorLocal(borrador: BorradorEntregaDistintivo): Promise<void> {
  try {
    const db = await abrirDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BORRADOR, 'readwrite');
      tx.objectStore(STORE_BORRADOR).put(borrador, 'activo');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Silencioso si IndexedDB está restringido
  }
}

export async function obtenerBorradorLocal(): Promise<BorradorEntregaDistintivo | null> {
  try {
    const db = await abrirDb();
    const res = await new Promise<BorradorEntregaDistintivo | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BORRADOR, 'readonly');
      const req = tx.objectStore(STORE_BORRADOR).get('activo');
      req.onsuccess = () => resolve((req.result as BorradorEntregaDistintivo) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function limpiarBorradorLocal(): Promise<void> {
  try {
    const db = await abrirDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BORRADOR, 'readwrite');
      tx.objectStore(STORE_BORRADOR).delete('activo');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Silencioso
  }
}

export async function encolarEntregaOffline(
  item: Omit<EntregaOfflinePendiente, 'id' | 'createdAt' | 'intentos' | 'ultimoError'>,
): Promise<EntregaOfflinePendiente> {
  const nuevo: EntregaOfflinePendiente = {
    ...item,
    id: `OFF-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    createdAt: new Date().toISOString(),
    intentos: 0,
    ultimoError: null,
  };
  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, 'readwrite');
    tx.objectStore(STORE_COLA).put(nuevo);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return nuevo;
}

export async function listarColaOffline(): Promise<EntregaOfflinePendiente[]> {
  try {
    const db = await abrirDb();
    const list = await new Promise<EntregaOfflinePendiente[]>((resolve, reject) => {
      const tx = db.transaction(STORE_COLA, 'readonly');
      const req = tx.objectStore(STORE_COLA).getAll();
      req.onsuccess = () => resolve((req.result as EntregaOfflinePendiente[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function actualizarItemColaOffline(item: EntregaOfflinePendiente): Promise<void> {
  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, 'readwrite');
    tx.objectStore(STORE_COLA).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function eliminarItemColaOffline(id: string): Promise<void> {
  const db = await abrirDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_COLA, 'readwrite');
    tx.objectStore(STORE_COLA).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function esErrorDeRedOServidorCaido(err: any): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err?.response) return true;
  const code = String(err?.code || '').toUpperCase();
  if (code === 'ERR_NETWORK' || code === 'ECONNABORTED' || code === 'ETIMEDOUT') return true;
  const status = Number(err?.response?.status || 0);
  return status === 502 || status === 503 || status === 504;
}
