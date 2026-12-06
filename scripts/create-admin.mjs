#!/usr/bin/env node
// Run with an interactive terminal. Passwords are read only from the hidden prompt.

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { stdin, stdout } from 'node:process';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    library: { type: 'string' },
    'set-password': { type: 'boolean' },
    'account-id': { type: 'string' },
    'new-email': { type: 'string' },
  },
});

if (!stdin.isTTY || !stdout.isTTY) {
  console.error('Use an interactive terminal to set the administrator password.');
  process.exit(1);
}

const { config } = await import('../server/dist/config.js');
const { closeDb } = await import('../server/dist/db/connection.js');
const { runMigrations } = await import('../server/dist/db/migrate.js');
const { isSetupComplete } = await import('../server/dist/admin/service.js');
const { initializeAdmin, getActiveAdministrators, updateUser } = await import('../server/dist/auth/service.js');
const rl = readline.createInterface({ input: stdin, output: stdout, terminal: false });
const abort = new AbortController();
const cancel = () => abort.abort();
process.once('SIGINT', cancel);
process.once('SIGTERM', cancel);

function terminalMode(args) {
  const result = spawnSync('stty', args, { encoding: 'utf8', stdio: [stdin, 'pipe', 'pipe'] });
  if (result.status !== 0) throw new Error('Could not configure the hidden password prompt.');
  return result.stdout.trim();
}

async function ask(label) {
  return rl.question(label, { signal: abort.signal });
}

async function readPassword() {
  const original = terminalMode(['-g']);
  terminalMode(['-echo']);
  const restoreEcho = () => terminalMode([original]);
  process.once('exit', restoreEcho);
  try {
    const password = await ask('New administrator password: ');
    stdout.write('\n');
    const confirmation = await ask('Confirm password: ');
    if (confirmation !== password) throw new Error('Passwords do not match.');
    return password;
  } finally {
    restoreEcho();
    process.removeListener('exit', restoreEcho);
    stdout.write('\n');
  }
}

try {
  if (values['set-password'] && (!process.env.DATA_DIR || !fs.existsSync(config.dbPath))) {
    throw new Error('Set DATA_DIR to the existing installation data directory.');
  }
  runMigrations();

  if (values['set-password']) {
    if (!isSetupComplete()) throw new Error('Photo Viewer setup has not been completed.');
    const accounts = getActiveAdministrators();
    const account = values['account-id'] ? accounts.find(user => user.id === values['account-id']) :
      accounts.length === 1 ? accounts[0] : null;
    if (!account) {
      for (const user of accounts) console.error(`${user.id}  ${user.email}`);
      throw new Error(accounts.length ? 'Select an active administrator with --account-id.' : 'No active administrator was found.');
    }
    const password = await readPassword();
    await updateUser(account.id, { password, email: values['new-email'] });
    console.log('Administrator sign-in updated.');
  } else {
    if (isSetupComplete()) throw new Error('Setup is already complete. To recover administrator access, use --set-password.');
    const email = values.email || (await ask('Admin email: ')).trim();
    const displayName = values.name || (await ask('Display name: ')).trim();
    const library = values.library || config.setupLibraryPath || (await ask('Photo library path: ')).trim();
    if (!library || !fs.existsSync(library) || !fs.statSync(library).isDirectory()) {
      throw new Error('Choose an existing photo library folder.');
    }
    const password = await readPassword();
    await initializeAdmin({ email, displayName, password }, library);
    console.log('Administrator created. Sign in to Photo Viewer with the email and password you entered.');
  }
} catch (error) {
  console.error(abort.signal.aborted ? 'Cancelled.' : error.message);
  process.exitCode = 1;
} finally {
  process.removeListener('SIGINT', cancel);
  process.removeListener('SIGTERM', cancel);
  rl.close();
  closeDb();
}
