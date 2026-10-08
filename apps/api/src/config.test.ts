import { describe, expect, it } from 'vitest';
import { loadApiConfig } from './config';

const env = {
  DATABASE_URL: 'postgres://wira:wira@127.0.0.1:5432/wira',
  LOCAL_USER_ID: '00000000-0000-4000-8000-000000000001',
  LOCAL_WORKSPACE_ID: '00000000-0000-4000-8000-000000000002',
  HATCHET_CLIENT_TOKEN: 'test-hatchet-token',
};

describe('loadApiConfig', () => {
  it('applies loopback defaults for host and port', () => {
    const config = loadApiConfig(env);

    expect(config.API_HOST).toBe('127.0.0.1');
    expect(config.API_PORT).toBe(3001);
  });

  it('refuses a host beyond loopback', () => {
    expect(() => loadApiConfig({ ...env, API_HOST: '0.0.0.0' })).toThrow(/API_HOST/);
  });

  it('names a missing variable', () => {
    const { LOCAL_WORKSPACE_ID: _omitted, ...rest } = env;

    expect(() => loadApiConfig(rest)).toThrow(/LOCAL_WORKSPACE_ID/);
  });

  it('names a missing Hatchet token', () => {
    const { HATCHET_CLIENT_TOKEN: _omitted, ...rest } = env;

    expect(() => loadApiConfig(rest)).toThrow(/HATCHET_CLIENT_TOKEN/);
  });

  it('defaults the Hatchet TLS strategy to tls', () => {
    const config = loadApiConfig(env);

    expect(config.HATCHET_CLIENT_TLS_STRATEGY).toBe('tls');
  });
});
