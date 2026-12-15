'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import api from '@/lib/api';
import { obtenerCatalogosAlmacen } from '@/lib/almacen-catalogos-cache';
import ProductoForm from '@/components/almacen/ProductoForm';
import { AlmacenCatalogos, ProductoDetalle, ProductoFormPayload } from '@/types/almacen';

export default function EditarProductoPage() {
  const params = useParams();
  const router = useRouter();
  const productoId = Number(params?.id);

  const [catalogos, setCatalogos] = useState<AlmacenCatalogos | null>(null);
  const [producto, setProducto] = useState<ProductoDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(productoId) || productoId <= 0) {
      setErrorApi('Identificador de producto inválido.');
      setLoading(false);
      return;
    }

    let mounted = true;
    Promise.all([
      obtenerCatalogosAlmacen(),
      api.get(`/almacen/productos/${productoId}`),
    ])
      .then(([catData, resProd]) => {
        if (!mounted) return;
        setCatalogos(catData);
        setProducto(resProd.data?.data || null);
      })
      .catch((err: any) => {
        if (mounted) {
          setErrorApi(err.response?.data?.message || 'No se pudo cargar el producto para edición.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [productoId]);

  const handleActualizar = async (payload: ProductoFormPayload) => {
    setGuardando(true);
    setErrorApi(null);
    try {
      await api.put(`/almacen/productos/${productoId}`, payload);
      router.push(`/dashboard/almacen/productos/${productoId}?actualizado=1`);
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'Error al actualizar el producto.');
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
            <Link href={`/dashboard/almacen/productos/${productoId}`} className="hover:text-primary">
              {producto?.codigo || `#${productoId}`}
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Editar</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">
            Editar Producto {producto ? `— ${producto.codigo}` : ''}
          </h1>
        </div>

        <Link href={`/dashboard/almacen/productos/${productoId}`} className="btn-secondary text-sm">
          ← Volver al detalle
        </Link>
      </div>

      {loading ? (
        <div className="card text-sm text-text-sec py-10 text-center">
          Cargando información del producto...
        </div>
      ) : producto && !producto.activo ? (
        <div className="card space-y-3">
          <p className="text-sm text-error font-medium">
            Este producto se encuentra dado de baja y no puede editarse. Reactívelo desde su ficha de detalle si desea modificarlo.
          </p>
          <Link href={`/dashboard/almacen/productos/${productoId}`} className="btn-secondary inline-block text-sm">
            Ir a ficha de detalle
          </Link>
        </div>
      ) : catalogos && producto ? (
        <ProductoForm
          modo="editar"
          catalogos={catalogos}
          productoInicial={producto}
          guardando={guardando}
          errorApi={errorApi}
          onSubmit={handleActualizar}
          cancelHref={`/dashboard/almacen/productos/${productoId}`}
        />
      ) : (
        <div className="card text-sm text-error">
          {errorApi || 'Producto no encontrado.'}
        </div>
      )}
    </div>
  );
}
