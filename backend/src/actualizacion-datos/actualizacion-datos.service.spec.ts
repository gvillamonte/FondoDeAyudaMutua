import {
  ForbiddenException,
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ActualizacionDatosService, AUTH_OTP_TTL_MINUTOS } from './actualizacion-datos.service';
import { escapeHtml } from './actualizacion-datos-email.service';
import {
  generarCaptchaSvg,
  generarPreguntasSeguridadServidor,
  hashSeguro,
} from './actualizacion-datos-seguridad.helper';
import { PORTAL_COLEGIADOS_SYSTEM_USER_ID } from '../audit/audit.service';

describe('ActualizacionDatosService (CIP+DNI+CAPTCHA -> Correo OTP 5 min -> Preguntas Privadas 1 a 1)', () => {
  let service: ActualizacionDatosService;
  let prismaMock: any;
  let legacyServiceMock: any;
  let auditServiceMock: any;
  let emailServiceMock: any;
  const TEST_SECRET = 'test-hmac-secret-123';

  const colegiadoBase = {
    COLEGIADO_ID: 101,
    NUM_COLEGIATURA: '123456',
    DNI: '45678912',
    NOMBRES: 'JUAN',
    APELLIDO_PATERNO: 'PEREZ',
    APELLIDO_MATERNO: 'LOPEZ',
    ESPECIALIDAD: 'INGENIERIA CIVIL',
    ESTADO_COLEGIATURA: 'HABILITADO',
    ESTADO_COLEGIADO_COD: '1',
    ESTADO_COLEGIADO: 'Normal',
    HABILITADO: 1,
    EMAIL: 'juan.perez@cipcusco.org.pe',
    TELEFONO: '984111222',
    FECHA_NACIMIENTO: '1988-05-15',
    FECHA_INGRESO: '2015-06-20',
    FECHA_ULTIMO_PAGO: '2026-08-14',
    SEXO: '1',
    DIRECCION: 'AV. PARDO 450 CUSCO',
    REFERENCIA: 'FRENTE AL PARQUE ESPAÑA',
    DEPARTAMENTO: 'CUSCO',
    PROVINCIA: 'CUSCO',
    DISTRITO: 'WANCHAQ',
    ESTADO_CIVIL: 'Soltero(a)',
  };

  beforeEach(() => {
    prismaMock = {
      actualizacionCaptchaReto: {
        create: jest.fn().mockResolvedValue({ id: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          id: 1,
          retoId: 'reto-ok',
          codigoHash: hashSeguro('reto-ok:ABCDE', TEST_SECRET),
          usado: false,
          expiresAt: new Date(Date.now() + 60_000),
        }),
        update: jest.fn().mockResolvedValue({ id: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      actualizacionSesion: {
        create: jest.fn().mockResolvedValue({ id: 10 }),
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockResolvedValue({ id: 10 }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      actualizacionPoliticaPrivacidad: {
        findFirst: jest.fn().mockResolvedValue({
          id: 1,
          version: 'LPDP-2026-v1',
          titulo: 'Cláusula Informativa LPDP',
          titularBanco: 'CIP Cusco',
          domicilioTitular: 'Cusco',
          finalidadesNecesarias: 'Padrón oficial',
          finalidadesOpcionales: 'Cursos',
          plazoConservacion: 'Vigencia colegial',
          infoDecisionesAutomatizadas: 'No aplica',
          canalArcoEmail: 'mesadepartes@cipcusco.org.pe',
          canalArcoPresencial: 'Mesa de Partes',
          textoDeclaracionJurada: 'Declaro bajo juramento',
          textoHash: 'hash-lpdp-v1',
          aprobadoLegal: false,
          activo: true,
        }),
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(),
      },
      colegiadoSeguridadBloqueo: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'bloq-1' }),
        update: jest.fn().mockResolvedValue({ id: 'bloq-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      colegiadoActualizacion: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        create: jest.fn().mockImplementation(async ({ data }) => ({
          id: 'act-new-1',
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        })),
        update: jest.fn().mockImplementation(async ({ where, data }) => ({ id: where.id, ...data })),
        count: jest.fn().mockResolvedValue(0),
      },
      famSolicitudBeneficio: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    legacyServiceMock = {
      getColegiadoByNumero: jest.fn().mockResolvedValue(colegiadoBase),
      getColegiadosByEmail: jest.fn().mockResolvedValue([colegiadoBase]),
      actualizarDatosColegiado: jest.fn().mockResolvedValue({ nIdPersona: 101, updatedFields: ['cDireccion'] }),
      getUbigeosCatalog: jest.fn().mockResolvedValue([]),
    };

    auditServiceMock = {
      log: jest.fn().mockResolvedValue(true),
    };

    emailServiceMock = {
      enviarConstanciaActualizacion: jest.fn().mockResolvedValue(true),
      enviarCodigoOtp: jest.fn().mockResolvedValue({ sent: true, simulated: false }),
      enviarAlertaCorreoAnterior: jest.fn().mockResolvedValue(true),
      enviarNotificacionRevision: jest.fn().mockResolvedValue(true),
    };

    const configMock: any = {
      get: jest.fn((key: string) => (key === 'ACTUALIZACION_HMAC_SECRET' ? TEST_SECRET : undefined)),
    };

    service = new ActualizacionDatosService(
      prismaMock,
      legacyServiceMock,
      auditServiceMock,
      emailServiceMock,
      configMock,
    );
  });

  describe('generarCaptchaSvg (anti-OCR y sin nodos <text>)', () => {
    it('debe renderizar trazos vectoriales curvos con ruido sin exponer nodos <text>, sin filtros frágiles ni el código en plano', () => {
      const { codigo, svgDataUri } = generarCaptchaSvg(5);
      expect(codigo).toHaveLength(5);
      expect(svgDataUri.startsWith('data:image/svg+xml;base64,')).toBe(true);
      const decoded = Buffer.from(svgDataUri.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8');
      expect(decoded).not.toContain('<text');
      expect(decoded).not.toContain('feDisplacementMap');
      expect(decoded).not.toContain(codigo);
      expect(decoded).toContain(' Q ');
      expect(decoded).toContain('<path ');
    });
  });

  describe('generarPreguntasSeguridadServidor (Solo Datos Privados Intensos)', () => {
    it('debe incluir Dirección, Última Referencia y Últimos 4 dígitos del teléfono, y NUNCA preguntar año de incorporación ni habilitación', () => {
      const { completas, publicas } = generarPreguntasSeguridadServidor({
        direccion: 'AV. PARDO 450 CUSCO',
        referencia: 'FRENTE AL PARQUE ESPAÑA',
        celular: '984111222',
        fechaUltimoPago: '2026-08-14',
        fechaNacimiento: '1988-05-15',
        esVitalicio: false,
        distrito: 'WANCHAQ',
        estadoCivil: 'Soltero(a)',
      });
      expect(completas).toHaveLength(3);
      expect(publicas).toHaveLength(3);
      const enunciados = publicas.map((p) => p.enunciado.toLowerCase());
      expect(enunciados.some((e) => e.includes('dirección'))).toBe(true);
      expect(enunciados.some((e) => e.includes('referencia'))).toBe(true);
      expect(enunciados.some((e) => e.includes('4 dígitos'))).toBe(true);
      // Nunca preguntas públicas del buscador CIP
      expect(enunciados.some((e) => e.includes('incorporó') || e.includes('colegió'))).toBe(false);
      expect(enunciados.some((e) => e.includes('habilitad') || e.includes('condición colegial'))).toBe(false);
      expect(enunciados.some((e) => e.includes('capítulo'))).toBe(false);
      for (const p of publicas) {
        expect((p as any).respuestaCorrecta).toBeUndefined();
      }
      const pregTel = completas.find((p) => p.enunciado.toLowerCase().includes('4 dígitos'));
      expect(pregTel?.respuestaCorrecta).toBe('•••• 1222');
    });

    it('debe completar 3 preguntas privadas válidas si falta referencia o es Vitalicio', () => {
      const { publicas } = generarPreguntasSeguridadServidor({
        direccion: 'AV. PARDO 450 CUSCO',
        referencia: '',
        celular: '984111222',
        fechaUltimoPago: null,
        fechaNacimiento: '1960-05-15',
        esVitalicio: true,
        distrito: 'WANCHAQ',
        estadoCivil: 'Casado(a)',
      });
      expect(publicas).toHaveLength(3);
      expect(publicas.some((p) => p.enunciado.toLowerCase().includes('último pago'))).toBe(false);
      expect(publicas.some((p) => p.enunciado.toLowerCase().includes('incorporó'))).toBe(false);
      expect(publicas.some((p) => p.enunciado.toLowerCase().includes('habilitad'))).toBe(false);
    });
  });

  describe('Paso 1 y 2: Identificar CIP+DNI+CAPTCHA y enviar código OTP de 5 minutos', () => {
    it('debe validar CIP+DNI+CAPTCHA en servidor y devolver solo el correo registrado enmascarado', async () => {
      const res = await service.identificarColegiado(
        { cip: '123456', dni: '45678912', captchaId: 'reto-ok', captchaCode: 'ABCDE' },
        '127.0.0.1',
        'jest',
      );

      expect(res.success).toBe(true);
      expect(res.sessionToken).toBeDefined();
      expect(res.correoEnmascarado).toContain('@cipcusco.org.pe');
      expect(res.correoEnmascarado).not.toBe('juan.perez@cipcusco.org.pe');
      expect((res as any).colegiado).toBeUndefined();
    });

    it('debe rechazar DNI incorrecto con 401 genérico y registrar fallo de seguridad', async () => {
      await expect(
        service.identificarColegiado(
          { cip: '123456', dni: '99999999', captchaId: 'reto-ok', captchaCode: 'ABCDE' },
          '127.0.0.1',
          'jest',
        ),
      ).rejects.toThrow(UnauthorizedException);

      expect(auditServiceMock.log).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
          entity: 'colegiado_seguridad_bloqueo',
        }),
      );
    });

    it('debe rechazar colegiado sin correo registrado con 400 SIN_CORREO_REGISTRADO', async () => {
      legacyServiceMock.getColegiadoByNumero.mockResolvedValue({ ...colegiadoBase, EMAIL: '' });

      await expect(
        service.identificarColegiado(
          { cip: '123456', dni: '45678912', captchaId: 'reto-ok', captchaCode: 'ABCDE' },
          '127.0.0.1',
          'jest',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe fallar cerrado (503) si falla la consulta de seguridad de bloqueos', async () => {
      prismaMock.colegiadoSeguridadBloqueo.findFirst.mockRejectedValue(new Error('DB down'));

      await expect(
        service.identificarColegiado(
          { cip: '123456', dni: '45678912', captchaId: 'reto-ok', captchaCode: 'ABCDE' },
          '127.0.0.1',
          'jest',
        ),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('debe priorizar SIEMPRE el correo vigente de DBCIPCusco por encima de un registro histórico antiguo de APP_DB', async () => {
      legacyServiceMock.getColegiadoByNumero.mockResolvedValue({
        ...colegiadoBase,
        EMAIL: 'nuevo.vigente@gmail.com',
      });
      prismaMock.colegiadoActualizacion.findFirst
        .mockResolvedValueOnce(null) // sin pendiente de revisión
        .mockResolvedValueOnce({
          id: 'hist-viejo',
          cip: '123456',
          emailNuevo: 'correo.anterior.viejo@gmail.com',
          estadoRevision: 'NO_REQUIERE',
          estado: 'EMAIL_ENVIADO',
          createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // hace 30 días
        });

      const res = await service.identificarColegiado(
        { cip: '123456', dni: '45678912', captchaId: 'reto-ok', captchaCode: 'ABCDE' },
        '127.0.0.1',
        'jest',
      );

      expect(res.success).toBe(true);
      expect(res.correoEnmascarado).toMatch(/^nu\*+e@gmail\.com$/);
      expect(res.correoEnmascarado).not.toMatch(/^co/);
    });

    it('debe enviar código OTP válido exactamente por 5 minutos al correo registrado en la sesión', async () => {
      const token = 'tok-ident';
      prismaMock.actualizacionSesion.findUnique.mockResolvedValue({
        id: 10,
        tokenHash: hashSeguro(token, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        identificadorHash: 'hash-email',
        estado: 'IDENTIFICADO',
        otpDestino: 'juan.perez@cipcusco.org.pe',
        otpEnviadoAt: null,
        expiresAt: new Date(Date.now() + 200_000),
      });

      const res = await service.enviarCodigoAuth({ sessionToken: token }, '127.0.0.1', 'jest');
      expect(res.success).toBe(true);
      expect(res.expiraEnSegundos).toBe(AUTH_OTP_TTL_MINUTOS * 60);
      expect(emailServiceMock.enviarCodigoOtp).toHaveBeenCalledWith(
        expect.objectContaining({
          destino: 'juan.perez@cipcusco.org.pe',
          expiraMinutos: 5,
        }),
      );
    });
  });

  describe('Paso 2 y 3: Validar código 5 min y responder preguntas UNA POR UNA', () => {
    it('debe rechazar código expirado (> 5 minutos)', async () => {
      const token = 'tok-exp';
      prismaMock.actualizacionSesion.findUnique.mockResolvedValue({
        id: 10,
        tokenHash: hashSeguro(token, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        estado: 'AUTH_OTP_PENDIENTE',
        otpHash: hashSeguro('10:123456', TEST_SECRET),
        otpIntentos: 0,
        otpExpiraEn: new Date(Date.now() - 1000),
        expiresAt: new Date(Date.now() - 1000),
      });

      await expect(
        service.validarCodigoCorreo({ sessionToken: token, codigoOtp: '123456' }, '127.0.0.1', 'jest'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe entregar únicamente la Pregunta #1 tras validar OTP correcto (sin PII ni respuestas)', async () => {
      const token = 'tok-ok';
      prismaMock.actualizacionSesion.findUnique.mockResolvedValue({
        id: 10,
        tokenHash: hashSeguro(token, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        estado: 'AUTH_OTP_PENDIENTE',
        otpHash: hashSeguro('10:654321', TEST_SECRET),
        otpIntentos: 0,
        otpExpiraEn: new Date(Date.now() + 200_000),
        expiresAt: new Date(Date.now() + 200_000),
      });

      const res = await service.validarCodigoCorreo({ sessionToken: token, codigoOtp: '654321' }, '127.0.0.1', 'jest');
      expect(res.validado).toBe(true);
      expect(res.preguntaActual).toBe(1);
      expect(res.totalPreguntas).toBe(3);
      expect(res.pregunta).toBeDefined();
      expect((res.pregunta as any).respuestaCorrecta).toBeUndefined();
      expect((res as any).colegiado).toBeUndefined();
    });

    it('debe avanzar pregunta por pregunta y entregar ficha solo al responder correctamente la última', async () => {
      const token = 'tok-q';
      const preguntas = [
        { id: 1, enunciado: 'Dirección?', opciones: ['AV. PARDO 450 CUSCO', 'OTRA'], respuestaCorrecta: 'AV. PARDO 450 CUSCO' },
        { id: 2, enunciado: 'Último pago?', opciones: ['14/08/2026', '01/01/2025'], respuestaCorrecta: '14/08/2026' },
      ];

      // Pregunta 1 correcta -> entrega pregunta 2
      prismaMock.actualizacionSesion.findUnique.mockResolvedValueOnce({
        id: 10,
        tokenHash: hashSeguro(token, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        estado: 'PREGUNTAS_EN_CURSO',
        preguntasJson: JSON.stringify(preguntas),
        preguntaActualIdx: 0,
        intentosPreguntas: 0,
        expiresAt: new Date(Date.now() + 200_000),
      });

      const r1 = await service.responderPregunta({ sessionToken: token, respuesta: 'AV. PARDO 450 CUSCO' }, '127.0.0.1', 'jest');
      expect(r1.completado).toBe(false);
      expect(r1.preguntaActual).toBe(2);
      expect(r1.pregunta?.enunciado).toBe('Último pago?');

      // Pregunta 2 correcta -> completado = true + ficha editable
      prismaMock.actualizacionSesion.findUnique.mockResolvedValueOnce({
        id: 10,
        tokenHash: hashSeguro(token, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        estado: 'PREGUNTAS_EN_CURSO',
        preguntasJson: JSON.stringify(preguntas),
        preguntaActualIdx: 1,
        intentosPreguntas: 0,
        expiresAt: new Date(Date.now() + 200_000),
      });

      const r2 = await service.responderPregunta({ sessionToken: token, respuesta: '14/08/2026' }, '127.0.0.1', 'jest');
      expect(r2.completado).toBe(true);
      expect(r2.colegiado?.cip).toBe('123456');
    });

    it('debe denegar genéricamente, invalidar sesión (DENEGADA) y auditar si falla cualquier pregunta', async () => {
      const token = 'tok-fail-q';
      prismaMock.actualizacionSesion.findUnique.mockResolvedValue({
        id: 10,
        tokenHash: hashSeguro(token, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        identificadorHash: 'hash-email',
        estado: 'PREGUNTAS_EN_CURSO',
        preguntasJson: JSON.stringify([
          { id: 1, enunciado: 'Dirección?', opciones: ['AV. PARDO 450 CUSCO', 'OTRA'], respuestaCorrecta: 'AV. PARDO 450 CUSCO' },
        ]),
        preguntaActualIdx: 0,
        intentosPreguntas: 0,
        expiresAt: new Date(Date.now() + 200_000),
      });

      await expect(
        service.responderPregunta({ sessionToken: token, respuesta: 'OTRA' }, '127.0.0.1', 'jest'),
      ).rejects.toThrow(ForbiddenException);

      expect(prismaMock.actualizacionSesion.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 10 },
          data: expect.objectContaining({ estado: 'DENEGADA', preguntasJson: null }),
        }),
      );
      expect(auditServiceMock.log).toHaveBeenCalled();
    });

    it('debe rechazar código incorrecto en validarCodigoCorreo con error genérico 401', async () => {
      const token = 'tok-bad-otp';
      prismaMock.actualizacionSesion.findUnique.mockResolvedValue({
        id: 10,
        tokenHash: hashSeguro(token, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        estado: 'AUTH_OTP_PENDIENTE',
        otpHash: hashSeguro('10:654321', TEST_SECRET),
        otpIntentos: 0,
        otpExpiraEn: new Date(Date.now() + 200_000),
        expiresAt: new Date(Date.now() + 200_000),
      });

      await expect(
        service.validarCodigoCorreo({ sessionToken: token, codigoOtp: '000000' }, '127.0.0.1', 'jest'),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Guardado seguro, revisión y escape HTML', () => {
    it('debe crear nueva fila en APP_DB y sincronizar LEGACY_DB para cambio no crítico', async () => {
      const tokenVerif = 'tok-verif';
      prismaMock.actualizacionSesion.findUnique.mockResolvedValue({
        id: 20,
        tokenHash: hashSeguro(tokenVerif, TEST_SECRET),
        colegiadoId: '101',
        cip: '123456',
        estado: 'VERIFICADA',
        expiresAt: new Date(Date.now() + 120_000),
      });

      const res = await service.solicitarActualizacion(
        {
          sessionToken: tokenVerif,
          email: 'juan.perez@cipcusco.org.pe',
          celular: '+51 984111222',
          fechaNacimiento: '1988-05-15',
          sexo: 'M',
          direccion: 'AV. CULTURA 999',
          aceptoTerminos: true,
        },
        '127.0.0.1',
        'jest',
      );

      expect(res.success).toBe(true);
      expect(prismaMock.colegiadoActualizacion.create).toHaveBeenCalledTimes(1);
      expect(legacyServiceMock.actualizarDatosColegiado).toHaveBeenCalledTimes(1);
    });

    it('rechazarRevision exige observación y escapeHtml neutraliza scripts', async () => {
      prismaMock.colegiadoActualizacion.findUnique.mockResolvedValue({
        id: 'rev-1',
        cip: '123456',
        nombres: 'JUAN',
        emailNuevo: 'a@b.pe',
        estadoRevision: 'PENDIENTE',
      });
      await expect(
        service.rechazarRevision('rev-1', { observacion: '' }, '11111111-1111-1111-1111-111111111111', '127.0.0.1'),
      ).rejects.toThrow(BadRequestException);
      expect(escapeHtml('<script>x</script>')).toBe('&lt;script&gt;x&lt;/script&gt;');
    });
  });
});
