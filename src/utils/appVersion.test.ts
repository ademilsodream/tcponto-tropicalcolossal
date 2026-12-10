import { describe, expect, it } from 'vitest';
import { compararVersoes } from './appVersion';

describe('compararVersoes', () => {
  it('ordena versões por número, não por texto', () => {
    expect(compararVersoes('5.1', '6.2')).toBeLessThan(0);
    expect(compararVersoes('6.10', '6.2')).toBeGreaterThan(0);
    expect(compararVersoes('6.2', '6.2.0')).toBe(0);
    expect(compararVersoes('6.2.1', '6.2')).toBeGreaterThan(0);
  });
});
