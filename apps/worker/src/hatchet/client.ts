import { HatchetClient } from '@hatchet-dev/typescript-sdk/v1';

export function createHatchetClient(config: {
  token: string;
  tlsStrategy: 'tls' | 'mtls' | 'none';
}): HatchetClient {
  return HatchetClient.init({
    token: config.token,
    tls_config: { tls_strategy: config.tlsStrategy },
  });
}
