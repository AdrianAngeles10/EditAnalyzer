import { randomBytes } from 'node:crypto';
import { loadConfig } from '../config.ts';
import { createPool } from '../db/pool.ts';
import { hashPassword } from './password.ts';
import { createUserRepository } from './repository.ts';

// Usage: npm run user make-admin sam@example.com
//        npm run user reset-password sam@example.com
//        npm run user unblock sam@example.com

const [action, email] = process.argv.slice(2);
if (!email || !action || !['make-admin', 'reset-password', 'unblock'].includes(action)) {
  console.error('Usage: npm run user <make-admin|reset-password|unblock> <email>');
  process.exit(1);
}

const pool = createPool(loadConfig().databaseUrl);
const users = createUserRepository(pool);

try {
  const account = await users.findByEmail(email);
  if (!account) {
    console.error(`No account uses ${email}.`);
    process.exitCode = 1;
  } else if (action === 'make-admin') {
    await users.makeAdmin(account.id);
    console.log(`${account.username} is now an admin.`);
  } else if (action === 'unblock') {
    await users.unblock(account.id);
    console.log(`${account.username} can log in again.`);
  } else {
    const password = randomBytes(12).toString('base64url');
    await users.changePassword(account.id, await hashPassword(password));
    console.log(`New password for ${account.username}: ${password}`);
  }
} finally {
  await pool.end();
}
