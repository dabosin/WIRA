import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './config';

const env = {
  S3_ENDPOINT: 'http://127.0.0.1:8333',
  S3_BUCKET: 'wira',
  S3_ACCESS_KEY_ID: 'wira',
  S3_SECRET_ACCESS_KEY: 'wira-local-secret',
};

describe('loadWorkerConfig', () => {
  it('defaults the region and treats an empty Hatchet token as unset', () => {
    const config = loadWorkerConfig({ ...env, HATCHET_CLIENT_TOKEN: '' });

    expect(config.S3_REGION).toBe('us-east-1');
    expect(config.HATCHET_CLIENT_TOKEN).toBeUndefined();
  });

  it('names a missing variable', () => {
    const { S3_BUCKET: _omitted, ...rest } = env;

    expect(() => loadWorkerConfig(rest)).toThrow(/S3_BUCKET/);
  });
});
