/// <reference types="cypress" />

describe('Distintivo - Vista Simplificada (sin pasos, sin firma remota, sin kit redundante)', () => {
  beforeEach(() => {
    cy.loginApi();
  });

  it('muestra el módulo sin etiquetas de Paso ni columna Firma en el reporte', () => {
    cy.visit('/dashboard/distintivo');

    cy.contains('Entrega de Distintivo Institucional', { timeout: 15000 }).should('be.visible');
    cy.contains('Buscar Colegiado por DNI o N° CIP').should('be.visible');

    // No deben existir etiquetas de pasos ni firma remota
    cy.contains(/Paso\s+[1-4]/i).should('not.exist');
    cy.contains('Firma Remota').should('not.exist');
    cy.contains('Combo Asignado Automáticamente').should('not.exist');
    cy.contains('Kit asignado automáticamente').should('not.exist');

    // Cambiar a la pestaña de Reporte y verificar que queda Huella y no Firma
    cy.contains('button', 'Reporte de Entregas y Notificaciones').click();
    cy.get('table thead').should('be.visible');
    cy.get('table thead th').contains('Huella').should('be.visible');
    cy.get('table thead th').contains(/^Firma$/).should('not.exist');
  });
});
