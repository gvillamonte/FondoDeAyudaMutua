/**
 * Script de diagnóstico para el guardado de Distintivo (local o servidor).
 * Uso: cd backend && node diagnostico-guardar-distintivo.js
 */
require('dotenv').config();
const http = require('http');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const PORT = Number(process.env.PORT || 3001);

function httpReq(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: 'localhost',
        port: PORT,
        path: `/api${path}`,
        method,
        headers: {
          ...(data
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data),
              }
            : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
      (res) => {
        let buf = '';
        res.on('data', (c) => (buf += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, bytes: Buffer.byteLength(buf), body: JSON.parse(buf) });
          } catch {
            resolve({ status: res.statusCode, bytes: Buffer.byteLength(buf), body: buf });
          }
        });
      },
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  console.log('=== DIAGNÓSTICO DE GUARDADO DISTINTIVO ===');

  const tDb = Date.now();
  const locales = await prisma.$queryRawUnsafe(
    'SELECT id, codigo, nombre, almacen_id, huellero_activo, firma_activa FROM dbo.locales ORDER BY id',
  );
  console.log(`1. Conexión APP_DB (${Date.now() - tDb}ms) — Locales:`);
  console.table(locales);

  const campanas = await prisma.$queryRawUnsafe(
    'SELECT id, codigo, nombre, activo FROM dbo.distintivo_campanas WHERE activo = 1',
  );
  console.log('2. Campaña activa:', campanas[0] || 'NINGUNA');

  const seq = await prisma.$queryRawUnsafe(
    "SELECT clave, prefijo, ultimo_numero FROM dbo.almacen_secuencias WHERE clave = 'DISTINTIVO'",
  );
  console.log('3. Secuencia DISTINTIVO:', seq[0] || 'NO INICIALIZADA');

  const stockResumen = await prisma.$queryRawUnsafe(
    `SELECT c.id AS combo_id, c.codigo AS combo_codigo, c.nombre AS combo_nombre,
            p.id AS producto_id, p.nombre AS producto, ISNULL(s.stock_actual, 0) AS stock_almacen_1
     FROM dbo.almacen_combos c
     INNER JOIN dbo.almacen_combo_componentes cc ON cc.combo_id = c.id
     INNER JOIN dbo.almacen_productos p ON p.id = cc.producto_id
     LEFT JOIN dbo.almacen_stock s ON s.producto_id = p.id AND s.almacen_id = 1
     WHERE c.activo = 1
     ORDER BY c.id, p.id`,
  );
  console.log('4. Stock actual en Almacén 1 por componente de Combo:');
  console.table(stockResumen);

  const u = await prisma.$queryRawUnsafe('SELECT TOP 1 id, username FROM dbo.usuarios WHERE activo = 1');
  if (!u[0]) {
    console.log('No hay usuarios activos para prueba HTTP.');
    return;
  }
  const token = jwt.sign(
    { sub: String(u[0].id), username: u[0].username, rol: 'ADMINISTRADOR' },
    process.env.JWT_SECRET,
    { expiresIn: '5m' },
  );

  const tHealth = Date.now();
  const health = await httpReq('GET', '/health');
  console.log(`5. Backend /api/health (${Date.now() - tHealth}ms): HTTP ${health.status}`);

  const tVal = Date.now();
  const valRes = await httpReq('POST', '/distintivo/validar', { termino: '153403' }, token);
  const valId = valRes.body?.data?.validacionId;
  const combo = valRes.body?.data?.comboAsignado;
  console.log(
    `6. POST /distintivo/validar (${Date.now() - tVal}ms): HTTP ${valRes.status}, validacionId=${valId}, combo=${combo?.codigo}`,
  );
  if (!valId || !combo?.id) return;

  // Guardar stock previo y asegurar stock = 1 temporal para la prueba
  const compRows = await prisma.$queryRawUnsafe(
    `SELECT producto_id FROM dbo.almacen_combo_componentes WHERE combo_id = ${Number(combo.id)}`,
  );
  const stkBefore = await prisma.$queryRawUnsafe(
    'SELECT producto_id, stock_actual FROM dbo.almacen_stock WHERE almacen_id = 1',
  );
  const stkMap = new Map(stkBefore.map((s) => [Number(s.producto_id), Number(s.stock_actual)]));
  for (const c of compRows) {
    const pid = Number(c.producto_id);
    if (stkMap.has(pid)) {
      await prisma.$executeRawUnsafe(
        `UPDATE dbo.almacen_stock SET stock_actual = 1 WHERE almacen_id = 1 AND producto_id = ${pid}`,
      );
    } else {
      await prisma.$executeRawUnsafe(
        `INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual) VALUES (1, ${pid}, 1)`,
      );
    }
  }

  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const tSave = Date.now();
  const entRes = await httpReq(
    'POST',
    '/distintivo/entregas',
    {
      numeroVale: 'DIAG-VALE-001',
      validacionId: valId,
      localId: 1,
      firmaBase64: tinyPng,
      almacenId: 1,
      comboId: Number(combo.id),
      comboCantidad: 1,
    },
    token,
  );
  console.log(
    `7. POST /distintivo/entregas TITULAR (${Date.now() - tSave}ms, ${entRes.bytes} bytes): HTTP ${entRes.status}`,
    entRes.status === 201 ? `codigo=${entRes.body?.data?.codigo}` : entRes.body?.message,
  );

  const entId = entRes.body?.data?.id;
  if (entId) {
    await prisma.$executeRawUnsafe(`DELETE FROM dbo.distintivo_notificaciones WHERE entrega_id = ${Number(entId)}`);
    await prisma.$executeRawUnsafe(`DELETE FROM dbo.distintivo_entrega_items WHERE entrega_id = ${Number(entId)}`);
    await prisma.$executeRawUnsafe(
      `DELETE FROM dbo.almacen_movimientos WHERE referencia_tipo = 'DISTINTIVO' AND referencia_id = ${Number(entId)}`,
    );
    await prisma.$executeRawUnsafe(`DELETE FROM dbo.distintivo_entregas WHERE id = ${Number(entId)}`);
    if (entRes.body?.data?.firmaRemotaId) {
      await prisma.$executeRawUnsafe(
        `DELETE FROM dbo.distintivo_firmas_remotas WHERE id = ${Number(entRes.body.data.firmaRemotaId)}`,
      );
    }
  }
  for (const c of compRows) {
    const pid = Number(c.producto_id);
    if (stkMap.has(pid)) {
      await prisma.$executeRawUnsafe(
        `UPDATE dbo.almacen_stock SET stock_actual = ${stkMap.get(pid)} WHERE almacen_id = 1 AND producto_id = ${pid}`,
      );
    } else {
      await prisma.$executeRawUnsafe(`DELETE FROM dbo.almacen_stock WHERE almacen_id = 1 AND producto_id = ${pid}`);
    }
  }
  await prisma.$executeRawUnsafe(`DELETE FROM dbo.distintivo_notificaciones WHERE validacion_id = ${Number(valId)}`);
  await prisma.$executeRawUnsafe(`DELETE FROM dbo.distintivo_validaciones WHERE id = ${Number(valId)}`);
  console.log('8. Limpieza y restauración de stock completadas.');
})()
  .catch((err) => {
    console.error('ERROR EN DIAGNÓSTICO:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
