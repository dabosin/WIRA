import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './config';

const env = {
  DATABASE_URL: 'postgres://wira:wira@127.0.0.1:5432/wira',
  S3_ENDPOINT: 'http://127.0.0.1:8333',
  S3_BUCKET: 'wira',
  S3_ACCESS_KEY_ID: 'wira',
  S3_SECRET_ACCESS_KEY: 'wira-local-secret',
  HATCHET_CLIENT_TOKEN: 'test-hatchet-token',
};

describe('loadWorkerConfig', () => {
  it('defaults the region and Hatchet TLS strategy', () => {
    const config = loadWorkerConfig(env);

    expect(config.S3_REGION).toBe('us-east-1');
    expect(config.HATCHET_CLIENT_TLS_STRATEGY).toBe('tls');
  });

  it('names a missing variable', () => {
    const { S3_BUCKET: _omitted, ...rest } = env;

    expect(() => loadWorkerConfig(rest)).toThrow(/S3_BUCKET/);
  });

  it('names a missing Hatchet token', () => {
    const { HATCHET_CLIENT_TOKEN: _omitted, ...rest } = env;

    expect(() => loadWorkerConfig(rest)).toThrow(/HATCHET_CLIENT_TOKEN/);
  });

  it('rejects an empty Hatchet token', () => {
    expect(() => loadWorkerConfig({ ...env, HATCHET_CLIENT_TOKEN: '' })).toThrow(
      /HATCHET_CLIENT_TOKEN/,
    );
  });
});
