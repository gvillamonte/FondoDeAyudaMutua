'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function ConfiguracionAlmacenesRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/dashboard/almacen/almacenes');
  }, [router]);

  return (
    <div className="card py-12 text-center space-y-3">
      <p className="text-sm text-text-sec">
        La gestión de Almacenes se trasladó al módulo <strong>Almacén → Almacenes</strong> y los Locales a{' '}
        <strong>Configuraciones → Locales</strong>.
      </p>
      <div className="flex justify-center gap-3">
        <Link href="/dashboard/almacen/almacenes" className="btn-primary text-sm">
          Ir a Almacenes
        </Link>
        <Link href="/dashboard/configuraciones/locales" className="btn-secondary text-sm">
          Ir a Locales
        </Link>
      </div>
    </div>
  );
}
