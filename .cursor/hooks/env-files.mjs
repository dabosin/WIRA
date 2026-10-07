// @ts-check

const ALLOWED = '.env.example';
const ENV_FILE_IN_COMMAND = /(?<=^|[\s'"=/<>:;|&(])\.env(?:\.[\w.-]+)?(?![\w-])/g;

/**
 * True for `.env` and any `.env.*` file except `.env.example`, in any folder.
 *
 * @param {string} filePath
 */
export function isProtectedEnvPath(filePath) {
  const name = filePath.split(/[\\/]/).pop() ?? '';
  return name !== ALLOWED && (name === '.env' || name.startsWith('.env.'));
}

/**
 * True when a shell command names a protected env file.
 *
 * @param {string} command
 */
export function mentionsProtectedEnvFile(command) {
  return [...command.matchAll(ENV_FILE_IN_COMMAND)].some(([name]) => name !== ALLOWED);
}
