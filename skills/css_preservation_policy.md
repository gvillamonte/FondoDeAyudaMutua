# SKILL: CSS Preservation Policy & Anti-Regression Design Standard

## OBJETIVO Y PRINCIPIO RECTOR
Garantizar la estabilidad visual absoluta de la interfaz del Sistema CIP. **QUEDA ESTRICTAMENTE PROHIBIDO MODIFICAR, SOBREESCRIBIR O BORRAR ARCHIVOS CSS GLOBALES** (`globals.css`, `tailwind.config.ts`, resets, o reglas base) salvo orden expresa, unívoca y literal del usuario.

---

## 1. CAUSA RAÍZ DE POR QUÉ SE MALOGRA EL CSS EN NEXT.JS

### ⚠️ El conflicto crítico: `next dev` vs `next build`
Next.js utiliza dos motores de compilación incompatibles que comparten la misma carpeta de salida (`frontend/.next`):
1. **Modo Desarrollo (`next dev`):** Compila módulos dinámicamente con Webpack HMR (Hot Module Replacement), sirviendo fragmentos de CSS y JS en caliente (ej: `app-layout.css`, `./1682.js`).
2. **Modo Producción (`next build`):** Borra y sobreescribe completamente `.next` generando hashes inmutables de producción (ej: `2117-7f6861cb2865e849.js`).

**¿Qué ocurre cuando el agente ejecuta `npm run build` en local?**
- Si el usuario tiene su servidor local (`npm run dev`) corriendo en el puerto 3000, ejecutar `next build` en una terminal en segundo plano **destruye los chunks de CSS y JavaScript que el navegador estaba consumiendo**.
- Al recargar la página, el navegador solicita los archivos de estilo antiguos que ya no existen en disco, produciendo:
  - Error HTTP 404 en hojas de estilo de Tailwind.
  - Interfaz sin estilos (FOUC: Flash of Unstyled Content).
  - Error fatal `Cannot find module './1682.js'`.
  - Pantalla en blanco (White Screen of Death).

---

## 2. REGLAS MANDATORIAS Y PROHIBICIONES

### ❌ PROHIBICIONES ESTRICTAS
1. **NUNCA EJECUTAR `npm run build` NI `next build` EN LOCAL:**
   - La verificación de código en frontend **NO SE HACE CON `next build`**.
   - Para verificar tipos, sintaxis y JSX sin tocar la caché de CSS, usar exclusivamente:
     ```bash
     npm --prefix frontend run typecheck
     ```
   - Solo se ejecuta `next build` en el servidor remoto de despliegue (`18.191.81.201`) durante el CI/CD, nunca en la máquina de desarrollo.

2. **NO TOCAR `frontend/src/app/globals.css`:**
   - No alterar las variables CSS en `:root` (`--color-primary`, `--color-bg`, etc.).
   - No eliminar ni modificar las reglas de protección contra desbordamiento de SVGs (`svg { ... }`, `svg.animate-spin`).
   - No modificar las clases utilitarias de `@layer components` (`.btn-primary`, `.card`, `.input-field`, etc.).

3. **NO TOCAR `frontend/tailwind.config.ts`:**
   - La paleta y extensiones temáticas están congeladas en `#8f0404`.

---

## 3. PROCEDIMIENTO DE AUTORREPARACIÓN DE CSS

Si por cualquier motivo el CSS se desconfigura o la pantalla queda en blanco:
1. **Detener el proceso local desincronizado:**
   ```powershell
   Get-Process -Name node | Where-Object { $_.MainWindowTitle -like "*3000*" } | Stop-Process -Force
   ```
2. **Eliminar la carpeta de caché `.next`:**
   ```powershell
   if (Test-Path "frontend\.next") { Remove-Item -Recurse -Force "frontend\.next" }
   ```
3. **Reiniciar el servidor de desarrollo:**
   ```bash
   cd frontend && npm run dev
   ```
   Tailwind JIT compilará desde cero todas las clases de utilidad sin conflictos de caché.

---

## 4. CHECKLIST ANTES DE FINALIZAR CUALQUIER TAREA
- [ ] ¿Se verificó el frontend con `npm --prefix frontend run typecheck` en lugar de `build`? **SÍ**.
- [ ] ¿Se mantuvieron intactos `globals.css` y `tailwind.config.ts`? **SÍ**.
- [ ] ¿La carpeta `.next` está limpia de artefactos de producción en desarrollo? **SÍ**.
