import type { Metadata } from 'next';

const OG_IMAGE_URL = 'https://actualizaciondedatos.cipcusco.org.pe/escudo-og.jpg';

export const metadata: Metadata = {
  title: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
  description: 'Portal de Actualización de Datos del Colegiado - Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
  openGraph: {
    title: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
    description: 'Portal de Actualización de Datos del Colegiado - Consejo Departamental Cusco',
    url: 'https://actualizaciondedatos.cipcusco.org.pe/actualizar-datos',
    siteName: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
    locale: 'es_PE',
    type: 'website',
    images: [
      {
        url: OG_IMAGE_URL,
        secureUrl: OG_IMAGE_URL,
        width: 600,
        height: 600,
        alt: 'Escudo - Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
        type: 'image/jpeg',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
    description: 'Portal de Actualización de Datos del Colegiado - Consejo Departamental Cusco',
    images: [OG_IMAGE_URL],
  },
};

export default function ActualizarDatosLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
