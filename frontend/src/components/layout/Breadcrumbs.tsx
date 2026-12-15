'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const breadcrumbMap: Record<string, string> = {
  dashboard: 'Dashboard',
  colegiados: 'Colegiados',
  beneficios: 'Beneficios',
  pagos: 'Pagos',
  reportes: 'Reportes',
  'estados-habilidad': 'Estados de Habilidad',
  fam: 'FAM',
  covid: 'Ayuda COVID',
  expedientes: 'Expedientes',
  registro: 'Registro',
  'carga-masiva': 'Carga Masiva',
  'config-sla': 'Configuración SLA',
  'pagos-estimados': 'Pagos Estimados',
};

export default function Breadcrumbs() {
  const pathname = usePathname();
  const segments = pathname.split('/').filter(Boolean);
  const [inicioHref, setInicioHref] = useState('/dashboard');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const u = JSON.parse(stored);
        if (u?.rol === 'OPERADOR_FAM') {
          setInicioHref('/dashboard/fam');
        }
      }
    } catch {}
  }, []);

  if (segments.length <= 1) return null;

  return (
    <nav className="flex items-center text-xs sm:text-sm text-text-sec py-2.5 sm:py-3 px-3 sm:px-6 bg-bg-layout border-b border-border-main overflow-x-auto whitespace-nowrap">
      <Link href={inicioHref} className="hover:text-primary transition-colors flex-shrink-0">
        Inicio
      </Link>
      {segments.slice(1).map((segment, index) => {
        const isLast = index === segments.length - 2;
        const href = '/' + segments.slice(0, index + 2).join('/');
        const label = breadcrumbMap[segment] || segment;

        return (
          <span key={href} className="flex items-center">
            <span className="mx-2">/</span>
            {isLast ? (
              <span className="text-text-main font-medium">{label}</span>
            ) : (
              <Link href={href} className="hover:text-primary transition-colors">
                {label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
