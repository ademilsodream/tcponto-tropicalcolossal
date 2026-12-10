import { describe, expect, it } from 'vitest';
import { classifyGpsError, GpsProblemError } from './unifiedLocationSystem';

describe('classifyGpsError', () => {
  it('reconhece permissão negada', () => {
    expect(classifyGpsError({ code: 1, message: 'User denied Geolocation' })).toBe('permissao');
    expect(classifyGpsError(new Error('Location permission was denied'))).toBe('permissao');
  });
  it('reconhece localização desligada', () => {
    expect(classifyGpsError(new Error('Location services are not enabled'))).toBe('desligado');
    expect(classifyGpsError({ code: 'OS-PLUG-GLOC-0007', message: 'x' })).toBe('desligado');
  });
  it('não confunde timeout com problema do telemóvel', () => {
    expect(classifyGpsError({ code: 3, message: 'Timeout expired' })).toBeNull();
    expect(classifyGpsError(null)).toBeNull();
  });
  it('mantém o problema de um GpsProblemError', () => {
    expect(classifyGpsError(new GpsProblemError('aproximada'))).toBe('aproximada');
  });
});
