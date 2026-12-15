describe('Configuraciones — Almacenes y Locales (Nombre, Direcciones, Confirmación e Historial)', () => {
  const apiUrl = 'http://localhost:3001/api';
  let token = '';
  let localIdCreado: number | null = null;
  const suffix = String(Date.now()).slice(-6);
  const codigoTemp = `LOC-E2E-${suffix}`;
  const nombreInicial = `Local Prueba E2E ${suffix}`;
  const nombreEditado = `Local Renovado E2E ${suffix}`;

  before(() => {
    cy.loginApi();
    cy.window().then((win) => {
      token = win.localStorage.getItem('accessToken') || '';
      expect(token).to.not.be.empty;
    });
  });

  beforeEach(() => {
    cy.loginApi();
  });

  after(() => {
    // Desactivar el registro temporal al final (sin eliminación física)
    if (localIdCreado && token) {
      cy.request({
        method: 'PUT',
        url: `${apiUrl}/almacen/ubicaciones/${localIdCreado}`,
        headers: { Authorization: `Bearer ${token}` },
        failOnStatusCode: false,
        body: {
          nombre: `${nombreEditado} (Inactivo)`,
          tipo: 'LOCAL',
          activo: false,
          confirmado: true,
          direcciones: [
            {
              etiqueta: 'Principal',
              esPrincipal: true,
              calle: 'Av. de la Cultura',
              numero: '1500',
              distrito: 'Wanchaq',
              provincia: 'Cusco',
              pais: 'Perú',
            },
          ],
        },
      });
    }
  });

  it('lista almacenes/locales, exige confirmación explícita, edita nombre y direcciones con historial y propaga cambios a otros módulos', () => {
    // 1. Listar y filtrar en /dashboard/configuraciones/almacenes
    cy.visit('/dashboard/configuraciones/almacenes');
    cy.contains('h1', 'Configuración de Almacenes y Locales').should('be.visible');
    cy.contains('ALM-CENTRAL').should('be.visible');

    // Filtrar por tipo LOCAL
    cy.get('#cfg-tipo-filtro').select('LOCAL');
    cy.contains('LOC-SEDE-CUSCO').should('be.visible');

    // 2. Crear nuevo local desde UI usando el flujo obligatorio de confirmación inline
    cy.contains('a', '+ Nuevo Almacén / Local').click();
    cy.url().should('include', '/dashboard/configuraciones/almacenes/nuevo');

    cy.get('#cfg-codigo').clear().type(codigoTemp);
    cy.get('#cfg-nombre').clear().type(nombreInicial);
    cy.get('#cfg-tipo').select('LOCAL');
    cy.get('#dir-calle-0').clear().type('Av. El Sol');
    cy.get('#dir-numero-0').clear().type('520');
    cy.get('#dir-distrito-0').clear().type('Cusco');
    cy.get('#dir-provincia-0').clear().type('Cusco');
    cy.get('#dir-pais-0').clear().type('Perú');
    cy.get('#dir-cp-0').clear().type('08002');

    // Paso 1: Revisar y Confirmar Cambios (no guarda aún sin confirmación)
    cy.contains('button', 'Revisar y Confirmar Cambios').click();
    cy.contains('Confirme los cambios antes de guardar').should('be.visible');
    cy.contains('button', 'Confirmar y Guardar Cambios').click();

    // Redirige a la vista de detalle/edición
    cy.url().should('match', /\/dashboard\/configuraciones\/almacenes\/\d+/);
    cy.url().then((url) => {
      const m = url.match(/\/almacenes\/(\d+)/);
      localIdCreado = m ? Number(m[1]) : null;
      expect(localIdCreado).to.be.a('number');

      // 3. Validar API: rechaza guardar sin confirmado: true (HTTP 400) y nombre duplicado (HTTP 409)
      cy.request({
        method: 'PUT',
        url: `${apiUrl}/almacen/ubicaciones/${localIdCreado}`,
        headers: { Authorization: `Bearer ${token}` },
        failOnStatusCode: false,
        body: {
          nombre: nombreEditado,
          tipo: 'LOCAL',
          confirmado: false,
          direcciones: [
            { esPrincipal: true, calle: 'Av. Sol', numero: '10', distrito: 'Cusco', provincia: 'Cusco', pais: 'Perú' },
          ],
        },
      }).then((res) => {
        expect(res.status).to.eq(400);
        expect(String(res.body?.message || '')).to.match(/confirmar explícitamente/i);
      });

      cy.request({
        method: 'PUT',
        url: `${apiUrl}/almacen/ubicaciones/${localIdCreado}`,
        headers: { Authorization: `Bearer ${token}` },
        failOnStatusCode: false,
        body: {
          nombre: 'Almacén Central CIP Cusco',
          tipo: 'LOCAL',
          confirmado: true,
          direcciones: [
            { esPrincipal: true, calle: 'Av. Sol', numero: '10', distrito: 'Cusco', provincia: 'Cusco', pais: 'Perú' },
          ],
        },
      }).then((res) => {
        expect(res.status).to.eq(409);
        expect(String(res.body?.message || '')).to.match(/mismo nombre/i);
      });

      // 4. Editar nombre, agregar dirección secundaria y marcarla como nueva Principal desde UI
      cy.get('#cfg-nombre').clear().type(nombreEditado);
      cy.contains('button', '+ Agregar Dirección Secundaria').click();
      cy.get('#dir-calle-1').clear().type('Av. de la Cultura');
      cy.get('#dir-numero-1').clear().type('1500');
      cy.get('#dir-distrito-1').clear().type('Wanchaq');
      cy.get('#dir-provincia-1').clear().type('Cusco');
      cy.get('#dir-pais-1').clear().type('Perú');
      cy.get('input[name="direccionPrincipal"]').eq(1).check();

      cy.contains('button', 'Revisar y Confirmar Cambios').click();
      cy.contains('Confirme los cambios antes de guardar').should('be.visible');
      cy.contains(nombreInicial).should('be.visible');
      cy.contains(nombreEditado).should('be.visible');
      cy.contains('button', 'Confirmar y Guardar Cambios').click();

      // 5. Verificar mensaje de éxito e historial inmutable Anterior -> Nuevo
      cy.contains('Cambios guardados y auditados correctamente').should('be.visible');
      cy.contains('Historial de Cambios').scrollIntoView().should('be.visible');
      cy.contains('UPDATE').should('be.visible');
      cy.contains(`Nombre: ${nombreInicial}`).should('be.visible');
      cy.contains(`Nombre: ${nombreEditado}`).should('be.visible');

      // 6. Verificar propagación inmediata en otros módulos (catálogo de Mermas)
      cy.request({
        method: 'GET',
        url: `${apiUrl}/almacen/mermas/catalogos`,
        headers: { Authorization: `Bearer ${token}` },
      }).then((mermaCatRes) => {
        const encontrado = mermaCatRes.body.data.almacenes.find((a: any) => a.id === localIdCreado);
        expect(encontrado).to.exist;
        expect(encontrado.nombre).to.eq(nombreEditado);
        expect(encontrado.direccion).to.include('Av. de la Cultura 1500');
      });
    });
  });
});
