/// <reference types="cypress" />

declare global {
  namespace Cypress {
    interface Chainable {
      /**
       * Inicia sesión vía API y guarda los tokens en localStorage para pruebas E2E rápidas.
       */
      loginApi(username?: string, password?: string): Chainable<void>;
    }
  }
}

Cypress.Commands.add('loginApi', (username?: string, password?: string) => {
  cy.env(['E2E_USERNAME', 'E2E_PASSWORD', 'API_URL']).then((env) => {
    const user = username || String(env.E2E_USERNAME || 'admin');
    const pass = password || String(env.E2E_PASSWORD || 'Admin123!');
    const apiUrl = String(env.API_URL || 'http://localhost:3001/api');

    cy.request({
      method: 'POST',
      url: `${apiUrl}/auth/login`,
      body: { username: user, password: pass },
    }).then((res) => {
      expect(res.status).to.be.oneOf([200, 201]);
      const data = res.body;
      window.localStorage.setItem('accessToken', data.accessToken);
      if (data.refreshToken) {
        window.localStorage.setItem('refreshToken', data.refreshToken);
      }
      if (data.usuario) {
        window.localStorage.setItem('user', JSON.stringify(data.usuario));
      }
    });
  });
});

export {};
