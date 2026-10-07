// @ts-check
import { readFileSync } from 'node:fs';
import { isProtectedEnvPath } from './env-files.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));

const response = isProtectedEnvPath(String(input.file_path ?? ''))
  ? {
      permission: 'deny',
      user_message:
        'Blocked: agents may not read .env files. Variable names are documented in .env.example.',
    }
  : { permission: 'allow' };

process.stdout.write(JSON.stringify(response));
