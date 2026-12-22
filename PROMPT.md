# Prompt Mejorado: Popup de Gestión de Tickets por Rol (con Regresión e Integración)

## 1. Contexto Técnico
- **Proyecto:** Sistema de Beneficios Colegiales (CIP Cusco) — Backend NestJS + Frontend Next.js + SQL Server (`dbo.distintivo_usuario_tickets`).
- **Roles involucrados:**
  - **Usuario estándar (operador):** cualquier rol distinto de administrador (`ALMACENERO`, `MESA_PARTES`, `CAJERO`, etc.).
  - **Administrador:** roles `ADMINISTRADOR` y `SUPER_ADMINISTRADOR`.

## 2. Objetivo
Implementar y validar un popup (modal) de gestión de tickets en el módulo de entregas de distintivo con comportamiento diferenciado según el rol del usuario autenticado, aplicando control de acceso estricto tanto en frontend como en backend, más pruebas automatizadas de regresión e integración.

## 3. Requisitos Funcionales

### 3.1. Visualización (Usuario Estándar)
- El popup debe mostrar:
  1. **Vista agrupada por rangos** (lotes registrados por rango, ej. `001 – 050`, con total, disponibles y usados).
  2. **Vista individual** de tickets unitarios registrados por el usuario.
- No debe mostrar controles de edición para el usuario estándar.

### 3.2. Reglas de Eliminación y Edición (Usuario Estándar)
- **Edición prohibida:** Una vez registrado un ticket o rango, el usuario estándar **no puede editarlo** bajo ninguna circunstancia (botón oculto en UI y endpoint bloqueado con `403 Forbidden` en backend).
- **Eliminación permitida solo si no está en uso:**
  - La única acción destructiva permitida al usuario estándar es **eliminar** un rango completo o ticket unitario, **siempre y cuando ningún ticket del rango/unitario haya sido utilizado (`estado = 'USADO'`)**.
  - Si al menos un ticket del rango ya fue utilizado, la eliminación debe quedar bloqueada tanto en frontend como en backend (`409 Conflict`).
- **Confirmación obligatoria escribiendo `"eliminar"`:**
  - Al presionar **Eliminar**, debe abrirse un diálogo/mensaje explícito de confirmación antes de ejecutar la acción.
  - El usuario debe escribir exactamente la palabra **`eliminar`** (validación en campo de texto; sin distinción o con validación clara documentada) para habilitar y ejecutar la eliminación.
  - Si el campo está vacío o contiene cualquier otro texto, el botón de confirmar permanece deshabilitado / la acción no se ejecuta y se muestra aviso.

### 3.3. Privilegios de Administrador (`ADMINISTRADOR` y `SUPER_ADMINISTRADOR`)
- Acceso completo en UI y backend para:
  - Visualizar tickets de cualquier usuario (por rango e individual).
  - Crear, **editar** (sincronizando `numero_vale` en `dbo.distintivo_entregas` si ya fue usado), **bloquear/desbloquear** y **eliminar** tickets sin las restricciones del usuario estándar.
- Toda mutación debe quedar registrada en `dbo.audit_logs`.

## 4. Restricciones Estrictas
- ❌ Prohibido permitir edición de tickets a usuarios estándar (UI + API `RolesGuard`).
- ❌ Prohibido eliminar sin modal de confirmación previo.
- ❌ Prohibido ejecutar la eliminación si el usuario no escribe exactamente `"eliminar"`.
- ✅ Separación clara de permisos por rol en frontend y backend.
- ✅ Mantener consistencia entre la vista agrupada por rangos y la vista individual tras cada operación.

## 5. Pruebas Requeridas

### 5.1. Pruebas de Regresión
1. **Agrupación por rangos:** sigue mostrando correctamente los rangos y contadores tras los cambios.
2. **Vista individual:** sigue mostrando tickets unitarios sin alteraciones.
3. **Bloqueo de edición (usuario estándar):** el usuario estándar sigue sin ver ni poder ejecutar edición.
4. **Confirmación con `"eliminar"`:** no elimina con texto vacío o distinto de `"eliminar"`; sí elimina al escribir exactamente `"eliminar"`.
5. **Privilegios de administrador:** `ADMINISTRADOR` / `SUPER_ADMINISTRADOR` conservan visualización, creación, edición, bloqueo y eliminación.
6. **Ciclo del popup:** abre, cierra y renderiza sin errores en ambos roles.

### 5.2. Pruebas de Integración
1. **RBAC Backend ↔ Frontend (usuario estándar):** intento directo de `PATCH` de edición por usuario estándar es rechazado por el backend (`403 Forbidden`) y el frontend muestra el error.
2. **Flujo completo de eliminación (usuario estándar):** seleccionar rango/unitario sin uso → clic en Eliminar → modal de confirmación → escribir `"eliminar"` → confirmar → `DELETE` exitoso → lista por rangos e individual actualizadas.
3. **Flujo de confirmación fallida:** escribir texto distinto a `"eliminar"` o dejar vacío → no se envía `DELETE` / no se elimina el registro.
4. **Bloqueo de rango en uso:** si un ticket del rango ya tiene `estado = 'USADO'`, el backend rechaza el `DELETE` (`409 Conflict`).
5. **Flujo completo de Administrador:** crear, editar número de ticket, bloquear y eliminar → cambios reflejados inmediatamente en rangos, vista individual y auditoría.

## 6. Criterios de Aceptación y Entregables
- Código backend (NestJS DTOs, Controller con `RolesGuard`, Service con Audit Log) y frontend (Next.js modal + confirmación por texto `"eliminar"`).
- Suite de pruebas Jest pasando (`npm test` / `npx jest`) y verificación de tipos (`tsc --noEmit` en backend y `npm run typecheck` en frontend) sin errores.
