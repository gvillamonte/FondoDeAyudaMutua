describe('Almacén — Catálogo 03 SUNAT (68), Consistencia en Unidad Base, Anti-Duplicados y Salida Multi-Unidad', () => {
  const apiUrl = 'http://localhost:3001/api';
  let token = '';
  let productoIdCreado: number | null = null;
  let catalogos: {
    unidades: Array<{
      id: number;
      codigoSunat: string;
      nombre: string;
      abreviatura: string;
      familia: string;
      nivelJerarquia: number;
      esUnidadMinima: boolean;
    }>;
    categorias: Array<{ id: number; codigo: string; nombre: string }>;
  };

  const buscarUnidad = (codigoSunat: string) => {
    const um = catalogos.unidades.find((u) => u.codigoSunat === codigoSunat);
    expect(um, `Unidad SUNAT ${codigoSunat} debe existir en Catálogo 03`).to.exist;
    return um!;
  };

  before(() => {
    cy.loginApi();
    cy.window().then((win) => {
      token = win.localStorage.getItem('accessToken') || '';
      expect(token, 'Token JWT activo').to.not.be.empty;

      cy.request({
        method: 'GET',
        url: `${apiUrl}/almacen/catalogos`,
        headers: { Authorization: `Bearer ${token}` },
      }).then((res) => {
        expect(res.status).to.eq(200);
        catalogos = res.body.data;
        // Validar Catálogo 03 SUNAT completo: exactamente 68 códigos oficiales
        expect(catalogos.unidades.length, 'Catálogo 03 SUNAT debe tener 68 códigos oficiales').to.eq(68);
        for (const cod of ['NIU', 'ZZ', 'KGM', 'LTR', 'MTR', 'BX', 'PK', 'CT', 'MLL', 'PF', 'RM', 'KWH', 'HUR']) {
          buscarUnidad(cod);
        }
      });
    });
  });

  beforeEach(() => {
    cy.loginApi();
  });

  after(() => {
    if (productoIdCreado && token) {
      cy.request({
        method: 'PATCH',
        url: `${apiUrl}/almacen/productos/${productoIdCreado}/baja`,
        headers: { Authorization: `Bearer ${token}` },
        body: {
          motivoBaja: 'Limpieza automática de producto temporal creado por prueba E2E Cypress',
        },
        failOnStatusCode: false,
      });
    }
  });

  it('1. Valida Catálogo 03 SUNAT (68 códigos) y bloquea registrar producto directamente en unidades mayores', () => {
    cy.visit('/dashboard/almacen/productos/nuevo');
    cy.contains('h1', 'Registrar Nuevo Producto').should('be.visible');
    cy.contains('68 códigos UN/ECE Rec. 20').should('be.visible');

    cy.get('#prod-um-base option').then(($opts) => {
      const textos = [...$opts].map((o) => o.textContent || '');
      expect(textos.some((t) => t.includes('NIU'))).to.eq(true);
      expect(textos.some((t) => t.includes('ZZ'))).to.eq(true);
      expect(textos.some((t) => t.includes('GRM'))).to.eq(true);
      expect(textos.some((t) => t.includes('MLT'))).to.eq(true);
      expect(textos.some((t) => t.includes('PK —'))).to.eq(false);
      expect(textos.some((t) => t.includes('BX —'))).to.eq(false);
      expect(textos.some((t) => t.includes('KGM —'))).to.eq(false);
    });

    const catId = catalogos.categorias[0].id;
    for (const codigo of ['PK', 'BX', 'KGM']) {
      const um = buscarUnidad(codigo);
      cy.request({
        method: 'POST',
        url: `${apiUrl}/almacen/productos`,
        headers: { Authorization: `Bearer ${token}` },
        failOnStatusCode: false,
        body: {
          nombre: `Producto Inválido ${codigo}`,
          categoriaId: catId,
          unidadBaseId: um.id,
          stockMinimo: 10,
        },
      }).then((res) => {
        expect(res.status, `Debe rechazar registro directo en ${codigo}`).to.eq(400);
        expect(String(res.body?.message || '')).to.match(/más pequeña|Nivel 1/i);
      });
    }
  });

  it('2. Valida cadena (Paquete=6, Caja=36), rechaza duplicados (409) e inconsistencias (35, edit 7), y permite SALIDA en cualquier unidad', () => {
    const nombreUnico = `Lapicero SUNAT68 E2E ${Date.now()}`;
    const umNiu = buscarUnidad('NIU');
    const umPk = buscarUnidad('PK');
    const umBx = buscarUnidad('BX');
    const umKgm = buscarUnidad('KGM');

    // 2A. Registrar en unidad base NIU
    cy.visit('/dashboard/almacen/productos/nuevo');
    cy.get('#prod-nombre').clear().type(nombreUnico);
    cy.get('#prod-um-base').select(String(umNiu.id));
    cy.get('#prod-stock-min').clear().type('18');
    cy.contains('button', /Registrar en Unidad Mínima/i).click();

    cy.url().should('match', /\/dashboard\/almacen\/productos\/\d+/);
    cy.url().then((url) => {
      const match = url.match(/\/productos\/(\d+)/);
      productoIdCreado = match ? Number(match[1]) : null;
      expect(productoIdCreado).to.be.a('number');

      cy.contains(nombreUnico).should('be.visible');

      // 2B. Verificar que en "Unidad Mayor" aparecen TODAS las 68 unidades de medida del Catálogo SUNAT
      cy.get('#conv-nueva-um option').should('have.length', 68);
      cy.get('#conv-nueva-um option').then(($opts) => {
        const textos = [...$opts].map((o) => o.textContent || '');
        expect(textos.some((t) => t.includes('PK — PAQUETE'))).to.eq(true);
        expect(textos.some((t) => t.includes('BX — CAJA'))).to.eq(true);
        expect(textos.some((t) => t.includes('KGM — KILOGRAMO'))).to.eq(true);
        expect(textos.some((t) => t.includes('LTR — LITRO'))).to.eq(true);
        expect(textos.some((t) => t.includes('MTR — METRO'))).to.eq(true);
      });

      // 2C. Registrar conversión: 1 PAQUETE = 6 UNIDADES (habilitando también salida/venta en paquete)
      cy.get('#conv-nueva-um').select(String(umPk.id));
      cy.get('#conv-nueva-cant').clear().type('6');
      cy.contains('✓ Consistente: 1 PAQ = 6 UND.').should('be.visible');
      cy.contains('label', 'Predeterminada de salida / venta').find('input').check();
      cy.contains('button', /Guardar Conversión/i).click();

      cy.contains('1 PAQ = 6 UND').should('be.visible');
      cy.contains('tr', 'PAQUETE').should('contain', 'Salida / Venta');

      // 2D. Restricción de NO DUPLICADOS: intentar registrar PK nuevamente -> HTTP 409 Conflict
      cy.request({
        method: 'POST',
        url: `${apiUrl}/almacen/productos/${productoIdCreado}/conversiones`,
        headers: { Authorization: `Bearer ${token}` },
        failOnStatusCode: false,
        body: { unidadMedidaId: umPk.id, equivalenciaUnidadBase: 12 },
      }).then((res) => {
        expect(res.status, 'Debe rechazar unidad duplicada con 409 Conflict').to.eq(409);
        expect(String(res.body?.message || '')).to.match(/ya está registrada|repetir unidades/i);
      });

      // 2E. Rechazar orden NO ascendente (equivalencia <= anterior: 4 <= 6) e inconsistente (35 no divisible entre 6)
      cy.request({
        method: 'POST',
        url: `${apiUrl}/almacen/productos/${productoIdCreado}/conversiones`,
        headers: { Authorization: `Bearer ${token}` },
        failOnStatusCode: false,
        body: { unidadMedidaId: umBx.id, equivalenciaUnidadBase: 4 },
      }).then((res) => {
        expect(res.status, 'Debe rechazar equivalencia no ascendente (4 <= 6)').to.eq(400);
        expect(String(res.body?.message || '')).to.match(/estrictamente mayor/i);
      });

      cy.get('#conv-nueva-um').select(String(umBx.id));
      cy.get('#conv-nueva-cant').clear().type('35');
      cy.contains('button', /Guardar Conversión/i).click();
      cy.contains('[role="alert"]', /Inconsistencia matemática|múltiplo entero exacto/i).should('be.visible');

      // 2F. Registrar siguiente conversión ascendente: 1 CAJA = 36 UNIDADES (6 PAQ × 6 UND)
      cy.get('#conv-nueva-cant').clear().type('36');
      cy.contains('✓ Consistente: 1 CAJ = 36 UND').should('be.visible');
      cy.contains('button', /Guardar Conversión/i).click();

      cy.contains('1 CAJ = 36 UND').should('be.visible');
      cy.contains('6 PAQ × 6 UND').should('be.visible');

      // 2F-bis. Rechazar jerarquía descendente en misma familia (intentar agregar BOLSA nivel 2 después de CAJA nivel 3)
      const umBg = buscarUnidad('BG');
      cy.request({
        method: 'POST',
        url: `${apiUrl}/almacen/productos/${productoIdCreado}/conversiones`,
        headers: { Authorization: `Bearer ${token}` },
        failOnStatusCode: false,
        body: { unidadMedidaId: umBg.id, equivalenciaUnidadBase: 72 },
      }).then((res) => {
        expect(res.status, 'Debe rechazar unidad de menor jerarquía en misma familia').to.eq(400);
        expect(String(res.body?.message || '')).to.match(/Orden no ascendente/i);
      });

      // 2G. Edición inconsistente de Nivel 2 (6 -> 7 con Caja=36) -> Rechazada; 6 -> 9 -> Aceptada (4 PAQ × 9 UND)
      cy.contains('tr', 'PAQUETE').within(() => {
        cy.contains('button', 'Editar').click();
        cy.get('input[type="number"]').first().clear().type('7');
        cy.contains('button', 'Guardar').click();
      });
      cy.contains('[role="alert"]', /rompe la consistencia/i).should('be.visible');

      cy.contains('tr', 'PAQUETE').within(() => {
        cy.get('input[type="number"]').first().clear().type('9');
        cy.contains('button', 'Guardar').click();
      });
      cy.contains('1 PAQ = 9 UND').should('be.visible');
      cy.contains('4 PAQ × 9 UND').should('be.visible');

      // 2H. Simulador de SALIDA en unidad mayor (2 CAJ -> descuento automático de -72 UND en stock base)
      cy.get('#mov-tipo').select('SALIDA');
      cy.get('#mov-cant').clear().type('2');
      cy.get('#mov-unidad').select(String(umBx.id));
      cy.contains('button', 'Calcular Stock').click();
      cy.contains('Descuento automático de stock:').parent().should('contain', '-72 UND');

      // 2I. Simulador de SALIDA en Paquete (2 PAQ -> descuento automático de -18 UND en stock base)
      cy.get('#mov-unidad').select(String(umPk.id));
      cy.contains('button', 'Calcular Stock').click();
      cy.contains('Descuento automático de stock:').parent().should('contain', '-18 UND');
    });
  });
});
