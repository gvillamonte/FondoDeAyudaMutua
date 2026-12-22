import Swal from 'sweetalert2';

export function swalExito(mensaje: string, titulo = 'Operación Exitosa') {
  if (typeof window === 'undefined' || !mensaje) return;
  void Swal.fire({
    icon: 'success',
    title: titulo,
    text: mensaje,
    confirmButtonColor: '#8f0404',
    confirmButtonText: 'Aceptar',
    customClass: {
      popup: 'rounded-xl border border-slate-200 shadow-2xl',
    },
  });
}

export function swalError(mensaje: string, titulo = 'Atención') {
  if (typeof window === 'undefined' || !mensaje) return;
  void Swal.fire({
    icon: 'error',
    title: titulo,
    text: mensaje,
    confirmButtonColor: '#8f0404',
    confirmButtonText: 'Entendido',
    customClass: {
      popup: 'rounded-xl border border-slate-200 shadow-2xl',
    },
  });
}

export function swalAdvertencia(mensaje: string, titulo = 'Advertencia') {
  if (typeof window === 'undefined' || !mensaje) return;
  void Swal.fire({
    icon: 'warning',
    title: titulo,
    text: mensaje,
    confirmButtonColor: '#8f0404',
    confirmButtonText: 'Entendido',
    customClass: {
      popup: 'rounded-xl border border-slate-200 shadow-2xl',
    },
  });
}
