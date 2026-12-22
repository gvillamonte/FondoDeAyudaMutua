'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { getCurrentUser, refreshCurrentUser } from '@/lib/auth';
import { UsuarioAdmin, Rol } from '@/types';
import { showConfirmMessage } from '@/components/common/ConfirmCenterMessage';

interface PasswordValidation {
  hasMinLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  matchesConfirm: boolean;
  isValid: boolean;
}

const getAreaFromRol = (rolId: string, desc?: string | null): { area: string; label: string; icon: string; badgeClass: string } => {
  const upper = (rolId || '').toUpperCase();
  const d = (desc || '').toUpperCase();
  if (upper.includes('FAM') || d.includes('FAM')) return { area: 'FAM', label: 'Fondo Asistencia Mutua', icon: '👥', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  if (upper.includes('CAJA') || upper.includes('CAJERO') || d.includes('CAJA')) return { area: 'CAJA', label: 'Caja y Cobranzas', icon: '💰', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' };
  if (upper.includes('TESORER') || d.includes('TESORER')) return { area: 'TESORERIA', label: 'Tesorería y Finanzas', icon: '📈', badgeClass: 'bg-blue-50 text-blue-800 border-blue-200' };
  if (upper.includes('MESA') || upper.includes('ATENCION') || upper.includes('PARTES')) return { area: 'ATENCION', label: 'Mesa de Partes / Atención', icon: '📋', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' };
  if (upper.includes('AUDIT') || d.includes('AUDIT')) return { area: 'AUDITORIA', label: 'Auditoría y Control', icon: '🔍', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
  if (upper.includes('DIRECT') || upper.includes('DECAN')) return { area: 'DIRECCION', label: 'Decanato y Dirección', icon: '⚖️', badgeClass: 'bg-rose-50 text-rose-800 border-rose-200' };
  if (upper.includes('PAGO') || d.includes('PAGO')) return { area: 'PAGOS', label: 'Pagos y Beneficios', icon: '💳', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' };
  if (upper.includes('TI') || upper.includes('SOPORTE')) return { area: 'TI', label: 'Sistemas / TI', icon: '💻', badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200' };
  return { area: 'TI', label: 'Administración General', icon: '⚙️', badgeClass: 'bg-slate-100 text-slate-800 border-slate-300' };
};

export default function UsuariosPage() {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Datos
  const [usuarios, setUsuarios] = useState<UsuarioAdmin[]>([]);
  const [roles, setRoles] = useState<Rol[]>([]);
  const [sedes, setSedes] = useState<
    { id: number; codigo: string; nombre: string; almacenNombre?: string | null }[]
  >([]);

  // Filtros de usuarios
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroRol, setFiltroRol] = useState('');
  const [filtroLocalId, setFiltroLocalId] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('');
  const [page, setPage] = useState(1);
  const [totalUsuarios, setTotalUsuarios] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 10;

  // Modales Usuarios
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UsuarioAdmin | null>(null);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [selectedUserForPass, setSelectedUserForPass] = useState<UsuarioAdmin | null>(null);
  const [showDeleteUserModal, setShowDeleteUserModal] = useState(false);
  const [userToDelete, setUserToDelete] = useState<UsuarioAdmin | null>(null);

  // Form Usuario
  const [formNombreCompleto, setFormNombreCompleto] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formRol, setFormRol] = useState('');
  const [formLocalId, setFormLocalId] = useState('');
  const [formActivo, setFormActivo] = useState(true);
  const [formPassword, setFormPassword] = useState('');
  const [formConfirmPassword, setFormConfirmPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Form Password
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [modeManualPass, setModeManualPass] = useState(false);

  // Validación de contraseña en tiempo real
  const validatePassword = (pass: string, confirm: string): PasswordValidation => {
    const hasMinLength = pass.length >= 8;
    const hasLetter = /[a-zA-Z]/.test(pass);
    const hasNumber = /\d/.test(pass);
    const hasSymbol = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(pass);
    const matchesConfirm = pass.length > 0 && pass === confirm;
    const isValid = hasMinLength && hasLetter && hasNumber && hasSymbol && matchesConfirm;

    return {
      hasMinLength,
      hasLetter,
      hasNumber,
      hasSymbol,
      matchesConfirm,
      isValid,
    };
  };

  const userPassValidation = useMemo(
    () => validatePassword(formPassword, formConfirmPassword),
    [formPassword, formConfirmPassword]
  );

  const resetPassValidation = useMemo(
    () => validatePassword(newPassword, confirmNewPassword),
    [newPassword, confirmNewPassword]
  );

  const showToast = (msg: string, isError = false, subtext?: string) => {
    if (isError) {
      setErrorMsg(msg);
      setSuccessMsg(null);
      showConfirmMessage('error', msg, subtext);
    } else {
      setSuccessMsg(msg);
      setErrorMsg(null);
    }
    setTimeout(() => {
      setErrorMsg(null);
      setSuccessMsg(null);
    }, 5000);
  };

  const fetchRoles = async (signal?: AbortSignal) => {
    try {
      const resRoles = await api.get('/roles', { signal });
      const data = Array.isArray(resRoles.data)
        ? resRoles.data
        : Array.isArray(resRoles.data?.data)
          ? resRoles.data.data
          : [];
      setRoles(data);
    } catch (err: any) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
      console.error('Error cargando roles:', err);
    }
  };

  const fetchSedes = async (signal?: AbortSignal) => {
    try {
      const res = await api.get('/locales', {
        params: { estado: 'ACTIVO', page: 1, limit: 100 },
        signal,
      });
      const items = res.data?.data?.items;
      setSedes(Array.isArray(items) ? items : []);
    } catch (err: any) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
      console.error('Error cargando sedes/locales:', err);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void fetchRoles(controller.signal);
    void fetchSedes(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchUsuarios(controller.signal);
    return () => controller.abort();
  }, [page, searchTerm, filtroRol, filtroLocalId, filtroEstado]);

  const fetchUsuarios = async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const params: any = { page, limit };
      if (searchTerm.trim()) params.search = searchTerm.trim();
      if (filtroRol) params.rol = filtroRol;
      if (filtroLocalId) params.localId = filtroLocalId;
      if (filtroEstado) params.activo = filtroEstado;

      const res = await api.get('/usuarios', { params, signal });
      const lista = Array.isArray(res.data?.data)
        ? res.data.data
        : Array.isArray(res.data)
          ? res.data
          : [];
      setUsuarios(lista);
      setTotalUsuarios(Number(res.data?.meta?.total ?? lista.length) || 0);
      setTotalPages(Number(res.data?.meta?.totalPages ?? 1) || 1);
      setLoadError(null);
    } catch (err: any) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
      const status = err?.response?.status;
      const apiMsg = err?.response?.data?.message;
      let mensaje = Array.isArray(apiMsg) ? apiMsg.join('. ') : apiMsg;
      if (!mensaje) {
        if (status === 403) {
          mensaje = 'No cuenta con permisos de Administrador para consultar la lista de usuarios.';
        } else if (!err?.response || status >= 500) {
          mensaje = 'No se pudo conectar con el servidor backend para cargar los usuarios. Verifique que el servicio esté activo e intente nuevamente.';
        } else {
          mensaje = 'Error al obtener lista de usuarios';
        }
      }
      setLoadError(mensaje);
      showToast(mensaje, true);
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  };

  // Abrir modal de usuario
  const handleOpenUserModal = (user?: UsuarioAdmin) => {
    if (user) {
      setEditingUser(user);
      setFormNombreCompleto(user.nombreCompleto);
      setFormUsername(user.username);
      setFormEmail(user.email);
      setFormRol(user.rol);
      setFormLocalId(user.localId ? String(user.localId) : '');
      setFormActivo(user.activo);
      setFormPassword('');
      setFormConfirmPassword('');
    } else {
      setEditingUser(null);
      setFormNombreCompleto('');
      setFormUsername('');
      setFormEmail('');
      setFormRol(roles[0]?.codigo || 'OPERADOR_PAGOS');
      setFormLocalId('');
      setFormActivo(true);
      setFormPassword('');
      setFormConfirmPassword('');
    }
    setShowUserModal(true);
  };

  // Guardar usuario
  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    try {
      const localIdPayload = formLocalId ? Number(formLocalId) : null;
      if (editingUser) {
        const res = await api.put(`/usuarios/${editingUser.id}`, {
          username: formUsername,
          nombreCompleto: formNombreCompleto,
          email: formEmail,
          rol: formRol,
          localId: localIdPayload,
          activo: formActivo,
        });
        const actualizado = res.data?.data || res.data;
        if (actualizado && actualizado.id) {
          setUsuarios((prev) =>
            prev.map((u) =>
              String(u.id) === String(actualizado.id)
                ? {
                    ...u,
                    username: actualizado.username ?? formUsername,
                    nombreCompleto: actualizado.nombreCompleto ?? formNombreCompleto,
                    email: actualizado.email ?? formEmail,
                    rol: actualizado.rol ?? formRol,
                    localId: actualizado.localId ?? localIdPayload,
                    localCodigo: actualizado.localCodigo ?? null,
                    localNombre: actualizado.localNombre ?? null,
                    almacenId: actualizado.almacenId ?? null,
                    almacenNombre: actualizado.almacenNombre ?? null,
                    activo: actualizado.activo ?? formActivo,
                  }
                : u,
            ),
          );
        }
        const currentUser = getCurrentUser();
        if (currentUser && String(currentUser.id) === String(editingUser.id)) {
          await refreshCurrentUser();
        }
        showToast('Usuario actualizado correctamente', false, `Datos de @${formUsername} guardados con éxito.`);
      } else {
        await api.post('/usuarios', {
          username: formUsername,
          email: formEmail,
          password: '123456',
          nombreCompleto: formNombreCompleto,
          rol: formRol,
          localId: localIdPayload,
          activo: formActivo,
        });
        showToast('Usuario creado con clave temporal 123456', false, `Usuario @${formUsername} registrado.`);
      }
      setShowUserModal(false);
      await Promise.all([fetchUsuarios(), fetchRoles()]);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('auth-updated'));
      }
    } catch (err: any) {
      const msg = err.response?.data?.message;
      showToast(Array.isArray(msg) ? msg.join(', ') : msg || 'Error al guardar usuario', true);
    } finally {
      setSavingUser(false);
    }
  };

  // Alternar estado de usuario
  const handleToggleUserStatus = async (user: UsuarioAdmin) => {
    try {
      await api.patch(`/usuarios/${user.id}/estado`);
      showToast(
        `Usuario ${user.activo ? 'desactivado' : 'activado'} correctamente`,
        false,
        `La cuenta de @${user.username} ahora está ${user.activo ? 'inactiva' : 'activa'}.`
      );
      fetchUsuarios();
    } catch (err: any) {
      showToast(err.response?.data?.message || 'Error al cambiar estado', true);
    }
  };

  // Restablecer contraseña rápido a 123456
  const handleResetPasswordToDefault = async (user?: UsuarioAdmin) => {
    const targetUser = user || selectedUserForPass;
    if (!targetUser) return;
    setSavingPassword(true);
    try {
      const res = await api.post(`/usuarios/${targetUser.id}/reset-password`);
      showToast(
        res.data?.message || `Contraseña de @${targetUser.username.toUpperCase()} restablecida a 123456`,
        false,
        'Se le solicitará cambiarla obligatoriamente en su próximo inicio de sesión.'
      );
      setShowPasswordModal(false);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: any) {
      const msg = err.response?.data?.message;
      showToast(Array.isArray(msg) ? msg.join(', ') : msg || 'Error al restablecer contraseña', true);
    } finally {
      setSavingPassword(false);
    }
  };

  // Cambiar contraseña
  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserForPass || !resetPassValidation.isValid) {
      showToast('La nueva contraseña debe cumplir con los requisitos obligatorios', true);
      return;
    }

    setSavingPassword(true);
    try {
      await api.patch(`/usuarios/${selectedUserForPass.id}/password`, {
        password: newPassword,
      });
      showToast(`Contraseña actualizada para '${selectedUserForPass.username}'`, false, 'La contraseña fue cambiada con éxito.');
      setShowPasswordModal(false);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: any) {
      const msg = err.response?.data?.message;
      showToast(Array.isArray(msg) ? msg.join(', ') : msg || 'Error al actualizar contraseña', true);
    } finally {
      setSavingPassword(false);
    }
  };

  // Eliminar / Desactivar usuario
  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    try {
      const res = await api.delete(`/usuarios/${userToDelete.id}`);
      const respData = res.data?.data || res.data;
      showToast(
        respData?.message || 'Operación completada',
        false,
        respData?.deactivated
          ? `Cuenta @${userToDelete.username} desactivada por tener movimientos.`
          : `Usuario @${userToDelete.username} eliminado.`,
      );
      setShowDeleteUserModal(false);
      setUserToDelete(null);
      fetchUsuarios();
      fetchRoles();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('auth-updated'));
      }
    } catch (err: any) {
      showToast(err.response?.data?.message || 'Error al eliminar usuario', true);
    }
  };

  // Conteo de métricas
  const totalActivos = useMemo(() => usuarios.filter((u) => u.activo).length, [usuarios]);

  return (
    <div className="space-y-6">
      {/* Toast Feedback */}
      {errorMsg && (
        <div className="p-4 bg-red-50 border border-red-200 text-[#DC2626] rounded-md text-sm flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-800 text-lg leading-none font-bold">
            &times;
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 bg-green-50 border border-green-200 text-[#16A34A] rounded-md text-sm flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-green-500 hover:text-green-800 text-lg leading-none font-bold">
            &times;
          </button>
        </div>
      )}

      {/* Header y Pestañas de Navegación */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#1E293B]">Gestión de Usuarios</h1>
            <p className="text-sm text-[#64748B] mt-1">
              Administración centralizada de cuentas de usuario, operadores, supervisores y credenciales
            </p>
          </div>
          <button
            onClick={() => handleOpenUserModal()}
            className="inline-flex items-center gap-2 bg-[#8f0404] text-white px-4 py-2.5 rounded-md hover:bg-[#730202] transition-colors text-sm font-medium shadow-sm"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Nuevo Usuario
          </button>
        </div>

        {/* Pestañas de Navegación entre Páginas */}
        <div className="flex items-center gap-6 mt-6 border-b border-[#E2E8F0]">
          <button
            className="pb-3 text-sm font-semibold transition-colors border-b-2 border-[#8f0404] text-[#8f0404] flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
            Usuarios Registrados ({totalUsuarios})
          </button>
          <Link
            href="/dashboard/roles"
            className="pb-3 text-sm font-semibold transition-colors border-b-2 border-transparent text-[#64748B] hover:text-[#1E293B] flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            Roles y Permisos ({roles.length})
          </Link>
          <Link
            href="/dashboard/usuarios/tickets"
            className="pb-3 text-sm font-semibold transition-colors border-b-2 border-transparent text-[#64748B] hover:text-[#1E293B] flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" />
            </svg>
            Detalle de Tickets (Disponibles / En Uso)
          </Link>
        </div>
      </div>

      {/* CONTENIDO USUARIOS */}
      <div className="space-y-6">
          {/* Tarjetas de Resumen */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-sm">
              <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Total Usuarios</p>
              <p className="text-2xl font-bold text-[#1E293B] mt-1">{totalUsuarios}</p>
            </div>
            <div className="bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-sm">
              <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Cuentas Activas</p>
              <p className="text-2xl font-bold text-[#16A34A] mt-1">{totalActivos}</p>
            </div>
            <div className="bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-sm">
              <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Cuentas Inactivas</p>
              <p className="text-2xl font-bold text-[#DC2626] mt-1">{Math.max(0, totalUsuarios - totalActivos)}</p>
            </div>
            <div className="bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-sm">
              <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">Roles Disponibles</p>
              <p className="text-2xl font-bold text-[#8f0404] mt-1">{roles.length}</p>
            </div>
          </div>

          {/* Filtros */}
          <div className="bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-sm flex flex-col md:flex-row gap-4">
            <div className="flex-1 relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <svg className="w-4 h-4 text-[#64748B]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>
              <input
                type="text"
                placeholder="Buscar por nombre, usuario o correo..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                className="w-full pl-9 pr-4 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] placeholder-[#64748B] focus:outline-none focus:border-[#8f0404]"
              />
            </div>
            <div className="w-full md:w-56">
              <select
                value={filtroRol}
                onChange={(e) => {
                  setFiltroRol(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
              >
                <option value="">Todos los Roles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.codigo}>
                    {r.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-full md:w-60">
              <select
                value={filtroLocalId}
                onChange={(e) => {
                  setFiltroLocalId(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
              >
                <option value="">Todas las Sedes</option>
                <option value="SIN_SEDE">Sin sede fija (Todas)</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-full md:w-44">
              <select
                value={filtroEstado}
                onChange={(e) => {
                  setFiltroEstado(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
              >
                <option value="">Todos los Estados</option>
                <option value="true">Solo Activos</option>
                <option value="false">Solo Inactivos</option>
              </select>
            </div>
          </div>

          {/* Tabla de Usuarios */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-[#1E293B]">
                <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#64748B] uppercase tracking-wider">
                  <tr>
                    <th className="px-6 py-3.5">Usuario / Nombre</th>
                    <th className="px-6 py-3.5">Correo Electrónico</th>
                    <th className="px-6 py-3.5">Rol Asignado</th>
                    <th className="px-6 py-3.5">Sede / Local</th>
                    <th className="px-6 py-3.5">Tickets Asignados</th>
                    <th className="px-6 py-3.5">Estado</th>
                    <th className="px-6 py-3.5">Último Acceso</th>
                    <th className="px-6 py-3.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-10 text-center text-[#64748B]">
                        <div className="flex items-center justify-center gap-2">
                          <svg className="animate-spin w-5 h-5 text-[#8f0404]" viewBox="0 0 24 24" fill="none">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                          </svg>
                          <span>Cargando usuarios...</span>
                        </div>
                      </td>
                    </tr>
                  ) : loadError ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-10 text-center">
                        <div className="max-w-md mx-auto space-y-3">
                          <p className="text-sm font-medium text-[#DC2626]">{loadError}</p>
                          <button
                            type="button"
                            onClick={() => {
                              void fetchUsuarios();
                              void fetchRoles();
                              void fetchSedes();
                            }}
                            className="inline-flex items-center gap-2 px-4 py-2 bg-[#8f0404] text-white rounded-md hover:bg-[#730202] transition-colors text-xs font-semibold shadow-sm"
                          >
                            Reintentar carga
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : usuarios.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-10 text-center text-[#64748B]">
                        No se encontraron usuarios registrados con los criterios seleccionados.
                      </td>
                    </tr>
                  ) : (
                    usuarios.map((u) => (
                      <tr key={u.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-6 py-4">
                          <div>
                            <span className="font-semibold text-[#1E293B]">{u.nombreCompleto}</span>
                            <span className="block text-xs font-mono text-[#64748B]">@{(u.username || '').toUpperCase()}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-[#64748B]">{u.email}</td>
                        <td className="px-6 py-4">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-50 text-[#8f0404] border border-red-200">
                            {u.rolNombre || u.rol}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          {u.localNombre ? (
                            <div>
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded text-xs font-medium bg-slate-100 text-[#1E293B] border border-[#E2E8F0]">
                                {u.localNombre}
                              </span>
                              {u.almacenNombre && (
                                <span className="block text-[11px] text-[#64748B] mt-0.5">
                                  Almacén: {u.almacenNombre}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded text-xs font-medium bg-slate-50 text-[#64748B] border border-dashed border-[#CBD5E1]">
                              Todas las sedes
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {u.ticketsResumen && u.ticketsResumen.total > 0 ? (
                            <div className="space-y-1">
                              <div className="text-xs font-mono font-semibold text-[#1E293B]">
                                {u.ticketsResumen.primero === u.ticketsResumen.ultimo
                                  ? `#${u.ticketsResumen.primero}`
                                  : `#${u.ticketsResumen.primero} – #${u.ticketsResumen.ultimo}`}
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-green-50 text-[#16A34A] border border-green-200">
                                  {u.ticketsResumen.disponibles} disp.
                                </span>
                                {u.ticketsResumen.usados > 0 && (
                                  <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-[#1E293B] border border-[#CBD5E1]">
                                    {u.ticketsResumen.usados} en uso
                                  </span>
                                )}
                                {u.ticketsResumen.bloqueados > 0 && (
                                  <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-[#D97706] border border-amber-200">
                                    {u.ticketsResumen.bloqueados} bloq.
                                  </span>
                                )}
                              </div>
                              <Link
                                href={`/dashboard/usuarios/tickets?usuarioId=${u.id}`}
                                className="inline-block text-[11px] font-semibold text-[#8f0404] hover:underline"
                              >
                                Ver detalle →
                              </Link>
                            </div>
                          ) : (
                            <span className="text-xs text-[#64748B]">Sin tickets</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {u.activo ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-50 text-[#16A34A] border border-green-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]"></span>
                              Activo
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-50 text-[#DC2626] border border-red-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]"></span>
                              Inactivo
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-xs text-[#64748B]">
                          {u.ultimoAcceso ? new Date(u.ultimoAcceso).toLocaleString('es-PE') : 'Nunca'}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => handleOpenUserModal(u)}
                              title="Editar Usuario"
                              className="p-1.5 text-[#64748B] hover:text-[#8f0404] hover:bg-red-50 rounded transition-colors"
                            >
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                            </button>
                            <button
                              onClick={() => {
                                setSelectedUserForPass(u);
                                setNewPassword('');
                                setConfirmNewPassword('');
                                setShowPasswordModal(true);
                              }}
                              title="Cambiar Contraseña"
                              className="p-1.5 text-[#64748B] hover:text-[#D97706] hover:bg-amber-50 rounded transition-colors"
                            >
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                              </svg>
                            </button>
                            <button
                              onClick={() => handleToggleUserStatus(u)}
                              title={u.activo ? 'Desactivar Cuenta' : 'Activar Cuenta'}
                              className={`p-1.5 rounded transition-colors ${
                                u.activo
                                  ? 'text-[#16A34A] hover:bg-green-50'
                                  : 'text-[#DC2626] hover:bg-red-50'
                              }`}
                            >
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                              </svg>
                            </button>
                            {u.username !== 'admin' && (
                              <button
                                onClick={() => {
                                  if ((u.ticketsResumen?.usados ?? 0) > 0) return;
                                  setUserToDelete(u);
                                  setShowDeleteUserModal(true);
                                }}
                                disabled={(u.ticketsResumen?.usados ?? 0) > 0}
                                title={
                                  (u.ticketsResumen?.usados ?? 0) > 0
                                    ? `No se puede eliminar: tiene ${u.ticketsResumen?.usados} ticket(s) ya en uso`
                                    : 'Eliminar / Dar de Baja'
                                }
                                className={`p-1.5 rounded transition-colors ${
                                  (u.ticketsResumen?.usados ?? 0) > 0
                                    ? 'text-slate-300 cursor-not-allowed'
                                    : 'text-[#64748B] hover:text-[#DC2626] hover:bg-red-50'
                                }`}
                              >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Paginación */}
            {totalPages > 1 && (
              <div className="px-6 py-4 border-t border-[#E2E8F0] flex items-center justify-between text-sm">
                <span className="text-[#64748B]">
                  Página {page} de {totalPages} ({totalUsuarios} registros)
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 border border-[#E2E8F0] rounded text-sm disabled:opacity-40 hover:bg-[#F8FAFC]"
                  >
                    Anterior
                  </button>
                  <button
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 border border-[#E2E8F0] rounded text-sm disabled:opacity-40 hover:bg-[#F8FAFC]"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

      {/* MODAL: CREAR / EDITAR USUARIO */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
              <h2 className="text-lg font-bold text-[#1E293B]">
                {editingUser ? `Editar Usuario: @${editingUser.username}` : 'Registrar Nuevo Usuario'}
              </h2>
              <button
                onClick={() => {
                  setShowUserModal(false);
                }}
                className="text-[#64748B] hover:text-[#1E293B] text-xl font-bold"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1E293B] uppercase tracking-wider mb-1">
                  Nombre Completo *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Nombres y apellidos completos"
                  value={formNombreCompleto}
                  onChange={(e) => setFormNombreCompleto(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] uppercase tracking-wider mb-1">
                    Nombre de Usuario (Login) *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={editingUser?.username === 'admin'}
                    placeholder="NOMBRE DE USUARIO"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value.toUpperCase().trim())}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] disabled:bg-gray-100 disabled:text-gray-500 font-mono uppercase focus:outline-none focus:border-[#8f0404]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] uppercase tracking-wider mb-1">
                    Correo Electrónico *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="correo@cipcusco.org.pe"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value.trim())}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] uppercase tracking-wider mb-1">
                    Rol Institucional *
                  </label>
                  <select
                    required
                    value={formRol}
                    onChange={(e) => setFormRol(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
                  >
                    {roles.map((r) => {
                      const info = getAreaFromRol(r.codigo, r.descripcion);
                      return (
                        <option key={r.id} value={r.codigo} disabled={!r.activo}>
                          [{info.label}] {r.nombre} {!r.activo ? '(Desactivado)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="flex items-center pt-6">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formActivo}
                      onChange={(e) => setFormActivo(e.target.checked)}
                      className="w-4 h-4 text-[#8f0404] border-[#E2E8F0] rounded focus:ring-[#8f0404]"
                    />
                    <span className="text-sm font-medium text-[#1E293B]">Cuenta Activa</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] uppercase tracking-wider mb-1">
                  Sede / Local Perteneciente
                </label>
                <select
                  value={formLocalId}
                  onChange={(e) => setFormLocalId(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
                >
                  <option value="">Sin sede fija (Acceso a todas las sedes)</option>
                  {sedes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.codigo} — {s.nombre}
                      {s.almacenNombre ? ` (Almacén: ${s.almacenNombre})` : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Opcional para Administradores y Auditores. Si se asigna una sede a un operador, sus entregas de Distintivos quedarán fijadas a dicha sede y su almacén.
                </p>
              </div>

              {/* Contraseña Inicial Automática (solo al crear) */}
              {!editingUser && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 space-y-1.5">
                  <div className="flex items-start gap-2.5">
                    <span className="text-amber-600 text-lg leading-none">🔐</span>
                    <div>
                      <p className="text-xs font-bold text-amber-900">
                        Contraseña Inicial Automática: <span className="font-mono bg-white px-2 py-0.5 rounded border border-amber-300 text-[#8f0404] font-black text-sm">123456</span>
                      </p>
                      <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                        Se asignará temporalmente la contraseña por defecto <strong>123456</strong>. Por seguridad institucional, <strong>el sistema obligará al usuario a cambiarla por una contraseña personal</strong> en su primer inicio de sesión.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowUserModal(false);
                  }}
                  className="px-4 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#64748B] hover:bg-[#F8FAFC]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="px-5 py-2 bg-[#8f0404] text-white rounded-md text-sm font-medium hover:bg-[#730202] disabled:opacity-50 transition-colors shadow-sm"
                >
                  {savingUser ? 'Guardando...' : editingUser ? 'Actualizar Usuario' : 'Crear Usuario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CAMBIAR / RESETEAR CONTRASEÑA */}
      {showPasswordModal && selectedUserForPass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
              <div>
                <h2 className="text-base font-bold text-[#1E293B]">
                  Restablecer Contraseña: @{selectedUserForPass.username.toUpperCase()}
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  {selectedUserForPass.nombreCompleto} ({selectedUserForPass.rol})
                </p>
              </div>
              <button
                onClick={() => {
                  setShowPasswordModal(false);
                }}
                className="text-[#64748B] hover:text-[#1E293B] text-xl font-bold"
              >
                &times;
              </button>
            </div>

            <div className="p-6 space-y-4">
              {/* Opción Rápida Institucional: Reset a 123456 */}
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="text-2xl leading-none">🔑</span>
                  <div className="flex-1">
                    <h3 className="text-sm font-bold text-amber-900">
                      Restablecer a Clave Temporal: <span className="font-mono bg-white px-2 py-0.5 rounded border border-amber-300 text-[#8f0404] font-black">123456</span>
                    </h3>
                    <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                      Se asignará la clave temporal por defecto <strong>123456</strong> y el sistema <strong>obligará al usuario a cambiarla</strong> por una contraseña personal inmediatamente en su próximo inicio de sesión.
                    </p>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={savingPassword}
                    onClick={() => handleResetPasswordToDefault()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#8f0404] hover:bg-[#730202] text-white rounded-md text-sm font-bold transition-colors shadow-sm disabled:opacity-50"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    {savingPassword ? 'Restableciendo...' : 'Restablecer a 123456 (Cambio Obligatorio)'}
                  </button>
                </div>
              </div>

              {/* Opción Manual Alternativa */}
              <div className="pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setModeManualPass(!modeManualPass)}
                  className="text-xs text-[#64748B] hover:text-[#1E293B] font-medium flex items-center justify-between w-full py-1.5 px-2 rounded hover:bg-[#F8FAFC]"
                >
                  <span>¿Desea ingresar una contraseña personalizada manualmente?</span>
                  <span className="text-sm font-bold text-[#8f0404]">{modeManualPass ? 'Ocultar ▲' : 'Configurar Manualmente ▼'}</span>
                </button>

                {modeManualPass && (
                  <form onSubmit={handleSavePassword} className="mt-3 space-y-3 p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
                    <div>
                      <label className="block text-xs font-semibold text-[#1E293B] uppercase tracking-wider mb-1">
                        Nueva Contraseña Personalizada *
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="Ingrese contraseña segura"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1E293B] uppercase tracking-wider mb-1">
                        Confirmar Nueva Contraseña *
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="Repita la nueva contraseña"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
                      />
                    </div>

                    {/* Indicadores de Seguridad */}
                    <div className="bg-white border border-[#E2E8F0] p-2.5 rounded text-xs space-y-1">
                      <p className="font-semibold text-[#1E293B]">Requisitos obligatorios:</p>
                      <div className="grid grid-cols-2 gap-1 text-[11px]">
                        <div className={`flex items-center gap-1 ${resetPassValidation.hasMinLength ? 'text-[#16A34A] font-medium' : 'text-[#64748B]'}`}>
                          <span>{resetPassValidation.hasMinLength ? '✓' : '○'}</span>
                          <span>Mín. 8 caracteres</span>
                        </div>
                        <div className={`flex items-center gap-1 ${resetPassValidation.hasLetter ? 'text-[#16A34A] font-medium' : 'text-[#64748B]'}`}>
                          <span>{resetPassValidation.hasLetter ? '✓' : '○'}</span>
                          <span>Al menos una letra</span>
                        </div>
                        <div className={`flex items-center gap-1 ${resetPassValidation.hasNumber ? 'text-[#16A34A] font-medium' : 'text-[#64748B]'}`}>
                          <span>{resetPassValidation.hasNumber ? '✓' : '○'}</span>
                          <span>Al menos un número</span>
                        </div>
                        <div className={`flex items-center gap-1 ${resetPassValidation.hasSymbol ? 'text-[#16A34A] font-medium' : 'text-[#64748B]'}`}>
                          <span>{resetPassValidation.hasSymbol ? '✓' : '○'}</span>
                          <span>Símbolo especial</span>
                        </div>
                      </div>
                      {confirmNewPassword && (
                        <div className={`pt-1 border-t border-[#E2E8F0] flex items-center gap-1.5 ${resetPassValidation.matchesConfirm ? 'text-[#16A34A] font-medium' : 'text-[#DC2626] font-medium'}`}>
                          <span>{resetPassValidation.matchesConfirm ? '✓' : '✕'}</span>
                          <span>{resetPassValidation.matchesConfirm ? 'Las contraseñas coinciden' : 'Las contraseñas no coinciden'}</span>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={savingPassword || !resetPassValidation.isValid}
                        className="px-4 py-2 bg-slate-800 text-white rounded-md text-xs font-semibold hover:bg-slate-900 disabled:opacity-50 transition-colors shadow-sm"
                      >
                        {savingPassword ? 'Guardando...' : 'Asignar Contraseña Personalizada'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>

            <div className="px-6 py-3 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowPasswordModal(false);
                }}
                className="px-4 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#64748B] hover:bg-white"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAR ELIMINACIÓN USUARIO */}
      {showDeleteUserModal && userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#DC2626]">
              <svg className="w-6 h-6 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <h3 className="text-base font-bold text-[#1E293B]">Confirmar Eliminación de Usuario</h3>
            </div>
            <p className="text-sm text-[#64748B]">
              ¿Está seguro de eliminar o dar de baja al usuario <strong className="text-[#1E293B]">@{userToDelete.username}</strong> ({userToDelete.nombreCompleto})?
            </p>
            <p className="text-xs text-[#64748B] bg-[#F8FAFC] p-2.5 rounded border border-[#E2E8F0]">
              ℹ Nota: Si el usuario cuenta con registros de auditoría, pagos o solicitudes asociadas, la cuenta se desactivará permanentemente para preservar la integridad de datos contables e históricos.
            </p>
            <div className="pt-2 flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowDeleteUserModal(false);
                }}
                className="px-4 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#64748B] hover:bg-[#F8FAFC]"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmDeleteUser}
                className="px-4 py-2 bg-[#DC2626] text-white rounded-md text-sm font-medium hover:bg-red-700 transition-colors shadow-sm"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
