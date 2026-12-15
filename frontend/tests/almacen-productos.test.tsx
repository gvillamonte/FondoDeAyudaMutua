import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProductoForm from '../src/components/almacen/ProductoForm';
import { AlmacenCatalogos } from '../src/types/almacen';

const catalogosMock: AlmacenCatalogos = {
  categorias: [
    { id: 1, codigo: 'UTILES', nombre: 'Útiles de Oficina', descripcion: null },
    { id: 2, codigo: 'PAPELERIA', nombre: 'Papelería', descripcion: null },
  ],
  unidades: [
    { id: 1, codigoSunat: 'NIU', nombre: 'UNIDAD (BIENES)', abreviatura: 'UND', permiteDecimales: false, familia: 'CONTEO', nivelJerarquia: 1, esUnidadMinima: true },
    { id: 2, codigoSunat: 'PK', nombre: 'PAQUETE', abreviatura: 'PAQ', permiteDecimales: false, familia: 'CONTEO', nivelJerarquia: 2, esUnidadMinima: false },
    { id: 3, codigoSunat: 'BX', nombre: 'CAJA', abreviatura: 'CAJ', permiteDecimales: false, familia: 'CONTEO', nivelJerarquia: 3, esUnidadMinima: false },
  ],
};

describe('ProductoForm (Regla Obligatoria: Solo Unidad Mínima Nivel 1 en Registro)', () => {
  it('muestra únicamente unidades mínimas (Nivel 1) y oculta Paquete/Caja al registrar un producto', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <ProductoForm
        modo="crear"
        catalogos={catalogosMock}
        guardando={false}
        errorApi={null}
        onSubmit={onSubmit}
        cancelHref="/dashboard/almacen/productos"
      />,
    );

    const selectUm = screen.getByLabelText(/Unidad de Medida Más Pequeña/i) as HTMLSelectElement;
    const optionTexts = Array.from(selectUm.options).map((o) => o.textContent || '');

    // Solo NIU (Nivel 1) debe aparecer; PK (Nivel 2) y BX (Nivel 3) NO deben permitirse
    expect(optionTexts.some((t) => t.includes('NIU'))).toBe(true);
    expect(optionTexts.some((t) => t.includes('PAQUETE'))).toBe(false);
    expect(optionTexts.some((t) => t.includes('CAJA'))).toBe(false);

    fireEvent.change(screen.getByLabelText(/Nombre del producto/i), {
      target: { value: 'Lapicero Tinta Gel Azul' },
    });
    fireEvent.change(screen.getByLabelText(/Stock mínimo/i), {
      target: { value: '24' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Registrar en Unidad Mínima/i }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'Lapicero Tinta Gel Azul',
        categoriaId: 1,
        unidadBaseId: 1,
        stockMinimo: 24,
      }),
    );
  });
});
