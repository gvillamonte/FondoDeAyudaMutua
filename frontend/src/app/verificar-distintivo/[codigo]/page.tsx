'use client';

import { useParams } from 'next/navigation';
import { VerificarDistintivoPublico } from '@/components/distintivo/VerificarDistintivoPublico';

export default function VerificarDistintivoPorCodigoPage() {
  const params = useParams();
  const codigo = String(params?.codigo || '');
  return <VerificarDistintivoPublico codigoInicial={codigo} />;
}
