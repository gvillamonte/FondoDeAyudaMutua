import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
  description: 'Portal de Actualización de Datos - Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
};

export default function ActualizarDatosLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
