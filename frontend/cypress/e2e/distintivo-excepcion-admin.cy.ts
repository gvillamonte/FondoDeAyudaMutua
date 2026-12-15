/// <reference types="cypress" />

describe('Distintivo - Autorización Excepcional Admin y Carta Poder sin correo', () => {
  it('muestra el botón exclusivo de Administrador, habilita entrega con observación y verifica Carta Poder sin correo', () => {
    cy.env(['ACCESS_TOKEN']).then((env) => {
      cy.visit('/login', {
        onBeforeLoad(win) {
          win.localStorage.setItem('accessToken', String(env.ACCESS_TOKEN));
          win.localStorage.setItem(
            'user',
            JSON.stringify({
              id: 2,
              username: 'admin',
              nombreCompleto: 'Administrador Sistema',
              rol: 'ADMINISTRADOR',
            }),
          );
        },
      });
    });

    cy.visit('/dashboard/distintivo');

    // 1. Buscar colegiado con restricción (ej. CIP 101925 con deuda ordinario)
    cy.get('input[placeholder*="CIP"], input[placeholder*="DNI"]').first().clear().type('101925');
    cy.contains('button', 'Buscar y Validar').click();

    cy.contains('Autorización Excepcional (Solo Administrador)', { timeout: 15000 }).should('be.visible');
    cy.contains('button', 'Habilitar Entrega Excepcional').should('be.visible');
    cy.screenshot('01-bloqueado-con-boton-admin', { capture: 'viewport' });

    // 2. Abrir observación y habilitar excepcionalmente
    cy.contains('button', 'Habilitar Entrega Excepcional').click();
    cy.get('#motivo-excepcion-admin').type('Descuento por planilla — Empresa Constructora Cusco S.A.');
    cy.screenshot('02-formulario-observacion-admin', { capture: 'viewport' });

    cy.contains('button', 'Activar y Considerar Elegible').click();
    cy.contains('ELEGIBLE PARA ENTREGA', { timeout: 10000 }).should('be.visible');

    // Si en local no hay stock en Almacén, cerrar el modal informativo de stock para ver el resto del formulario
    cy.get('body').then(($body) => {
      if ($body.text().includes('STOCK INSUFICIENTE EN ALMACÉN')) {
        cy.contains('button', 'Cerrar').click();
      }
    });

    // 3. Verificar que quedó habilitado y listo para Guardar Entrega
    cy.contains('Modalidad de Recepción', { timeout: 10000 }).should('be.visible');
    cy.contains('button', 'Enviar Firma por WhatsApp').should('be.visible');
    cy.contains('button', 'Generar QR (Sin WhatsApp)').scrollIntoView().click();
    cy.get('img[alt="Código QR para firma digital"]', { timeout: 10000 }).should('be.visible');
    cy.contains('button', 'Copiar enlace').should('be.visible');
    cy.contains('a', 'Abrir WhatsApp').should('be.visible');
    cy.contains('button', 'Guardar Entrega').should('exist');
    cy.screenshot('03-habilitado-para-guardar', { capture: 'viewport' });

    // 4. Verificar enlace público /carta-poder-distintivo sin validación de correo
    cy.visit('/carta-poder-distintivo');
    cy.get('#pub-cip').type('153403');
    cy.get('#pub-dni').type('44693286');
    cy.contains('button', 'Buscar Colegiado y Continuar').click();

    cy.contains('CYNTIA DYANA QUILLE CARDEÑA', { timeout: 15000 }).should('be.visible');
    cy.contains('1. Datos de la persona autorizada (Quien recoge)').should('be.visible');
    cy.screenshot('04-carta-poder-sin-correo', { capture: 'viewport' });
  });
});
