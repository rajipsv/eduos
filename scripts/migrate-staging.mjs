// Applies database migrations to the TEST database (Neon "staging" branch), never the live one.
// Needs STAGING_DATABASE_URL in .env.   Usage: npm run migrate:staging
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });
const staging = process.env.STAGING_DATABASE_URL;
if (!staging) {
  console.error('STAGING_DATABASE_URL is not set in .env (copy it from the Neon "staging" branch).');
  process.exit(1);
}
const host = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};
if (process.env.DATABASE_URL && host(staging) === host(process.env.DATABASE_URL)) {
  console.error('STAGING_DATABASE_URL points at the same database host as DATABASE_URL (live). Stopping.');
  process.exit(1);
}
process.env.DATABASE_URL = staging; // set before the server code loads, so it uses the test database
const { runMigrations } = await import('../server/migrate.js');
const { getPool, testConnection } = await import('../server/db.js');
console.log(`Migrating the test database at ${host(staging)}`);
if (!(await testConnection())) process.exit(1);
const applied = await runMigrations();
console.log(applied.length ? `Done: ${applied.length} migration(s) applied.` : 'Test database is up to date.');
await getPool().end();
