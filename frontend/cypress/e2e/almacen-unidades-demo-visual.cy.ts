describe('Demo Visual Frontend — SUNAT 68, Paquete=6, Caja=36 y Salida Multi-Unidad', () => {
  const PAUSA = 1600;

  beforeEach(() => {
    cy.loginApi();
  });

  it('recorre paso a paso el frontend mostrando Catálogo SUNAT 68, rechazo de 35 UND, registro 6/36 UND y salida en Caja/Paquete', () => {
    const nombreDemo = `Cuaderno SUNAT68 Demo ${new Date().toLocaleTimeString('es-PE', { hour12: false })}`;

    cy.visit('/dashboard/almacen/productos');
    cy.contains('h1', 'Almacén — Productos').should('be.visible');
    cy.wait(PAUSA);

    cy.contains('a', '+ Nuevo Producto').click();
    cy.contains('68 códigos UN/ECE Rec. 20').should('be.visible');
    cy.get('#prod-um-base').focus();
    cy.wait(PAUSA);

    cy.get('#prod-nombre').clear().type(nombreDemo, { delay: 30 });
    cy.get('#prod-stock-min').clear().type('18');
    cy.get('#prod-precio-compra').clear().type('3.50');
    cy.get('#prod-precio-venta').clear().type('5.00');
    cy.wait(900);
    cy.contains('button', /Registrar en Unidad Mínima/i).click();

    cy.url().should('match', /\/dashboard\/almacen\/productos\/\d+/);
    cy.get('img[alt^="Código de barras"]').should('be.visible');
    cy.wait(PAUSA);

    // Nivel 2: 1 Paquete = 6 Unidades
    cy.get('#conv-nueva-um').scrollIntoView();
    cy.get('#conv-nueva-cant').clear().type('6');
    cy.contains('✓ Consistente: 1 PAQ = 6 UND').should('be.visible');
    cy.wait(1000);
    cy.contains('button', /Guardar Nivel 2/i).click();
    cy.contains('1 PAQ = 6 UND').should('be.visible');
    cy.wait(PAUSA);

    // Nivel 3 inconsistente: 35 UND rechazado
    cy.get('#conv-nueva-cant').clear().type('35');
    cy.contains('button', /Guardar Nivel 3/i).click();
    cy.contains('[role="alert"]', /Inconsistencia matemática/i).should('be.visible');
    cy.wait(PAUSA);

    // Nivel 3 consistente: 36 UND (6 PAQ × 6 UND)
    cy.get('#conv-nueva-cant').clear().type('36');
    cy.contains('✓ Consistente: 1 CAJ = 36 UND').should('be.visible');
    cy.wait(1000);
    cy.contains('button', /Guardar Nivel 3/i).click();
    cy.contains('1 CAJ = 36 UND').should('be.visible');
    cy.wait(PAUSA);

    // Simular SALIDA de 2 Cajas -> -72 UND en stock base
    cy.get('#mov-tipo').scrollIntoView().select('SALIDA');
    cy.get('#mov-cant').clear().type('2');
    cy.wait(1000);
    cy.contains('button', 'Calcular Stock').click();
    cy.contains('-72 UND').should('be.visible');
    cy.wait(PAUSA);
  });
});
