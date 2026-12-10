/** Utilitários do menu Empresa (administradores). */

export type AcaoPonto = 'clock_in' | 'lunch_start' | 'lunch_end' | 'clock_out';

export const ACOES: { key: AcaoPonto; label: string }[] = [
  { key: 'clock_in', label: 'Entrada' },
  { key: 'lunch_start', label: 'Almoço' },
  { key: 'lunch_end', label: 'Volta' },
  { key: 'clock_out', label: 'Saída' },
];

export interface RegistoDia {
  id: string;
  user_id: string;
  date: string;
  clock_in: string | null;
  lunch_start: string | null;
  lunch_end: string | null;
  clock_out: string | null;
  locations: Record<string, LocalBatida | undefined> | null;
}

export interface LocalBatida {
  latitude?: number | null;
  longitude?: number | null;
  locationName?: string | null;
  distance?: number | null;
  gpsAccuracy?: number | null;
  address?: string | null;
}

export type EstadoHoje = 'sem_ponto' | 'a_trabalhar' | 'almoco' | 'saiu';

export function estadoHoje(r: Pick<RegistoDia, AcaoPonto> | null | undefined): EstadoHoje {
  if (!r?.clock_in) return 'sem_ponto';
  if (r.clock_out) return 'saiu';
  if (r.lunch_start && !r.lunch_end) return 'almoco';
  return 'a_trabalhar';
}

export const ROTULO_ESTADO: Record<EstadoHoje, string> = {
  sem_ponto: 'Sem ponto hoje',
  a_trabalhar: 'A trabalhar',
  almoco: 'No almoço',
  saiu: 'Já saiu',
};

export const hhmm = (t?: string | null) => (t ? String(t).slice(0, 5) : '—');

export const linkMapa = (l?: LocalBatida | null) =>
  l?.latitude != null && l?.longitude != null ? `https://www.google.com/maps?q=${l.latitude},${l.longitude}` : null;

/** Texto sem acentos, em minúsculas, para a busca. */
export const semAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
