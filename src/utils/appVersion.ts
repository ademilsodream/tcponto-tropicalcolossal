import { App } from '@capacitor/app';

const FALLBACK_VERSION = import.meta.env.VITE_APP_VERSION ?? '6.1';

export async function getAppVersion(): Promise<string> {
  try {
    const info = await App.getInfo();
    return info.version || FALLBACK_VERSION;
  } catch {
    return FALLBACK_VERSION;
  }
}

/** Compara versões "6.1", "6.10.2"…: negativo se a < b. */
export const compararVersoes = (a: string, b: string): number => {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
};
