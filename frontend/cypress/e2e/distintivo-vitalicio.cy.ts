/// <reference types="cypress" />

describe('Distintivo - Exclusividad Vitalicio (sin huella ni firma digital)', () => {
  it('permite entregar a un Vitalicio sin exigir huella ni firma digital y preselecciona Firma Física', () => {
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

    // Buscar Vitalicio CIP 50780
    cy.get('input[placeholder*="CIP"], input[placeholder*="DNI"]').first().clear().type('50780');
    cy.contains('button', 'Buscar y Validar').click();

    cy.contains('ELEGIBLE PARA ENTREGA', { timeout: 15000 }).should('be.visible');

    // Cerrar modal de stock si aparece en local
    cy.get('body').then(($body) => {
      if ($body.text().includes('STOCK INSUFICIENTE EN ALMACÉN')) {
        cy.contains('button', 'Cerrar').click();
      }
    });

    // Verificar exclusividad Vitalicio: sin huella ni firma digital obligatoria
    cy.contains('Exclusividad Vitalicio').should('be.visible');
    cy.contains('Modo seleccionado: Firma Física en Padrón / Documento impreso').should('be.visible');
    cy.contains('button', 'Guardar Entrega').scrollIntoView().should('be.visible');
    cy.screenshot('vitalicio-sin-huella-ni-firma', { capture: 'viewport' });
  });
});
