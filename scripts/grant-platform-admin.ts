/**
 * Grant platform-admin privileges to an existing THREADGLASS account.
 *
 * Usage:
 *   npm run admin:grant -- otemaach@gmail.com
 *
 * Works against the database selected by THREADGLASS_DB_PATH (default
 * ./data/threadglass.sqlite). On Render, run it from the service shell after
 * the account has registered, or simply set THREADGLASS_PLATFORM_ADMINS to the
 * email — accounts listed there are promoted automatically on next sign-in.
 */
import 'dotenv/config';
import { grantPlatformAdmin } from '../server/auth.ts';
import { resolveDatabasePath } from '../server/store.ts';

const email = process.argv[2]?.trim();
if (!email) {
  console.error('Usage: npm run admin:grant -- <email>');
  process.exit(1);
}

console.log(`Database: ${resolveDatabasePath()}`);
const result = grantPlatformAdmin(email);
if (!result.ok) {
  console.error(result.error);
  process.exit(1);
}
console.log(
  `Platform admin granted: ${result.user.email} (uid ${result.user.uid}, privilege ${result.user.privilege})`,
);
