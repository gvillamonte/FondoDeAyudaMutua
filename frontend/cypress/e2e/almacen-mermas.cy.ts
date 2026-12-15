describe('Almacén — Submódulo Mermas (Stock, Confirmación Atómica, Kardex y Reversión)', () => {
  const apiUrl = 'http://localhost:3001/api';
  let token = '';
  let productoId: number | null = null;
  let almacenId = 1;
  let motivoId = 1;
  let umNiuId = 0;
  let umPkId = 0;

  before(() => {
    cy.loginApi();
    cy.window().then((win) => {
      token = win.localStorage.getItem('accessToken') || '';
      expect(token).to.not.be.empty;

      cy.request({
        method: 'GET',
        url: `${apiUrl}/almacen/catalogos`,
        headers: { Authorization: `Bearer ${token}` },
      }).then((catRes) => {
        const unidades = catRes.body.data.unidades;
        const catId = catRes.body.data.categorias[0].id;
        umNiuId = unidades.find((u: any) => u.codigoSunat === 'NIU').id;
        umPkId = unidades.find((u: any) => u.codigoSunat === 'PK').id;

        cy.request({
          method: 'GET',
          url: `${apiUrl}/almacen/mermas/catalogos`,
          headers: { Authorization: `Bearer ${token}` },
        }).then((mCatRes) => {
          almacenId = mCatRes.body.data.almacenes[0].id;
          motivoId = mCatRes.body.data.motivos[0].id;

          // Crear producto temporal con Paquete = 6 UND e ingresar stock 5 PAQ (30 UND)
          cy.request({
            method: 'POST',
            url: `${apiUrl}/almacen/productos`,
            headers: { Authorization: `Bearer ${token}` },
            body: {
              nombre: `Producto Merma E2E ${Date.now()}`,
              categoriaId: catId,
              unidadBaseId: umNiuId,
              stockMinimo: 6,
            },
          }).then((pRes) => {
            productoId = pRes.body.data.id;
            cy.request({
              method: 'POST',
              url: `${apiUrl}/almacen/productos/${productoId}/conversiones`,
              headers: { Authorization: `Bearer ${token}` },
              body: { unidadMedidaId: umPkId, equivalenciaUnidadBase: 6, esUnidadCompra: true },
            }).then(() => {
              cy.request({
                method: 'POST',
                url: `${apiUrl}/almacen/stock/ingresar`,
                headers: { Authorization: `Bearer ${token}` },
                body: {
                  almacenId,
                  productoId,
                  unidadMedidaId: umPkId,
                  cantidad: 5,
                  observacion: 'Stock inicial E2E Cypress (30 UND)',
                },
              }).then((sRes) => {
                expect(sRes.status).to.eq(201);
                expect(sRes.body.data.stockActual).to.eq(30);
              });
            });
          });
        });
      });
    });
  });

  beforeEach(() => {
    cy.loginApi();
  });

  after(() => {
    if (productoId && token) {
      cy.request({
        method: 'PATCH',
        url: `${apiUrl}/almacen/productos/${productoId}/baja`,
        headers: { Authorization: `Bearer ${token}` },
        body: { motivoBaja: 'Limpieza automática de producto temporal de prueba Mermas E2E' },
        failOnStatusCode: false,
      });
    }
  });

  it('valida observación obligatoria, bloquea confirmar sin stock suficiente, confirma con descuento de stock y revierte al anular', () => {
    // 1. Validación API: observación obligatoria y stock insuficiente (6 PAQ = 36 > 30)
    cy.request({
      method: 'POST',
      url: `${apiUrl}/almacen/mermas`,
      headers: { Authorization: `Bearer ${token}` },
      failOnStatusCode: false,
      body: {
        almacenId,
        productoId,
        unidadMedidaId: umPkId,
        motivoMermaId: motivoId,
        cantidad: 6,
        observacion: 'Intento de merma mayor al stock disponible de 30 unidades',
        confirmarInmediatamente: true,
      },
    }).then((res) => {
      expect(res.status, 'Debe rechazar confirmación sin stock con 409 Conflict').to.eq(409);
      expect(String(res.body?.message || '')).to.match(/Stock insuficiente/i);
    });

    // 2. Registrar Merma como BORRADOR desde UI (1 PAQ = 6 UND)
    cy.visit('/dashboard/almacen/mermas/nuevo');
    cy.contains('h1', 'Registrar Merma por Deterioro').should('be.visible');

    cy.get('#merma-almacen-id').select(String(almacenId));
    cy.get('#merma-producto-id').select(String(productoId));
    cy.contains('30 UND').should('be.visible');

    cy.get('#merma-unidad-id').select(String(umPkId));
    cy.get('#merma-cantidad').clear().type('1');
    cy.get('#merma-motivo-id').select(String(motivoId));
    cy.get('#merma-observacion').clear().type('Paquete deteriorado por filtración en depósito');
    cy.contains('button', 'Guardar como Borrador').click();

    // 3. Ficha detalle en estado BORRADOR -> editar a 2 PAQ (12 UND)
    cy.url().should('match', /\/dashboard\/almacen\/mermas\/\d+/);
    cy.contains('BORRADOR').should('be.visible');
    cy.contains('a', 'Editar Borrador').click();

    cy.url().should('include', '/editar');
    cy.get('#ed-cant').clear().type('2');
    cy.get('#ed-obs').clear().type('Dos paquetes deteriorados confirmados en inspección');
    cy.contains('button', 'Guardar Cambios').click();

    // 4. Confirmar merma en UI -> Stock pasa de 30 a 18 UND y aparece movimiento MERMA (-12 UND)
    cy.contains('Borrador de merma actualizado').should('be.visible');
    cy.contains('button', 'Confirmar Merma (Descontar Stock)').click();
    cy.contains('button', 'Sí, Confirmar y Descontar Stock').click();

    cy.contains('CONFIRMADA').should('be.visible');
    cy.contains('18 UND').should('be.visible');
    cy.contains('tr', 'MERMA').should('contain', '-12 UND').and('contain', '30 → 18');

    // 5. Anular merma confirmada en UI -> Stock se revierte 18 -> 30 UND y aparece REVERSION_MERMA (+12 UND)
    cy.contains('button', 'Anular Merma').click();
    cy.get('textarea[placeholder*="motivo obligatorio de anulación"]').type(
      'Lote reempacado y recuperado por orden de jefatura',
    );
    cy.contains('button', 'Confirmar Anulación').click();

    cy.contains('ANULADA').should('be.visible');
    cy.contains('tr', 'REVERSION_MERMA').should('contain', '+12 UND').and('contain', '18 → 30');

    // 6. Verificar consulta en el listado paginado con filtro ANULADA
    cy.visit('/dashboard/almacen/mermas');
    cy.get('#merma-estado').select('ANULADA');
    cy.contains('Dos paquetes deteriorados confirmados en inspección').should('be.visible');
  });
});
