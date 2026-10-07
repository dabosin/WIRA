// @ts-check
import { readFileSync } from 'node:fs';
import { mentionsProtectedEnvFile } from './env-files.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));

const response = mentionsProtectedEnvFile(String(input.command ?? ''))
  ? {
      permission: 'ask',
      user_message: 'This command touches a .env file, which may contain secrets. Approve it?',
      agent_message:
        'This command names a .env file. Secrets live in .env.local and agents should not read them; variable names are documented in .env.example. Use the pnpm scripts, which load .env.local themselves.',
    }
  : { permission: 'allow' };

process.stdout.write(JSON.stringify(response));
