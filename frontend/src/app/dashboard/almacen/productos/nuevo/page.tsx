'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { obtenerCatalogosAlmacen } from '@/lib/almacen-catalogos-cache';
import ProductoForm from '@/components/almacen/ProductoForm';
import { AlmacenCatalogos, ProductoFormPayload } from '@/types/almacen';

export default function NuevoProductoPage() {
  const router = useRouter();
  const [catalogos, setCatalogos] = useState<AlmacenCatalogos | null>(null);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    obtenerCatalogosAlmacen()
      .then((data) => {
        if (mounted) setCatalogos(data);
      })
      .catch((err: any) => {
        if (mounted) {
          setErrorApi(err.response?.data?.message || 'No se pudieron cargar los catálogos SUNAT.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleCrear = async (payload: ProductoFormPayload) => {
    setGuardando(true);
    setErrorApi(null);
    try {
      const res = await api.post('/almacen/productos', payload);
      const nuevoId = res.data?.data?.id;
      if (nuevoId) {
        router.push(`/dashboard/almacen/productos/${nuevoId}?creado=1`);
      } else {
        router.push('/dashboard/almacen/productos');
      }
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'Error al registrar el producto.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <Link href="/dashboard/almacen/productos" className="hover:text-primary">
              Productos
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Nuevo Producto</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Registrar Nuevo Producto</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Complete los datos maestros y defina las unidades de medida SUNAT con sus factores de conversión.
          </p>
        </div>

        <Link href="/dashboard/almacen/productos" className="btn-secondary text-sm">
          ← Volver al listado
        </Link>
      </div>

      {loading ? (
        <div className="card text-sm text-text-sec py-10 text-center">
          Cargando catálogo de unidades SUNAT...
        </div>
      ) : catalogos ? (
        <ProductoForm
          modo="crear"
          catalogos={catalogos}
          guardando={guardando}
          errorApi={errorApi}
          onSubmit={handleCrear}
          cancelHref="/dashboard/almacen/productos"
        />
      ) : (
        <div className="card text-sm text-error">
          {errorApi || 'No se pudo inicializar el formulario.'}
        </div>
      )}
    </div>
  );
}
