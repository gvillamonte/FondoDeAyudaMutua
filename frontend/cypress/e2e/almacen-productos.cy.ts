describe('Almacén — Submódulo Productos (E2E)', () => {
  beforeEach(() => {
    cy.loginApi();
  });

  it('carga el listado paginado de productos y abre el formulario de unidad mínima (Nivel 1)', () => {
    cy.visit('/dashboard/almacen/productos');

    cy.contains('h1', 'Almacén — Productos').should('be.visible');
    cy.get('#filtro-busqueda').should('be.visible');
    cy.get('#filtro-limit').should('have.value', '10');

    cy.contains('a', '+ Nuevo Producto').click();
    cy.url().should('include', '/dashboard/almacen/productos/nuevo');
    cy.contains('h1', 'Registrar Nuevo Producto').should('be.visible');

    // Validar que solo se muestran unidades mínimas (Nivel 1) y NO Paquete/Caja
    cy.get('#prod-um-base').should('be.visible');
    cy.get('#prod-um-base option').then(($opts) => {
      const texts = [...$opts].map((o) => o.textContent || '');
      expect(texts.some((t) => t.includes('NIU'))).to.eq(true);
      expect(texts.some((t) => t.includes('PAQUETE'))).to.eq(false);
      expect(texts.some((t) => t.includes('CAJA'))).to.eq(false);
    });
  });
});
