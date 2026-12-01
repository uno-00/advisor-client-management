// Builds the Hostinger upload package: deploy/advisordesk-deploy-<date>.zip
//   - the React app built for production (served by Laravel from the same address as the API),
//   - the Laravel backend with production dependencies only (composer --no-dev),
//   - a production .env from backend/.env.hostinger.example with THIS computer's APP_KEY (client notes and income
//     bands are encrypted with it, so it must not change).
// With --with-data it also exports the current database (deploy/database-for-hostinger.sql) for phpMyAdmin → Import.
// The deploy/ folder holds the app key and client data: it is git-ignored; delete it after uploading.
// With --update it builds an update package instead (no .env, no storage/): extract it over the server's folder.
// Optional values written into the package's .env (never passwords): --domain=example.com --db=u123_name --db-user=u123_user
// The Gmail address is taken from this computer's backend/.env (MAIL_USERNAME). Passwords stay blank: fill them on the server.
// Usage: node scripts/build-deploy.mjs [--with-data] [--update] [--domain=…] [--db=…] [--db-user=…]
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const backend = join(root, 'backend');
const deployDir = join(root, 'deploy');
const stage = join(deployDir, 'advisordesk');
const withData = process.argv.includes('--with-data');
const update = process.argv.includes('--update');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim() || null;
const domain = arg('domain')?.replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase() ?? null;
if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new Error(`Not a domain: ${domain}`);
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

const run = (cmd, args, cwd, label) => {
  console.log(`\n> ${label}`);
  // npm is a .cmd script on Windows and needs a shell; everything else runs directly (paths may contain spaces).
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' && cmd === 'npm' });
  if (r.status !== 0) throw new Error(`${label} failed`);
};

// 1) Production build of the app (.env.production: live API at /api/v1, same origin).
run('npm', ['run', 'build'], root, 'Building the app');

// 2) Fresh staging folder (only ever inside deploy/).
if (!stage.startsWith(deployDir + sep)) throw new Error('Unexpected staging path');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

// 3) The backend without development files, secrets, local data or logs.
const SKIP_TOP = new Set(['vendor', 'node_modules', 'tests', 'storage', '.env', 'phpunit.xml', '.phpunit.result.cache', '.phpunit.cache', 'CLAUDE.md', 'AGENTS.md', '.git', '.gitattributes', '.editorconfig']);
cpSync(backend, stage, {
  recursive: true,
  filter: (src) => {
    const rel = relative(backend, src);
    if (!rel) return true;
    const parts = rel.split(sep);
    if (SKIP_TOP.has(parts[0])) return false;
    if (parts[0].startsWith('.env')) return false; // .env, .env.example, .env.hostinger.example …
    if (parts[0] === 'bootstrap' && parts[1] === 'cache' && rel.endsWith('.php')) return false;
    if (parts[0] === 'database' && rel.endsWith('.sqlite')) return false;
    if (parts[0] === 'public' && parts[1] === 'hot') return false;
    return true;
  },
});
// storage/: the empty folder layout only (its .gitignore files), never local files, backups or logs.
for (const d of ['app/private', 'app/public', 'framework/cache/data', 'framework/sessions', 'framework/views', 'logs']) mkdirSync(join(stage, 'storage', d), { recursive: true });
const keepIgnores = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) keepIgnores(p);
    else if (e.name === '.gitignore') {
      const to = join(stage, relative(backend, p));
      mkdirSync(dirname(to), { recursive: true });
      cpSync(p, to);
    }
  }
};
keepIgnores(join(backend, 'storage'));

// 4) The built app into public/ (index.html becomes spa.html, served by routes/web.php for every page).
const dist = join(root, 'dist');
for (const e of readdirSync(dist)) cpSync(join(dist, e), join(stage, 'public', e), { recursive: true });
renameSync(join(stage, 'public', 'index.html'), join(stage, 'public', 'spa.html'));

// 5) Production dependencies only.
const composer = existsSync(join(root, 'tools', 'composer.phar')) ? ['php', [join(root, 'tools', 'composer.phar')]] : ['composer', []];
run(composer[0], [...composer[1], 'install', '--no-dev', '--optimize-autoloader', '--no-interaction', '--no-progress'], stage, 'Installing production PHP packages');

// 6) First install: a production .env with this computer's APP_KEY. Update (--update): no .env and no storage/,
//    so extracting the package over the server's folder keeps its settings, uploaded files, backups and logs.
if (update) {
  rmSync(join(stage, 'storage'), { recursive: true, force: true });
} else {
  const localEnv = readFileSync(join(backend, '.env'), 'utf8');
  const appKey = localEnv.match(/^APP_KEY=(.+)$/m)?.[1]?.trim();
  if (!appKey) throw new Error('APP_KEY not found in backend/.env');
  let env = readFileSync(join(backend, '.env.hostinger.example'), 'utf8').replace(/^APP_KEY=.*$/m, `APP_KEY=${appKey}`);
  const set = (key, value) => { env = env.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`); };
  if (domain) {
    const bare = domain.replace(/^www\./, '');
    for (const k of ['APP_URL', 'FRONTEND_URL', 'CORS_ALLOWED_ORIGINS']) set(k, `https://${bare}`);
    set('SANCTUM_STATEFUL_DOMAINS', `${bare},www.${bare}`);
  }
  if (arg('db')) set('DB_DATABASE', arg('db'));
  if (arg('db-user')) set('DB_USERNAME', arg('db-user'));
  // The sending Gmail address (not its App Password) from this computer's settings.
  const gmail = localEnv.match(/^MAIL_USERNAME=(.+)$/m)?.[1]?.trim();
  if (gmail && /@/.test(gmail)) { set('MAIL_USERNAME', gmail); set('MAIL_FROM_ADDRESS', gmail); }
  writeFileSync(join(stage, '.env'), env);
}

// 7) Optional: the current database for phpMyAdmin → Import (a full backup, then its database.sql).
if (withData) {
  run('php', ['artisan', 'backup:run'], backend, 'Backing up the current data');
  const backups = join(backend, 'storage', 'app', 'private', 'backups');
  const newest = readdirSync(backups).filter((f) => /^advisordesk-[\d-]+\.zip$/.test(f)).sort().at(-1);
  const out = join(deployDir, 'database-for-hostinger.sql');
  const php = `$z=new ZipArchive; $z->open($argv[1]); file_put_contents($argv[2], $z->getFromName('database.sql')); $z->close();`;
  const r = spawnSync('php', ['-r', php, join(backups, newest), out], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('Could not extract the database');
  console.log(`\nDatabase for phpMyAdmin: ${out} (from ${newest})`);
}

// 8) The upload package.
const zip = join(deployDir, `advisordesk-${update ? 'update' : 'deploy'}-${today}.zip`);
run('php', [join(root, 'scripts', 'zip-dir.php'), stage, zip], root, 'Creating the upload package');
console.log(update
  ? `\nDone: ${zip}\nUpdate package (no .env, no storage): extract it over the server's advisordesk folder, then run the update commands in docs/deploy/HOSTINGER.md.`
  : `\nDone: ${zip}\nNext: follow docs/deploy/HOSTINGER.md. The package contains your app key${withData ? ' and the database file contains client data' : ''}: delete ${basename(deployDir)}\\ after uploading.`);
