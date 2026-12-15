/// <reference types="cypress" />

describe('Almacén - Ingresos: Modo Simplificado Compra Rápida', () => {
  beforeEach(() => {
    cy.loginApi();
  });

  it('oculta origen, campos documentales y adjuntos al seleccionar Compra rápida y exige observación', () => {
    cy.visit('/dashboard/almacen/ingresos/nuevo');

    // Esperar a que carguen los catálogos en el selector de Tipo de Ingreso
    cy.get('#ing-tipo', { timeout: 15000 }).should('be.visible');
    cy.get('#ing-tipo option').should('have.length.greaterThan', 1);

    // Verificar que inicialmente (modo estándar) sí existen Origen y Documentos Adjuntos
    cy.get('#ing-origen').should('be.visible');
    cy.contains('3. Documentos Adjuntos (Escaneado o Foto)').should('be.visible');

    // Cambiar Tipo de Ingreso a "Compra rápida"
    cy.get('#ing-tipo').then(($select) => {
      const option = Array.from($select[0].querySelectorAll('option')).find((opt) =>
        /compra r[aá]pida/i.test(opt.textContent || '')
      );
      expect(option, 'Opción Compra rápida en Tipo de Ingreso').to.exist;
      cy.get('#ing-tipo').select(option!.value);
    });

    // Verificar sección 1 simplificada
    cy.contains('1. Datos de Recepción — Compra Rápida').should('be.visible');
    cy.contains('label', 'Observación de Compra Rápida').should('be.visible');
    cy.get('#ing-observaciones')
      .should('be.visible')
      .and('have.attr', 'required');

    // Verificar que campos documentales y sección 3 desaparecen
    cy.get('#ing-origen').should('not.exist');
    cy.contains('¿Llegó con Documento de Respaldo?').should('not.exist');
    cy.contains('Proveedor o Entidad de Origen').should('not.exist');
    cy.get('#ing-motivo-sin-doc').should('not.exist');
    cy.contains('3. Documentos Adjuntos').should('not.exist');

    // Verificar que la sección 2 de detalle de productos sigue visible
    cy.contains('2. Detalle de Productos Recibidos').should('be.visible');

    // Verificar que al volver a "Con documento" reaparecen los campos documentales y adjuntos
    cy.get('#ing-tipo').then(($select) => {
      const option = Array.from($select[0].querySelectorAll('option')).find((opt) =>
        /con documento/i.test(opt.textContent || '')
      );
      if (option) {
        cy.get('#ing-tipo').select(option.value);
        cy.get('#ing-origen').should('be.visible');
        cy.contains('3. Documentos Adjuntos (Escaneado o Foto)').should('be.visible');
      }
    });
  });

  it('valida observación obligatoria, confirma Compra rápida end-to-end y revierte stock al anular', () => {
    const observacionPrueba = 'Compra rápida E2E Cypress - limpieza automática';
    cy.intercept('POST', '**/api/almacen/ingresos').as('crearIngreso');

    cy.visit('/dashboard/almacen/ingresos/nuevo');
    cy.get('#ing-tipo', { timeout: 15000 }).should('be.visible');
    cy.get('#ing-tipo option').should('have.length.greaterThan', 1);

    // Seleccionar Compra rápida
    cy.get('#ing-tipo').then(($select) => {
      const option = Array.from($select[0].querySelectorAll('option')).find((opt) =>
        /compra r[aá]pida/i.test(opt.textContent || '')
      );
      expect(option, 'Opción Compra rápida en Tipo de Ingreso').to.exist;
      cy.get('#ing-tipo').select(option!.value);
    });

    // Esperar a que haya al menos un producto y unidad cargados en Detalle de Productos
    cy.contains('2. Detalle de Productos Recibidos').should('be.visible');
    cy.get('button').contains('Registrar y Confirmar (Actualizar Stock)').click();

    // Debe bloquear en UI por falta de observación
    cy.contains('Para una compra rápida debe registrar una observación (mínimo 3 caracteres).').should('be.visible');

    // Registrar observación y confirmar
    cy.get('#ing-observaciones').clear().type(observacionPrueba);
    cy.get('button').contains('Registrar y Confirmar (Actualizar Stock)').click();

    cy.wait('@crearIngreso').then((interception) => {
      expect(interception.response?.statusCode).to.eq(201);
      const created = interception.response?.body?.data;
      expect(created).to.exist;
      expect(created.estado).to.eq('CONFIRMADO');
      expect(created.tipoIngresoCodigo).to.eq('COMPRA_RAPIDA');
      expect(created.observaciones).to.eq(observacionPrueba);

      const ingresoId = created.id;

      // Verificar vista de detalle limpia
      cy.url().should('include', `/dashboard/almacen/ingresos/${ingresoId}`);
      cy.contains(observacionPrueba).should('be.visible');
      cy.contains('Compra rápida').should('be.visible');
      cy.contains('Proveedor: No especificado').should('not.exist');
      cy.contains('Motivo sin documento: No indicado').should('not.exist');

      // Limpieza: anular el ingreso de prueba para revertir stock en DBCIPBeneficios
      cy.window().then((win) => {
        const token = win.localStorage.getItem('accessToken');
        cy.request({
          method: 'PATCH',
          url: `http://localhost:3001/api/almacen/ingresos/${ingresoId}/anular`,
          headers: { Authorization: `Bearer ${token}` },
          body: { motivoAnulacion: 'Limpieza automática de prueba E2E Cypress' },
        }).then((anularRes) => {
          expect(anularRes.status).to.eq(200);
          expect(anularRes.body?.data?.estado).to.eq('ANULADO');
        });
      });
    });
  });
});
