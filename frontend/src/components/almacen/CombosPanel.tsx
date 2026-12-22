'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '@/lib/api';
import {
  AlmacenCategoria,
  AlmacenUbicacion,
  ComboAlmacenItem,
  ProductoListItem,
} from '@/types/almacen';

interface CombosPanelProps {
  puedeEscribir: boolean;
  categorias: AlmacenCategoria[];
  abrirNuevoTrigger?: number;
}

interface ComponenteFormRow {
  productoId: number;
  cantidad: string;
}

export default function CombosPanel({
  puedeEscribir,
  categorias,
  abrirNuevoTrigger = 0,
}: CombosPanelProps) {
  const [combos, setCombos] = useState<ComboAlmacenItem[]>([]);
  const [almacenes, setAlmacenes] = useState<AlmacenUbicacion[]>([]);
  const [productosActivos, setProductosActivos] = useState<ProductoListItem[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  // Filtros
  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState<'ACTIVO' | 'INACTIVO' | 'TODOS'>('ACTIVO');
  const [almacenVistaId, setAlmacenVistaId] = useState<number>(0);

  // Formulario inline Crear / Editar Combo
  const [mostrarForm, setMostrarForm] = useState(false);
  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [categoriaId, setCategoriaId] = useState<string>('');
  const [precioCompraManual, setPrecioCompraManual] = useState<string>('');
  const [precioVentaManual, setPrecioVentaManual] = useState<string>('');
  const [imagenBase64, setImagenBase64] = useState<string | null>(null);
  const [componentes, setComponentes] = useState<ComponenteFormRow[]>([]);
  const [almacenIdsCombo, setAlmacenIdsCombo] = useState<number[]>([]);
  const [guardando, setGuardando] = useState(false);

  // Panel inline de desactivación
  const [desactivandoId, setDesactivandoId] = useState<number | null>(null);
  const [motivoBaja, setMotivoBaja] = useState('');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.get('/almacen/mermas/catalogos'),
      api.get('/almacen/productos', { params: { estado: 'ACTIVO', page: 1, limit: 100 } }),
      api.get('/almacen/stock'),
    ])
      .then(([resCat, resProd, resStk]) => {
        if (!mounted) return;
        const alms: AlmacenUbicacion[] = resCat.data?.data?.almacenes || [];
        const prods: ProductoListItem[] = resProd.data?.data?.items || [];
        const stks: any[] = resStk.data?.data || [];
        setAlmacenes(alms);
        setProductosActivos(prods);
        const map: Record<string, number> = {};
        for (const s of stks) {
          map[`${s.almacenId}:${s.productoId}`] = Number(s.stockActual || 0);
        }
        setStockMap(map);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const cargarCombos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = { estado };
      if (search.trim()) params.search = search.trim();
      if (almacenVistaId) params.almacenId = almacenVistaId;
      const res = await api.get('/almacen/combos', { params });
      setCombos(res.data?.data || []);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar el listado de combos.');
    } finally {
      setLoading(false);
    }
  }, [estado, search, almacenVistaId]);

  useEffect(() => {
    const t = setTimeout(() => {
      cargarCombos();
    }, 250);
    return () => clearTimeout(t);
  }, [cargarCombos]);

  const abrirCrear = useCallback(() => {
    setEditandoId(null);
    setNombre('');
    setDescripcion('');
    setCategoriaId('');
    setPrecioCompraManual('');
    setPrecioVentaManual('');
    setImagenBase64(null);
    setAlmacenIdsCombo([]);
    setComponentes(
      productosActivos[0] ? [{ productoId: productosActivos[0].id, cantidad: '1' }] : [],
    );
    setMostrarForm(true);
    setError(null);
    setExito(null);
  }, [productosActivos]);

  useEffect(() => {
    if (abrirNuevoTrigger > 0 && puedeEscribir) {
      abrirCrear();
    }
  }, [abrirNuevoTrigger, puedeEscribir, abrirCrear]);

  const abrirEditar = (c: ComboAlmacenItem) => {
    setEditandoId(c.id);
    setNombre(c.nombre);
    setDescripcion(c.descripcion || '');
    setCategoriaId(c.categoriaId ? String(c.categoriaId) : '');
    setPrecioCompraManual(c.precioCompraManual !== null ? String(c.precioCompraManual) : '');
    setPrecioVentaManual(c.precioVentaManual !== null ? String(c.precioVentaManual) : '');
    setImagenBase64(c.imagenBase64 || null);
    setAlmacenIdsCombo(
      almacenes
        .filter((a) => c.componentes.length > 0 && c.componentes.every((comp) => comp.stockPorAlmacen?.[a.id] !== undefined))
        .map((a) => a.id),
    );
    setComponentes(
      c.componentes.map((comp) => ({
        productoId: comp.productoId,
        cantidad: String(comp.cantidad),
      })),
    );
    setMostrarForm(true);
    setError(null);
    setExito(null);
  };

  const handleSeleccionarImagen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Formato de imagen no válido. Use PNG, JPG, WEBP o GIF.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('La imagen del combo no debe superar los 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImagenBase64(reader.result);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const agregarComponente = () => {
    const usados = new Set(componentes.map((c) => c.productoId));
    const siguiente = productosActivos.find((p) => !usados.has(p.id)) || productosActivos[0];
    if (!siguiente) return;
    setComponentes((prev) => [...prev, { productoId: siguiente.id, cantidad: '1' }]);
  };

  const stockCalculadoPreview = useMemo(() => {
    if (!almacenVistaId || componentes.length === 0) return 0;
    let min = Number.POSITIVE_INFINITY;
    for (const c of componentes) {
      const cant = Number(c.cantidad);
      if (!Number.isFinite(cant) || cant <= 0) return 0;
      const stk = stockMap[`${almacenVistaId}:${c.productoId}`] ?? 0;
      const posibles = Math.floor(stk / cant);
      if (posibles < min) min = posibles;
    }
    return Number.isFinite(min) ? Math.max(0, min) : 0;
  }, [almacenVistaId, componentes, stockMap]);

  const handleGuardarCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setExito(null);

    if (nombre.trim().length < 2) {
      setError('Ingrese un nombre válido para el combo (mínimo 2 caracteres).');
      return;
    }
    if (componentes.length === 0) {
      setError('Debe asociar al menos un producto componente al combo.');
      return;
    }

    const idsVistos = new Set<number>();
    const compPayload: { productoId: number; cantidad: number }[] = [];
    for (let i = 0; i < componentes.length; i++) {
      const row = componentes[i];
      const cant = Number(row.cantidad);
      if (!row.productoId) {
        setError(`Componente #${i + 1}: seleccione un producto.`);
        return;
      }
      if (idsVistos.has(row.productoId)) {
        setError('No repita el mismo producto dentro del combo; ajuste su cantidad en una sola línea.');
        return;
      }
      if (!Number.isFinite(cant) || cant <= 0) {
        setError(`Componente #${i + 1}: la cantidad requerida debe ser mayor a cero.`);
        return;
      }
      idsVistos.add(row.productoId);
      compPayload.push({ productoId: row.productoId, cantidad: cant });
    }

    setGuardando(true);
    try {
      const payload = {
        nombre: nombre.trim(),
        descripcion: descripcion.trim() || undefined,
        categoriaId: categoriaId ? Number(categoriaId) : undefined,
        precioCompraManual: precioCompraManual.trim() !== '' ? Number(precioCompraManual) : undefined,
        precioVentaManual: precioVentaManual.trim() !== '' ? Number(precioVentaManual) : undefined,
        imagenBase64: imagenBase64 || null,
        componentes: compPayload,
        almacenIds: almacenIdsCombo.length > 0 ? almacenIdsCombo : undefined,
      };

      if (editandoId) {
        await api.put(`/almacen/combos/${editandoId}`, payload);
        setExito('Combo actualizado correctamente.');
      } else {
        const res = await api.post('/almacen/combos', payload);
        setExito(`Combo ${res.data?.data?.codigo || ''} creado correctamente.`);
      }

      setMostrarForm(false);
      setEditandoId(null);
      await cargarCombos();
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo guardar el combo.');
    } finally {
      setGuardando(false);
    }
  };

  const handleCambiarEstado = async (combo: ComboAlmacenItem, activar: boolean) => {
    if (!activar && motivoBaja.trim().length < 3) {
      setError('Ingrese el motivo de desactivación (mínimo 3 caracteres).');
      return;
    }
    setError(null);
    setExito(null);
    try {
      await api.patch(`/almacen/combos/${combo.id}/estado`, {
        activo: activar,
        motivoBaja: activar ? undefined : motivoBaja.trim(),
      });
      setDesactivandoId(null);
      setMotivoBaja('');
      setExito(activar ? `Combo ${combo.codigo} reactivado.` : `Combo ${combo.codigo} desactivado.`);
      await cargarCombos();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al cambiar el estado del combo.');
    }
  };

  const almacenActualNombre =
    almacenes.find((a) => a.id === almacenVistaId)?.nombre || 'Almacén seleccionado';

  return (
    <div className="space-y-5">
      {exito && (
        <div className="p-3.5 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800 font-medium">
          {exito}
        </div>
      )}
      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {/* Formulario inline Crear / Editar Combo */}
      {mostrarForm && puedeEscribir && (
        <form onSubmit={handleGuardarCombo} className="card border-primary/30 space-y-4">
          <div className="flex items-center justify-between border-b border-border-main pb-2">
            <div>
              <h2 className="text-base font-bold text-text-main">
                {editandoId ? 'Editar Combo (Kit)' : 'Crear Nuevo Combo (Kit / Paquete)'}
              </h2>
              <p className="text-xs text-text-sec">
                Agrupe productos existentes del inventario y defina la cantidad requerida de cada uno. El stock se calculará automáticamente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMostrarForm(false)}
              className="text-xs font-semibold text-text-sec hover:text-text-main"
            >
              Cerrar ✕
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5">
              <label className="label-field text-xs">
                Nombre del Combo <span className="text-error">*</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej: Combo 1 — Distintivo 2026"
                className="input-field text-sm"
              />
            </div>

            <div className="md:col-span-3">
              <label className="label-field text-xs">Categoría (Opcional)</label>
              <select
                value={categoriaId}
                onChange={(e) => setCategoriaId(e.target.value)}
                className="input-field bg-white text-sm"
              >
                <option value="">Sin categoría</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="label-field text-xs">Costo Manual (S/)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={precioCompraManual}
                onChange={(e) => setPrecioCompraManual(e.target.value)}
                placeholder="Auto"
                className="input-field text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="label-field text-xs">Precio Manual (S/)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={precioVentaManual}
                onChange={(e) => setPrecioVentaManual(e.target.value)}
                placeholder="Auto"
                className="input-field text-sm"
              />
            </div>

            <div className="md:col-span-12">
              <label className="label-field text-xs">Descripción (Opcional)</label>
              <input
                type="text"
                maxLength={1000}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Ej: Paquete oficial para colegiados ordinarios y vitalicios..."
                className="input-field text-sm"
              />
            </div>

            <div className="md:col-span-12">
              <label htmlFor="combo-imagen-input" className="label-field text-xs">
                Imagen referencial del Combo (Opcional — PNG, JPG, WEBP máx. 2 MB)
              </label>
              <div className="flex flex-wrap items-center gap-4 mt-1">
                {imagenBase64 ? (
                  <div className="relative w-20 h-20 rounded-lg border border-border-main bg-white overflow-hidden flex-shrink-0">
                    <img
                      src={imagenBase64}
                      alt="Vista previa del combo"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-20 h-20 rounded-lg border border-dashed border-border-main bg-bg-layout flex items-center justify-center text-[11px] text-text-sec text-center px-1 flex-shrink-0">
                    Sin imagen
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="combo-imagen-input"
                    className="btn-secondary py-1.5 px-3 text-xs cursor-pointer"
                  >
                    {imagenBase64 ? 'Cambiar imagen' : 'Subir imagen'}
                  </label>
                  <input
                    id="combo-imagen-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleSeleccionarImagen}
                    className="hidden"
                  />
                  {imagenBase64 && (
                    <button
                      type="button"
                      onClick={() => setImagenBase64(null)}
                      className="text-xs font-semibold text-error hover:underline px-2 py-1"
                    >
                      Quitar imagen
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Asignación manual a Almacenes (Kardex) */}
          {almacenes.length > 0 && (
            <div className="p-3 rounded-lg border border-border-main bg-bg-layout space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-text-main uppercase">
                  Asignar manualmente a Almacenes (Kardex)
                </span>
                <span className="text-[11px] text-text-sec">
                  Opcional: marque los almacenes donde se gestionarán los componentes de este combo
                </span>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {almacenes.map((alm) => {
                  const checked = almacenIdsCombo.includes(alm.id);
                  return (
                    <label
                      key={alm.id}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded border border-border-main bg-white text-xs cursor-pointer hover:border-primary"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setAlmacenIdsCombo((prev) => Array.from(new Set([...prev, alm.id])));
                          } else {
                            setAlmacenIdsCombo((prev) => prev.filter((id) => id !== alm.id));
                          }
                        }}
                        className="rounded border-border-main text-primary focus:ring-primary"
                      />
                      <span className="font-medium text-text-main">
                        {alm.nombre} ({alm.codigo})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Productos Componentes */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-text-main uppercase">
                Productos que componen el Combo <span className="text-error">*</span>
              </label>
              <button
                type="button"
                onClick={agregarComponente}
                className="btn-secondary py-1 px-2.5 text-xs"
              >
                + Agregar Producto
              </button>
            </div>

            <div className="space-y-2">
              {componentes.map((comp, idx) => {
                const prod = productosActivos.find((p) => p.id === comp.productoId);
                const stkAlm = almacenVistaId
                  ? stockMap[`${almacenVistaId}:${comp.productoId}`] ?? 0
                  : 0;
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-2.5 rounded-lg bg-bg-layout border border-border-main"
                  >
                    <div className="md:col-span-6">
                      <select
                        value={comp.productoId}
                        onChange={(e) =>
                          setComponentes((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, productoId: Number(e.target.value) } : r,
                            ),
                          )
                        }
                        className="input-field bg-white text-sm"
                        required
                      >
                        {productosActivos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.codigo} — {p.nombre} ({p.unidadBaseAbreviatura})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <input
                        type="number"
                        min="0.0001"
                        step="any"
                        value={comp.cantidad}
                        onChange={(e) =>
                          setComponentes((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, cantidad: e.target.value } : r)),
                          )
                        }
                        className="input-field bg-white text-sm font-mono"
                        placeholder="Cant."
                        required
                      />
                    </div>
                    <div className="md:col-span-3 text-xs text-text-sec">
                      Stock ({almacenActualNombre.split(' ')[0]}):{' '}
                      <strong className={stkAlm > 0 ? 'text-success font-mono' : 'text-error font-mono'}>
                        {stkAlm} {prod?.unidadBaseAbreviatura || 'UND'}
                      </strong>
                    </div>
                    <div className="md:col-span-1 text-right">
                      {componentes.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setComponentes((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-xs font-semibold text-error hover:underline"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-border-main flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                Stock disponible calculado del Combo en <strong>{almacenActualNombre}</strong>:{' '}
                <strong
                  className={`font-mono text-sm ${
                    stockCalculadoPreview > 0 ? 'text-success' : 'text-error'
                  }`}
                >
                  {stockCalculadoPreview} combo(s)
                </strong>
              </span>
              <span className="text-text-sec">
                Regla: mínimo de (stock componente ÷ cantidad requerida)
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border-main">
            <button
              type="button"
              onClick={() => setMostrarForm(false)}
              className="btn-secondary text-sm"
            >
              Cancelar
            </button>
            <button type="submit" disabled={guardando} className="btn-primary text-sm">
              {guardando ? 'Guardando...' : editandoId ? 'Guardar Cambios' : 'Crear Combo'}
            </button>
          </div>
        </form>
      )}

      {/* Filtros de lista de Combos */}
      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="label-field text-xs">Buscar Combo o Producto componente</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ej: COMBO-000001, Combo 1, Morral..."
              className="input-field text-sm"
            />
          </div>
          <div className="md:col-span-4">
            <label className="label-field text-xs">Filtrar y calcular stock por Almacén</label>
            <select
              value={almacenVistaId}
              onChange={(e) => setAlmacenVistaId(Number(e.target.value))}
              className="input-field bg-white text-sm"
            >
              <option value={0}>Todos los almacenes</option>
              {almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} — {a.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="label-field text-xs">Estado</label>
            <select
              value={estado}
              onChange={(e) => setEstado(e.target.value as any)}
              className="input-field bg-white text-sm"
            >
              <option value="ACTIVO">Activos</option>
              <option value="INACTIVO">Inactivos</option>
              <option value="TODOS">Todos</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tabla de Combos */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="table-header border-b border-border-main text-xs">
                <th className="py-3 px-4">Código / Combo</th>
                <th className="py-3 px-4">Componentes Incluidos</th>
                <th className="py-3 px-4 text-center">Stock en Almacén</th>
                <th className="py-3 px-4 text-right">Costo / Precio Ref.</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    Cargando combos...
                  </td>
                </tr>
              ) : combos.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    No existen combos registrados. Usa &quot;+ Nuevo Combo&quot; para crear un paquete de productos.
                  </td>
                </tr>
              ) : (
                combos.map((c) => {
                  const sinControlStock = !c.requiereControlStock && !c.tieneComponenteInactivo;
                  const stkAlmacen =
                    almacenVistaId ? (c.stockPorAlmacen?.[almacenVistaId] ?? 0) : c.stockTotalDisponible;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4">
                        <div className="flex items-start gap-3">
                          {c.imagenBase64 && (
                            <img
                              src={c.imagenBase64}
                              alt={c.nombre}
                              className="w-12 h-12 rounded border border-border-main bg-white object-cover flex-shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-[#8f0404] text-white text-[10px] font-bold uppercase tracking-wider">
                                COMBO
                              </span>
                              <span className="font-mono font-bold text-text-main text-xs">
                                {c.codigo}
                              </span>
                            </div>
                            <div className="font-semibold text-text-main mt-1">{c.nombre}</div>
                            {c.descripcion && (
                              <div className="text-xs text-text-sec mt-0.5 max-w-xs">{c.descripcion}</div>
                            )}
                          </div>
                        </div>
                        {c.alertaComponentes && (
                          <div className="mt-1.5 text-[11px] font-semibold text-error bg-red-50 border border-red-200 rounded px-2 py-1">
                            ⚠ {c.alertaComponentes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <ul className="space-y-1 text-xs">
                          {c.componentes.map((comp) => {
                            const compStk = almacenVistaId
                              ? (comp.stockPorAlmacen?.[almacenVistaId] ?? 0)
                              : comp.stockTotal;
                            const falta =
                              !comp.productoActivo || (comp.usaStock && compStk < comp.cantidad);
                            return (
                              <li key={comp.id} className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-primary">
                                  {comp.cantidad}×
                                </span>
                                <span
                                  className={
                                    comp.productoActivo
                                      ? 'font-medium text-text-main'
                                      : 'line-through text-error'
                                  }
                                >
                                  {comp.productoNombre}
                                </span>
                                <span
                                  className={`font-mono text-[11px] ${
                                    falta ? 'text-error font-semibold' : 'text-text-sec'
                                  }`}
                                >
                                  {comp.usaStock
                                    ? `(stock: ${compStk} ${comp.unidadBaseAbreviatura})`
                                    : '(sin control de stock)'}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {sinControlStock ? (
                          <div>
                            <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-300">
                              Sin control de stock
                            </span>
                            <div className="text-[11px] text-text-sec mt-1">Siempre disponible</div>
                          </div>
                        ) : (
                          <>
                            <div
                              className={`font-mono text-base font-bold ${
                                (stkAlmacen ?? 0) > 0 ? 'text-success' : 'text-error'
                              }`}
                            >
                              {stkAlmacen ?? 0}
                            </div>
                            <div className="text-[11px] text-text-sec">
                              Total sedes:{' '}
                              <strong className="font-mono">{c.stockTotalDisponible ?? 0}</strong>
                            </div>
                          </>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap text-xs font-mono">
                        <div>
                          Costo: <strong>S/ {c.costoEfectivo.toFixed(2)}</strong>
                          {c.precioCompraManual !== null ? ' (M)' : ' (A)'}
                        </div>
                        <div className="text-text-sec">
                          Precio: S/ {c.precioEfectivo.toFixed(2)}
                          {c.precioVentaManual !== null ? ' (M)' : ' (A)'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span className={c.activo ? 'badge-approved' : 'badge-rejected'}>
                          {c.activo ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {puedeEscribir && (
                          <div className="inline-flex flex-col items-end gap-1.5">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => abrirEditar(c)}
                                className="btn-secondary py-1 px-2.5 text-xs"
                              >
                                Editar
                              </button>
                              {c.activo ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDesactivandoId(desactivandoId === c.id ? null : c.id);
                                    setMotivoBaja('');
                                  }}
                                  className="text-xs font-semibold text-error hover:underline"
                                >
                                  Desactivar
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleCambiarEstado(c, true)}
                                  className="text-xs font-semibold text-success hover:underline"
                                >
                                  Reactivar
                                </button>
                              )}
                            </div>
                            {desactivandoId === c.id && (
                              <div className="p-2 rounded border border-red-200 bg-red-50 space-y-1.5 w-56 text-left">
                                <input
                                  type="text"
                                  value={motivoBaja}
                                  onChange={(e) => setMotivoBaja(e.target.value)}
                                  placeholder="Motivo desactivación..."
                                  className="input-field bg-white text-xs py-1"
                                />
                                <div className="flex justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setDesactivandoId(null)}
                                    className="btn-secondary py-0.5 px-2 text-[11px]"
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCambiarEstado(c, false)}
                                    className="btn-danger py-0.5 px-2 text-[11px]"
                                  >
                                    Confirmar
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
