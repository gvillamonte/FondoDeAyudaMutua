import { BadRequestException, ConflictException } from '@nestjs/common';
import { DistintivoService } from './distintivo.service';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface TicketRow {
  id: number;
  usuario_id: number;
  numero_ticket: string;
  numero_orden: number | null;
  estado: 'DISPONIBLE' | 'BLOQUEADO' | 'USADO';
  entrega_id: number | null;
  usado_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Suite de integración para:
 * 1) Gestión de tickets por usuario (rango, individual, edición/eliminación solo si DISPONIBLE, bloqueo si USADO).
 * 2) Asignación automática de tickets al registrar entregas para diferentes tipos de colegiados:
 *    - ORDINARIO (Titular)
 *    - VITALICIO (Titular con N° de Padrón obligatorio y firma física)
 *    - INCORPORADO 2026 (Ene-Nov 2026 con Combo asignado)
 *    - TERCERO CON CARTA PODER (Autorización verificada + 3 documentos)
 *    - TEMPORAL (Habilitado con pago anual vigente)
 */
describe('DistintivoService - Integración de Tickets Automáticos y Tipos de Colegiados', () => {
  let ticketsStore: TicketRow[];
  let entregasStore: Array<{
    id: number;
    codigo: string;
    campana_id: number;
    validacion_id: number;
    colegiado_id: number;
    dni: string;
    cip: string;
    nombre_completo: string;
    numero_vale: string;
    numero_padron: string | null;
    local_id: number;
    estado: string;
  }>;
  let validacionesMap: Map<number, any>;
  let nextTicketId: number;
  let nextEntregaId: number;
  let seqNum: number;

  let prismaMock: { $queryRaw: jest.Mock; $executeRaw: jest.Mock; $transaction: jest.Mock };
  let legacyMock: { runReadOnlyQuery: jest.Mock };
  let auditMock: { log: jest.Mock };
  let emailMock: { enviarConfirmacionEntrega: jest.Mock; enviarCodigoAutorizacionTercero: jest.Mock };
  let configMock: { get: jest.Mock };
  let service: DistintivoService;

  const campanaRow = {
    id: 1,
    codigo: 'DIST-2026',
    nombre: 'Distintivo Institucional CIP Cusco 2026',
    fecha_corte_ordinario: new Date('2026-11-01'),
    cuota_mensual_ref: 22.0,
  };

  function sqlText(query: any): string {
    if (query && Array.isArray(query.strings)) {
      return query.strings.join('?');
    }
    return String(query || '');
  }

  function sqlValues(query: any): any[] {
    return Array.isArray(query?.values) ? query.values : [];
  }

  beforeEach(() => {
    ticketsStore = [];
    entregasStore = [];
    validacionesMap = new Map();
    nextTicketId = 1;
    nextEntregaId = 100;
    seqNum = 1;

    // Sembrar validaciones elegibles para 5 tipos de casos
    validacionesMap.set(1, {
      id: 1,
      campana_id: 1,
      colegiado_id: 1001,
      cip: '111111',
      dni: '41111111',
      nombre_completo: 'CARLOS ORDINARIO PEREZ',
      tipo_asociado: 'Ordinario',
      estado_colegiado: 'Normal',
      capitulo: 'INGENIERIA CIVIL',
      celular_registrado: '984000001',
      email_registrado: 'ordinario@cipcusco.org.pe',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('2019-05-10'),
    });
    validacionesMap.set(2, {
      id: 2,
      campana_id: 1,
      colegiado_id: 1002,
      cip: '222222',
      dni: '42222222',
      nombre_completo: 'ELENA VITALICIO GOMEZ',
      tipo_asociado: 'Vitalicio',
      estado_colegiado: 'Normal',
      capitulo: 'INGENIERIA INDUSTRIAL',
      celular_registrado: '984000002',
      email_registrado: 'vitalicio@cipcusco.org.pe',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('1992-08-20'),
    });
    validacionesMap.set(3, {
      id: 3,
      campana_id: 1,
      colegiado_id: 1003,
      cip: '333333',
      dni: '43333333',
      nombre_completo: 'LUIS INCORPORADO 2026',
      tipo_asociado: 'Ordinario',
      estado_colegiado: 'Normal',
      capitulo: 'INGENIERIA DE SISTEMAS',
      celular_registrado: '984000003',
      email_registrado: 'incorporado@cipcusco.org.pe',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('2026-06-15'),
    });
    validacionesMap.set(4, {
      id: 4,
      campana_id: 1,
      colegiado_id: 1004,
      cip: '444444',
      dni: '44444444',
      nombre_completo: 'MARIA TERCERO TITULAR',
      tipo_asociado: 'Ordinario',
      estado_colegiado: 'Normal',
      capitulo: 'ARQUITECTURA',
      celular_registrado: '984000004',
      email_registrado: 'tercero@cipcusco.org.pe',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('2020-02-01'),
    });
    validacionesMap.set(5, {
      id: 5,
      campana_id: 1,
      colegiado_id: 1005,
      cip: '555555',
      dni: '45555555',
      nombre_completo: 'JORGE TEMPORAL CUSCO',
      tipo_asociado: 'Ordinario',
      estado_colegiado: 'Temporal',
      capitulo: 'INGENIERIA ELECTRICA',
      celular_registrado: '984000005',
      email_registrado: 'temporal@cipcusco.org.pe',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('2021-11-10'),
    });

    const handleQueryRaw = async (query: any) => {
      const sql = sqlText(query);
      const vals = sqlValues(query);

      // Campaña activa
      if (sql.includes('FROM dbo.distintivo_campanas')) {
        return [campanaRow];
      }

      // Resumen SUM(CASE WHEN estado...) de mis tickets
      if (sql.includes('AS disponibles') && sql.includes('FROM dbo.distintivo_usuario_tickets')) {
        const uid = Number(vals[0]);
        const delUsuario = ticketsStore.filter((t) => t.usuario_id === uid);
        return [
          {
            disponibles: delUsuario.filter((t) => t.estado === 'DISPONIBLE').length,
            bloqueados: delUsuario.filter((t) => t.estado === 'BLOQUEADO').length,
            usados: delUsuario.filter((t) => t.estado === 'USADO').length,
          },
        ];
      }

      // Listar mis tickets
      if (sql.includes('FROM dbo.distintivo_usuario_tickets') && sql.includes('ORDER BY') && !sql.includes('TOP 1')) {
        const uid = Number(vals[0]);
        return ticketsStore
          .filter((t) => t.usuario_id === uid)
          .sort((a, b) => (a.numero_orden ?? 999999) - (b.numero_orden ?? 999999) || a.id - b.id);
      }

      // TOP 1 disponible (pre-check o UPDLOCK dentro de tx)
      if (
        sql.includes('FROM dbo.distintivo_usuario_tickets') &&
        sql.includes('TOP 1') &&
        sql.includes("estado = 'DISPONIBLE'")
      ) {
        const uid = Number(vals[0]);
        const disp = ticketsStore
          .filter((t) => t.usuario_id === uid && t.estado === 'DISPONIBLE')
          .sort((a, b) => (a.numero_orden ?? 999999) - (b.numero_orden ?? 999999) || a.id - b.id);
        return disp.length > 0 ? [{ id: disp[0].id, numero_ticket: disp[0].numero_ticket }] : [];
      }

      // Buscar ticket por id
      if (sql.includes('FROM dbo.distintivo_usuario_tickets') && sql.includes('WHERE id =')) {
        const tid = Number(vals[0]);
        const found = ticketsStore.find((t) => t.id === tid);
        return found ? [found] : [];
      }

      // Verificar duplicado de ticket en distintivo_usuario_tickets (por número o lista)
      if (sql.includes('SELECT numero_ticket') && sql.includes('FROM dbo.distintivo_usuario_tickets')) {
        const nums = vals.map((v) => String(v));
        return ticketsStore.filter((t) => nums.includes(t.numero_ticket)).map((t) => ({ numero_ticket: t.numero_ticket }));
      }
      if (sql.includes('SELECT id FROM dbo.distintivo_usuario_tickets') && sql.includes('numero_ticket =')) {
        const num = String(vals[0]);
        const excludeId = Number(vals[1]);
        return ticketsStore.filter((t) => t.numero_ticket === num && t.id !== excludeId).map((t) => ({ id: t.id }));
      }

      // Verificar duplicado en entregas
      if (sql.includes('SELECT numero_vale') && sql.includes('FROM dbo.distintivo_entregas')) {
        const nums = vals.map((v) => String(v));
        return entregasStore
          .filter((e) => nums.includes(e.numero_vale) && e.estado !== 'ANULADO')
          .map((e) => ({ numero_vale: e.numero_vale }));
      }

      // Validación por ID
      if (sql.includes('FROM dbo.distintivo_validaciones') && sql.includes('WHERE id =')) {
        const valId = Number(vals[0]);
        const v = validacionesMap.get(valId);
        return v ? [v] : [];
      }

      // Verificar entrega previa del colegiado o duplicado de vale/padron
      if (sql.includes('FROM dbo.distintivo_entregas') && sql.includes('colegiado_id =')) {
        const colId = Number(vals[1]);
        return entregasStore.filter((e) => e.colegiado_id === colId && e.estado !== 'ANULADO');
      }
      if (sql.includes('FROM dbo.distintivo_entregas') && sql.includes('numero_vale =')) {
        const vale = String(vals[1]);
        return entregasStore.filter((e) => e.numero_vale === vale && e.estado !== 'ANULADO');
      }
      if (sql.includes('FROM dbo.distintivo_entregas') && sql.includes('numero_padron =')) {
        const padron = String(vals[1]);
        const locCheck = sql.includes('AND local_id =') ? Number(vals[2]) : null;
        return entregasStore.filter(
          (e) =>
            e.numero_padron === padron &&
            e.estado !== 'ANULADO' &&
            (locCheck === null || e.local_id === locCheck),
        );
      }

      // Locales y Almacenes
      if (sql.includes('FROM dbo.locales')) {
        const locId = Number(vals[0] || 1);
        if (locId === 2) {
          return [{ id: 2, padronActivo: 1, huelleroActivo: 1, firmaActiva: 1, nombre: 'SICUANI', almacenId: 2 }];
        }
        if (locId === 3) {
          return [{ id: 3, padronActivo: 1, huelleroActivo: 1, firmaActiva: 1, nombre: 'QUILLABAMBA', almacenId: 3 }];
        }
        return [{ id: 1, padronActivo: 0, huelleroActivo: 1, firmaActiva: 1, nombre: 'CUSCO', almacenId: 1 }];
      }
      if (sql.includes('FROM dbo.almacen_ubicaciones') || sql.includes('FROM dbo.almacenes')) {
        const almId = Number(vals[0] || 1);
        return [{ id: almId, nombre: `Almacén #${almId}`, activo: 1 }];
      }
      if (sql.includes('FROM dbo.almacen_stock')) {
        return [{ id: 1, stock_actual: 50 }];
      }

      // Usuarios activos
      if (sql.includes('FROM dbo.usuarios')) {
        const uid = Number(vals[0]) || 1;
        if (uid === 61) return [{ id: 61, local_id: 2, rol: 'CAJERO', nombre_completo: 'Operador Sicuani' }];
        if (uid === 62) return [{ id: 62, local_id: 3, rol: 'CAJERO', nombre_completo: 'Operador Quillabamba' }];
        return [{ id: uid, local_id: 1, rol: 'CAJERO', nombre_completo: 'Operador Central' }];
      }

      // Combos regla (para incorporado 2026)
      if (sql.includes('FROM dbo.almacen_combos') && sql.includes('ORDER BY')) {
        return [
          {
            id: 2,
            codigo: 'COMBO-000001',
            nombre: 'DISTINTIVO 1',
            activo: 1,
            componentes_json: JSON.stringify([{ nombre: 'MORRAL INSTITUCIONAL 2027', cantidad: 1 }]),
          },
          {
            id: 3,
            codigo: 'COMBO-000002',
            nombre: 'DISTINTIVO 2 INCORPORADOS',
            activo: 1,
            componentes_json: JSON.stringify([{ nombre: 'MOCHILA INSTITUCIONAL 2027', cantidad: 1 }]),
          },
        ];
      }
      if (sql.includes('FROM dbo.almacen_combos') && sql.includes('WHERE id =')) {
        const cid = Number(vals[0]);
        return [{ id: cid, codigo: 'COMBO-000002', nombre: 'DISTINTIVO 2 INCORPORADOS', activo: 1 }];
      }
      if (sql.includes('FROM dbo.almacen_combo_componentes')) {
        return [
          {
            productoId: 10,
            cantidad: 1,
            codigo: 'PROD-MOCHILA',
            nombre: 'MOCHILA INSTITUCIONAL 2027',
            productoActivo: 1,
            stockDisponible: 50,
            unidadBaseAbreviatura: 'UND',
          },
        ];
      }

      // Productos del catálogo
      if (sql.includes('FROM dbo.almacen_productos')) {
        return [
          {
            id: 2,
            codigo: 'PROD-MORRAL',
            nombre: 'MORRAL INSTITUCIONAL 2027',
            categoria_id: 1,
            categoria_nombre: 'Distintivo',
            unidad_medida: 'UND',
            unidad_base_abrev: 'UND',
            precio_referencial: 0,
          },
        ];
      }

      // Secuencia DISTINTIVO
      if (sql.includes('FROM dbo.almacen_secuencias')) {
        const n = seqNum++;
        return [{ ultimo_numero: n - 1, prefijo: 'DST', longitud_correlativo: 6, nuevo_num: n }];
      }

      // Autorización a tercero (para caso Tercero)
      if (sql.includes('FROM dbo.distintivo_autorizaciones_tercero')) {
        return [
          {
            id: 77,
            validacion_id: 4,
            colegiado_id: 1004,
            estado: 'VERIFICADO',
            tercero_dni: '49999999',
            tercero_nombre_completo: 'PEDRO APODERADO RUIZ',
            tercero_parentesco: 'Hermano',
            tercero_celular: '984777777',
            carta_poder_base64: `data:image/png;base64,${TINY_PNG_BASE64}`,
            carta_poder_mime: 'image/png',
            carta_poder_nombre: 'carta.png',
            dni_colegiado_base64: `data:image/png;base64,${TINY_PNG_BASE64}`,
            dni_colegiado_mime: 'image/png',
            dni_colegiado_nombre: 'dnicol.png',
            dni_tercero_base64: `data:image/png;base64,${TINY_PNG_BASE64}`,
            dni_tercero_mime: 'image/png',
            dni_tercero_nombre: 'dniter.png',
          },
        ];
      }

      // Firma remota presencial INSERT OUTPUT INSERTED.id
      if (sql.includes('INSERT INTO dbo.distintivo_firmas_remotas')) {
        return [{ id: 500 + entregasStore.length }];
      }

      // INSERT INTO dbo.distintivo_entregas OUTPUT INSERTED.id
      if (sql.includes('INSERT INTO dbo.distintivo_entregas')) {
        const eid = nextEntregaId++;
        // vals en INSERT: campanaId, valId, colId, dni, cip, nombre, capitulo, tipoAsociado, estadoCol,
        // codigo, numeroValeEfectivo, numeroPadron, ...
        const entrega = {
          id: eid,
          codigo: String(vals[0]),
          campana_id: Number(vals[3]),
          validacion_id: Number(vals[4]),
          colegiado_id: Number(vals[6]),
          dni: String(vals[7]),
          cip: String(vals[8]),
          nombre_completo: String(vals[9]),
          numero_vale: String(vals[1]),
          numero_padron: vals[2] ? String(vals[2]) : null,
          local_id: Number(vals[23] ?? 1),
          estado: 'ENTREGADO',
        };
        entregasStore.push(entrega);
        return [{ id: eid }];
      }

      // obtenerEntregaPorId (JOIN final)
      if (sql.includes('FROM dbo.distintivo_entregas e')) {
        const eid = Number(vals[0]);
        const ent = entregasStore.find((e) => e.id === eid);
        if (!ent) return [];
        return [
          {
            id: ent.id,
            codigo: ent.codigo,
            numero_vale: ent.numero_vale,
            numero_padron: ent.numero_padron,
            validacion_id: ent.validacion_id,
            colegiado_id: ent.colegiado_id,
            dni: ent.dni,
            cip: ent.cip,
            nombre_completo: ent.nombre_completo,
            capitulo: 'INGENIERIA',
            tipo_asociado: 'Ordinario',
            estado_colegiado: 'Normal',
            tipo_entrega: 'TITULAR',
            estado: 'ENTREGADO',
            huella_png_base64: TINY_PNG_BASE64,
            firma_base64: null,
            fecha_entrega: new Date(),
            productos_json: '[]',
            combo_id: null,
            combo_codigo: null,
            combo_nombre: null,
          },
        ];
      }

      return [];
    };

    const handleExecuteRaw = async (query: any) => {
      const sql = sqlText(query);
      const vals = sqlValues(query);

      // INSERT INTO dbo.distintivo_usuario_tickets (soporta batch multi-row)
      if (sql.includes('INSERT INTO dbo.distintivo_usuario_tickets')) {
        const STRIDE = 6;
        let inserted = 0;
        for (let i = 0; i + 2 < vals.length; i += STRIDE) {
          const uid = Number(vals[i]);
          const numeroTicket = String(vals[i + 1]);
          const numeroOrden = vals[i + 2] !== null && vals[i + 2] !== undefined ? Number(vals[i + 2]) : null;
          ticketsStore.push({
            id: nextTicketId++,
            usuario_id: uid,
            numero_ticket: numeroTicket,
            numero_orden: numeroOrden,
            estado: 'DISPONIBLE',
            entrega_id: null,
            usado_at: null,
            created_at: new Date(),
            updated_at: new Date(),
          });
          inserted += 1;
        }
        return inserted;
      }

      // UPDATE dbo.distintivo_usuario_tickets SET numero_ticket = ... (usuario o admin)
      if (sql.includes('UPDATE dbo.distintivo_usuario_tickets') && sql.includes('SET numero_ticket =')) {
        const nuevoNum = String(vals[0]);
        const nuevoOrd = vals[1] !== null && vals[1] !== undefined ? Number(vals[1]) : null;
        const tid = Number(vals[2]);
        const isUsuarioScoped = sql.includes('AND usuario_id =');
        const row = isUsuarioScoped
          ? ticketsStore.find((t) => t.id === tid && t.usuario_id === Number(vals[3]) && t.estado === 'DISPONIBLE')
          : ticketsStore.find((t) => t.id === tid);
        if (!row) return 0;
        row.numero_ticket = nuevoNum;
        row.numero_orden = nuevoOrd;
        row.updated_at = new Date();
        return 1;
      }

      // UPDATE dbo.distintivo_usuario_tickets SET estado = ... (admin bloquear/desbloquear)
      if (
        sql.includes('UPDATE dbo.distintivo_usuario_tickets') &&
        sql.includes('SET estado =') &&
        !sql.includes("estado = 'USADO'")
      ) {
        const nuevoEstado = String(vals[0]) as 'DISPONIBLE' | 'BLOQUEADO';
        const tid = Number(vals[1]);
        const row = ticketsStore.find((t) => t.id === tid && t.estado !== 'USADO');
        if (!row) return 0;
        row.estado = nuevoEstado;
        row.updated_at = new Date();
        return 1;
      }

      // UPDATE dbo.distintivo_entregas SET numero_vale = ... (sync admin)
      if (sql.includes('UPDATE dbo.distintivo_entregas') && sql.includes('SET numero_vale =')) {
        const nuevoNum = String(vals[0]);
        const eid = Number(vals[1]);
        const ent = entregasStore.find((e) => e.id === eid);
        if (ent) ent.numero_vale = nuevoNum;
        return 1;
      }

      // DELETE FROM dbo.distintivo_usuario_tickets
      if (sql.includes('DELETE FROM dbo.distintivo_usuario_tickets')) {
        const tid = Number(vals[0]);
        const uid = Number(vals[1]);
        const idx = ticketsStore.findIndex((t) => t.id === tid && t.usuario_id === uid && t.estado === 'DISPONIBLE');
        if (idx === -1) return 0;
        ticketsStore.splice(idx, 1);
        return 1;
      }

      // Marcar ticket USADO en transacción
      if (sql.includes('UPDATE dbo.distintivo_usuario_tickets') && sql.includes("estado = 'USADO'")) {
        const entregaId = Number(vals[0]);
        const tid = Number(vals[1]);
        const row = ticketsStore.find((t) => t.id === tid);
        if (row) {
          row.estado = 'USADO';
          row.entrega_id = entregaId;
          row.usado_at = new Date();
          row.updated_at = new Date();
        }
        return 1;
      }

      return 1;
    };

    prismaMock = {
      $queryRaw: jest.fn(handleQueryRaw),
      $executeRaw: jest.fn(handleExecuteRaw),
      $transaction: jest.fn(async (cb: any) =>
        cb({
          $queryRaw: jest.fn(handleQueryRaw),
          $executeRaw: jest.fn(handleExecuteRaw),
        }),
      ),
    };
    legacyMock = { runReadOnlyQuery: jest.fn().mockResolvedValue([]) };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    emailMock = {
      enviarConfirmacionEntrega: jest.fn().mockResolvedValue({ sent: true, error: null }),
      enviarCodigoAutorizacionTercero: jest.fn().mockResolvedValue({ sent: true, error: null }),
    };
    configMock = { get: jest.fn() };

    service = new DistintivoService(
      prismaMock as any,
      legacyMock as any,
      auditMock as any,
      emailMock as any,
      configMock as any,
    );
  });

  it('permite registrar por rango e individual, editar/eliminar DISPONIBLE y bloquea editar/eliminar cuando ya fue USADO', async () => {
    // 1. Registrar rango 001..003
    const regRango = await service.registrarMisTickets(
      { modo: 'RANGO', desde: '001', hasta: '003' },
      '10',
    );
    expect(regRango.registrados).toBe(3);
    expect(regRango.primero).toBe('001');
    expect(regRango.ultimo).toBe('003');

    const resumenRango = await service.listarMisTickets('10');
    expect(resumenRango.disponiblesCount).toBe(3);
    expect(resumenRango.siguienteTicket?.numeroTicket).toBe('001');

    // 2. Registrar individuales 105 y 108
    const regInd = await service.registrarMisTickets(
      { modo: 'INDIVIDUAL', numeros: ['105', '108'] },
      '10',
    );
    expect(regInd.registrados).toBe(2);

    const resumenInd = await service.listarMisTickets('10');
    expect(resumenInd.disponiblesCount).toBe(5);

    // 3. Editar ticket DISPONIBLE (108 -> 109)
    const ticket108 = resumenInd.items.find((t) => t.numeroTicket === '108')!;
    const editRes = await service.actualizarMiTicket(ticket108.id, { numeroTicket: '109' }, '10');
    expect(editRes.numeroTicket).toBe('109');

    const trasEditar = await service.listarMisTickets('10');
    expect(trasEditar.items.some((t) => t.numeroTicket === '109')).toBe(true);
    expect(trasEditar.items.some((t) => t.numeroTicket === '108')).toBe(false);

    // 4. Eliminar ticket DISPONIBLE (109)
    const delRes = await service.eliminarMiTicket(ticket108.id, '10');
    expect(delRes.eliminado).toBe(true);

    const trasEliminar = await service.listarMisTickets('10');
    expect(trasEliminar.disponiblesCount).toBe(4);

    // 5. Usar ticket 001 en una entrega automática (Ordinario)
    const entrega = await service.registrarEntrega(
      {
        validacionId: 1,
        tipoEntrega: 'TITULAR',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '10',
    );
    expect(entrega.numeroVale).toBe('001');

    // 6. Intentar editar o eliminar el ticket 001 (ya USADO) -> ConflictException
    const resumenActual = await service.listarMisTickets('10');
    const ticket001 = resumenActual.items.find((t) => t.numeroTicket === '001')!;
    expect(ticket001.estado).toBe('USADO');
    expect(resumenActual.disponiblesCount).toBe(3);
    expect(resumenActual.siguienteTicket?.numeroTicket).toBe('002');

    await expect(
      service.actualizarMiTicket(ticket001.id, { numeroTicket: '999' }, '10'),
    ).rejects.toThrow(ConflictException);

    await expect(
      service.eliminarMiTicket(ticket001.id, '10'),
    ).rejects.toThrow(ConflictException);
  });

  it('asigna tickets automáticamente en secuencia para ORDINARIO, VITALICIO, INCORPORADO 2026, TERCERO y TEMPORAL', async () => {
    // Registrar exactamente 5 tickets por rango para el operador 20
    await service.registrarMisTickets({ modo: 'RANGO', desde: '001', hasta: '005' }, '20');

    // Caso 1: ORDINARIO (Titular, sin N° de Padrón en sede central) -> Ticket 001
    const e1 = await service.registrarEntrega(
      {
        validacionId: 1,
        tipoEntrega: 'TITULAR',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '20',
    );
    expect(e1.numeroVale).toBe('001');

    // Caso 2: VITALICIO (Titular, N° de Padrón obligatorio, firma física) -> Ticket 002
    const e2 = await service.registrarEntrega(
      {
        validacionId: 2,
        tipoEntrega: 'TITULAR',
        numeroPadron: '000501',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '20',
    );
    expect(e2.numeroVale).toBe('002');
    expect(e2.numeroPadron).toBe('000501');

    // Caso 3: INCORPORADO 2026 (Ene-Nov 2026, Combo COMBO-000002 con Mochila) -> Ticket 003
    const e3 = await service.registrarEntrega(
      {
        validacionId: 3,
        tipoEntrega: 'TITULAR',
        almacenId: 1,
        comboId: 3,
        comboCantidad: 1,
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      } as any,
      '20',
    );
    expect(e3.numeroVale).toBe('003');

    // Caso 4: TERCERO CON CARTA PODER (Autorización verificada + 3 documentos) -> Ticket 004
    const e4 = await service.registrarEntrega(
      {
        validacionId: 4,
        tipoEntrega: 'TERCERO',
        autorizacionTerceroId: 77,
        terceroDni: '49999999',
        terceroNombreCompleto: 'PEDRO APODERADO RUIZ',
        terceroParentesco: 'Hermano',
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '20',
    );
    expect(e4.numeroVale).toBe('004');

    // Caso 5: TEMPORAL (Habilitado con pago vigente) -> Ticket 005
    const e5 = await service.registrarEntrega(
      {
        validacionId: 5,
        tipoEntrega: 'TITULAR',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '20',
    );
    expect(e5.numeroVale).toBe('005');

    // Verificar que los 5 tickets están USADOS y quedan 0 disponibles
    const estadoFinal = await service.listarMisTickets('20');
    expect(estadoFinal.disponiblesCount).toBe(0);
    expect(estadoFinal.usadosCount).toBe(5);
    expect(estadoFinal.siguienteTicket).toBeNull();

    // Caso 6: Sin tickets disponibles, intentar una nueva entrega debe rechazar
    validacionesMap.set(6, {
      ...validacionesMap.get(1),
      id: 6,
      colegiado_id: 1006,
      cip: '666666',
      dni: '46666666',
    });
    await expect(
      service.registrarEntrega(
        {
          validacionId: 6,
          tipoEntrega: 'TITULAR',
          huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          productos: [{ productoId: 2, cantidad: 1 }],
        } as any,
        '20',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('permite al Administrador editar y bloquear/desbloquear tickets, saltando los bloqueados en la asignación automática', async () => {
    await service.registrarMisTickets({ modo: 'RANGO', desde: '010', hasta: '012' }, '30');
    const inicial = await service.listarMisTickets('30');
    const t010 = inicial.items.find((t) => t.numeroTicket === '010')!;
    const t011 = inicial.items.find((t) => t.numeroTicket === '011')!;

    // Admin bloquea el ticket 010 -> siguiente disponible debe ser 011
    const bloqRes = await service.cambiarEstadoTicketAdmin(t010.id, { estado: 'BLOQUEADO' }, '1');
    expect(bloqRes.estado).toBe('BLOQUEADO');

    const trasBloq = await service.listarMisTickets('30');
    expect(trasBloq.disponiblesCount).toBe(2);
    expect(trasBloq.bloqueadosCount).toBe(1);
    expect(trasBloq.siguienteTicket?.numeroTicket).toBe('011');

    // Admin edita el ticket 011 -> 009
    const editAdmin = await service.actualizarTicketAdmin(t011.id, { numeroTicket: '009' }, '1');
    expect(editAdmin.numeroTicket).toBe('009');

    // La entrega automática debe saltar el bloqueado (010) y asignar 009
    const entrega = await service.registrarEntrega(
      {
        validacionId: 1,
        tipoEntrega: 'TITULAR',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '30',
    );
    expect(entrega.numeroVale).toBe('009');

    // Admin NO puede bloquear un ticket ya USADO (009)
    await expect(
      service.cambiarEstadoTicketAdmin(t011.id, { estado: 'BLOQUEADO' }, '1'),
    ).rejects.toThrow(ConflictException);
  });

  it('permite guardar entrega de colegiado Ordinario y Vitalicio sin correo ni celular sin exigir observación obligatoria', async () => {
    await service.registrarMisTickets({ modo: 'INDIVIDUAL', numeros: ['777', '778'] }, '40');
    validacionesMap.set(7, {
      id: 7,
      campana_id: 1,
      colegiado_id: 1007,
      cip: '777777',
      dni: '47777777',
      nombre_completo: 'PEDRO SIN CONTACTO',
      tipo_asociado: 'Ordinario',
      estado_colegiado: 'Normal',
      capitulo: 'INGENIERIA CIVIL',
      celular_registrado: '',
      email_registrado: '',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('2020-05-10'),
    });
    validacionesMap.set(8, {
      id: 8,
      campana_id: 1,
      colegiado_id: 1008,
      cip: '888888',
      dni: '48888888',
      nombre_completo: 'VITALICIO SIN CONTACTO',
      tipo_asociado: 'Vitalicio',
      estado_colegiado: 'Normal',
      capitulo: 'INGENIERIA CIVIL',
      celular_registrado: '',
      email_registrado: '',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('1990-05-10'),
    });

    // Ordinario sin correo, sin celular y sin observación -> permite guardar
    const entregaOrd = await service.registrarEntrega(
      {
        validacionId: 7,
        tipoEntrega: 'TITULAR',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '40',
    );
    expect(entregaOrd.numeroVale).toBe('777');
    expect(entregaOrd.celularColegiado).toBeNull();
    expect(entregaOrd.emailColegiado).toBe('');

    // Vitalicio sin correo, sin celular y sin observación -> permite guardar
    const entregaVit = await service.registrarEntrega(
      {
        validacionId: 8,
        tipoEntrega: 'TITULAR',
        numeroPadron: '001',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '40',
    );
    expect(entregaVit.numeroVale).toBe('778');
    expect(entregaVit.celularColegiado).toBeNull();
    expect(entregaVit.emailColegiado).toBe('');
  });

  it('cubre TRANSFERIDO_A_CUSCO e INCORPORADO <= 2025 con tickets automáticos, y garantiza que colegiados NO elegibles no consumen tickets', async () => {
    await service.registrarMisTickets({ modo: 'RANGO', desde: '801', hasta: '803' }, '50');

    // Elegible A: TRANSFERIDO_A_CUSCO (asignado a nuestro colegio) -> Ticket 801
    validacionesMap.set(8, {
      id: 8,
      campana_id: 1,
      colegiado_id: 1008,
      cip: '888888',
      dni: '48888888',
      nombre_completo: 'ANA TRANSFERIDA A CUSCO',
      tipo_asociado: 'Ordinario',
      estado_colegiado: 'Transferido a Cusco',
      capitulo: 'INGENIERIA CIVIL',
      celular_registrado: '984000008',
      email_registrado: 'ana@cipcusco.org.pe',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('2022-04-10'),
    });
    const entTransfCusco = await service.registrarEntrega(
      {
        validacionId: 8,
        tipoEntrega: 'TITULAR',
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        productos: [{ productoId: 2, cantidad: 1 }],
      } as any,
      '50',
    );
    expect(entTransfCusco.numeroVale).toBe('801');

    // Elegible B: INCORPORADO <= 2025 (COMBO-000001) -> Ticket 802
    validacionesMap.set(9, {
      id: 9,
      campana_id: 1,
      colegiado_id: 1009,
      cip: '999999',
      dni: '49999991',
      nombre_completo: 'ROSA INCORPORADA 2025',
      tipo_asociado: 'Ordinario',
      estado_colegiado: 'Normal',
      capitulo: 'INGENIERIA DE MINAS',
      celular_registrado: '984000009',
      email_registrado: 'rosa@cipcusco.org.pe',
      elegible: 1,
      local_id: 1,
      fecha_ingreso_colegiado: new Date('2025-10-15'),
    });
    const entInc2025 = await service.registrarEntrega(
      {
        validacionId: 9,
        tipoEntrega: 'TITULAR',
        almacenId: 1,
        comboId: 2,
        comboCantidad: 1,
        huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      } as any,
      '50',
    );
    expect(entInc2025.numeroVale).toBe('802');

    // No elegibles (FALLECIDO, TRANSFERIDO saliente, FRACCIONAMIENTO, MULTA_PENDIENTE, INCORPORADO >= 2026-12-01)
    // Ninguno debe permitir guardar ni consumir el ticket 803
    const casosBloqueados = [
      { id: 10, cip: '101010', dni: '40101010', nombre: 'COLEGIADO FALLECIDO', estado: 'Fallecido', condicion: 'FALLECIDO' },
      { id: 11, cip: '111011', dni: '40111011', nombre: 'COLEGIADO TRANSFERIDO', estado: 'Transferido', condicion: 'TRANSFERIDO' },
      { id: 12, cip: '121012', dni: '40121012', nombre: 'COLEGIADO FRACCIONAMIENTO', estado: 'Normal', condicion: 'FRACCIONAMIENTO' },
      { id: 13, cip: '131013', dni: '40131013', nombre: 'COLEGIADO MULTA', estado: 'Normal', condicion: 'MULTA_PENDIENTE' },
      { id: 14, cip: '141014', dni: '40141014', nombre: 'INCORPORADO DIC 2026', estado: 'Normal', condicion: 'INCORPORADO_FUERA_CORTE' },
    ];

    for (const c of casosBloqueados) {
      validacionesMap.set(c.id, {
        id: c.id,
        campana_id: 1,
        colegiado_id: 1000 + c.id,
        cip: c.cip,
        dni: c.dni,
        nombre_completo: c.nombre,
        tipo_asociado: 'Ordinario',
        estado_colegiado: c.estado,
        condicion_detectada: c.condicion,
        capitulo: 'INGENIERIA CIVIL',
        celular_registrado: '984000099',
        email_registrado: 'test@cipcusco.org.pe',
        elegible: 0,
        local_id: 1,
        fecha_ingreso_colegiado: c.id === 14 ? new Date('2026-12-05') : new Date('2020-01-01'),
      });

      await expect(
        service.registrarEntrega(
          {
            validacionId: c.id,
            tipoEntrega: 'TITULAR',
            huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
            productos: [{ productoId: 2, cantidad: 1 }],
          } as any,
          '50',
        ),
      ).rejects.toThrow();
    }

    // Verificar que el ticket 803 sigue DISPONIBLE (ningún bloqueado lo consumió)
    const resumen50 = await service.listarMisTickets('50');
    expect(resumen50.disponiblesCount).toBe(1);
    expect(resumen50.usadosCount).toBe(2);
    expect(resumen50.siguienteTicket?.numeroTicket).toBe('803');
  });

  it('valida y rechaza al ingresar/registrar tickets que ya existen o ya fueron entregados', async () => {
    await service.registrarMisTickets({ modo: 'RANGO', desde: '900', hasta: '902' }, '60');

    // Pre-validación en vivo debe detectar que 901 ya está ocupado
    const valRango = await service.validarMisTicketsDisponibles({
      modo: 'RANGO',
      desde: '901',
      hasta: '904',
    });
    expect(valRango.disponible).toBe(false);
    expect(valRango.ocupados).toContain('901');
    expect(valRango.ocupados).toContain('902');

    // Intentar registrar rango solapado debe rechazar con ConflictException
    await expect(
      service.registrarMisTickets({ modo: 'RANGO', desde: '901', hasta: '904' }, '60'),
    ).rejects.toThrow(ConflictException);

    // Pre-validación de rango libre -> disponible: true
    const valLibre = await service.validarMisTicketsDisponibles({
      modo: 'RANGO',
      desde: '903',
      hasta: '905',
    });
    expect(valLibre.disponible).toBe(true);
    expect(valLibre.totalCandidatos).toBe(3);
  });

  it('permite registrar N° de Padrón del 1 al 10 de forma independiente en Sicuani y Quillabamba sin chocar entre sedes', async () => {
    // Registrar tickets automáticos para operador de Sicuani (61) y Quillabamba (62)
    await service.registrarMisTickets({ modo: 'RANGO', desde: '1001', hasta: '1010' }, '61');
    await service.registrarMisTickets({ modo: 'RANGO', desde: '2001', hasta: '2010' }, '62');

    // 1. Registrar padrón 1..10 en SICUANI (local_id = 2)
    for (let n = 1; n <= 10; n++) {
      const valId = 100 + n;
      validacionesMap.set(valId, {
        ...validacionesMap.get(1),
        id: valId,
        colegiado_id: 2000 + n,
        cip: String(200000 + n),
        dni: String(42000000 + n),
        nombre_completo: `COLEGIADO SICUANI ${n}`,
        local_id: 2,
      });

      const disp = await service.validarNumeroPadronDisponible(String(n), 2, '61');
      expect(disp.disponible).toBe(true);

      const ent = await service.registrarEntrega(
        {
          validacionId: valId,
          localId: 2,
          tipoEntrega: 'TITULAR',
          numeroPadron: String(n),
          huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          productos: [{ productoId: 2, cantidad: 1 }],
        } as any,
        '61',
      );
      expect(ent.numeroPadron).toBe(String(n));
      expect(ent.numeroVale).toBe(String(1000 + n));
    }

    // 2. Registrar padrón 1..10 en QUILLABAMBA (local_id = 3) -> debe permitir del 1 al 10 independientemente
    for (let n = 1; n <= 10; n++) {
      const valId = 200 + n;
      validacionesMap.set(valId, {
        ...validacionesMap.get(1),
        id: valId,
        colegiado_id: 3000 + n,
        cip: String(300000 + n),
        dni: String(43000000 + n),
        nombre_completo: `COLEGIADO QUILLABAMBA ${n}`,
        local_id: 3,
      });

      const disp = await service.validarNumeroPadronDisponible(String(n), 3, '62');
      expect(disp.disponible).toBe(true);

      const ent = await service.registrarEntrega(
        {
          validacionId: valId,
          localId: 3,
          tipoEntrega: 'TITULAR',
          numeroPadron: String(n),
          huellaPngBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          productos: [{ productoId: 2, cantidad: 1 }],
        } as any,
        '62',
      );
      expect(ent.numeroPadron).toBe(String(n));
      expect(ent.numeroVale).toBe(String(2000 + n));
    }

    // 3. Intentar repetir padrón "1" dentro de Quillabamba debe rechazar
    const dupQuill = await service.validarNumeroPadronDisponible('1', 3, '62');
    expect(dupQuill.disponible).toBe(false);

    // 4. Sede Central (CUSCO, local_id = 1) sigue intacta con padrón "1" libre
    const dispCentral = await service.validarNumeroPadronDisponible('1', 1, '1');
    expect(dispCentral.disponible).toBe(true);
  });

  it('permite que un mismo tercero realice N recojos para distintos colegiados validando cada Carta Poder', async () => {
    await service.registrarMisTickets({ modo: 'RANGO', desde: '3001', hasta: '3003' }, '70');

    // Mismo tercero (DNI 49999999) recoge para 3 colegiados distintos con su respectiva Carta Poder
    for (let i = 1; i <= 3; i++) {
      const valId = 300 + i;
      validacionesMap.set(valId, {
        ...validacionesMap.get(1),
        id: valId,
        colegiado_id: 4000 + i,
        cip: String(400000 + i),
        dni: String(44000000 + i),
        nombre_completo: `COLEGIADO PODER ${i}`,
        local_id: 1,
      });

      const ent = await service.registrarEntrega(
        {
          validacionId: valId,
          tipoEntrega: 'TERCERO',
          terceroDni: '49999999',
          terceroNombre: 'PEDRO APODERADO RUIZ',
          terceroParentesco: 'Compañero',
          cartaPoderBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          cartaPoderNombre: `carta-${i}.png`,
          dniColegiadoBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          dniColegiadoNombre: `dnicol-${i}.png`,
          dniTerceroBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          dniTerceroNombre: 'dniter.png',
          productos: [{ productoId: 2, cantidad: 1 }],
        } as any,
        '70',
      );
      expect(ent.numeroVale).toBe(String(3000 + i));
    }

    // Si falta la Carta Poder para un 4to colegiado -> rechaza
    validacionesMap.set(304, {
      ...validacionesMap.get(1),
      id: 304,
      colegiado_id: 4004,
      cip: '400004',
      dni: '44000004',
      nombre_completo: 'COLEGIADO SIN CARTA',
      local_id: 1,
    });
    await expect(
      service.registrarEntrega(
        {
          validacionId: 304,
          tipoEntrega: 'TERCERO',
          numeroVale: '3099',
          terceroDni: '49999999',
          terceroNombre: 'PEDRO APODERADO RUIZ',
          dniColegiadoBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          dniTerceroBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          productos: [{ productoId: 2, cantidad: 1 }],
        } as any,
        '70',
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
