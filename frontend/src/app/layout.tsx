import type { Metadata } from 'next';
import { headers } from 'next/headers';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://actualizaciondedatos.cipcusco.org.pe'),
  title: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
  description: 'Portal de Actualización de Datos - Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
  openGraph: {
    title: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
    description: 'Portal de Actualización de Datos del Colegiado - Consejo Departamental Cusco',
    url: 'https://actualizaciondedatos.cipcusco.org.pe/actualizar-datos',
    siteName: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
    locale: 'es_PE',
    type: 'website',
    images: [
      {
        url: 'https://actualizaciondedatos.cipcusco.org.pe/escudo-og.jpg',
        secureUrl: 'https://actualizaciondedatos.cipcusco.org.pe/escudo-og.jpg',
        width: 600,
        height: 600,
        alt: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
        type: 'image/jpeg',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
    description: 'Portal de Actualización de Datos del Colegiado - Consejo Departamental Cusco',
    images: ['https://actualizaciondedatos.cipcusco.org.pe/escudo-og.jpg'],
  },
  icons: {
    icon: [
      { url: '/favicon.png', type: 'image/png' },
      { url: '/favicon.ico', type: 'image/x-icon' },
    ],
    shortcut: '/favicon.png',
    apple: '/favicon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = headers().get('x-nonce') ?? undefined;

  return (
    <html lang="es">
      <head>
        {nonce && <meta property="csp-nonce" content={nonce} />}
      </head>
      <body>{children}</body>
    </html>
  );
}
