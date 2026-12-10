// PM2 process file for UAT/production. Used by `make prod-up`; do not run pm2 by hand with another cwd.
// Env comes from scripts/prod-run.sh (the file named by ENV_FILE). Names: PM2_NAME-api and PM2_NAME-web.
const fs = require('fs');
const path = require('path');
const name = process.env.PM2_NAME || 'app';
const current = path.join(__dirname, 'dist', 'current');
const withWeb = !!process.env.WITH_WEB;

// Every variable the env file defines, with the value scripts/prod-run.sh loaded (so quoting is
// read the same way as for goose). They go in each app's `env` because `pm2 startOrReload
// --update-env` refreshes only that block for an app pm2 already knows: without this, a variable
// added to the env file after the first start never reaches the running process.
function fileEnv() {
  const file = process.env.ENV_FILE;
  if (!file) return {};
  const full = path.resolve(__dirname, file);
  if (!fs.existsSync(full)) return {};
  const out = {};
  for (const line of fs.readFileSync(full, 'utf8').split('\n')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
    if (m && process.env[m[1]] !== undefined) out[m[1]] = process.env[m[1]];
  }
  return out;
}
const env = fileEnv();

const apps = [
  {
    name: `${name}-api`,
    cwd: current,
    script: './api',
    interpreter: 'none',
    env: { ...env, PORT: process.env.API_PORT || '8080' },
    max_restarts: 10,
    min_uptime: '10s',
    kill_timeout: 10000,
  },
];

if (withWeb) {
  // The web server gets only what it reads: public variables, the server-side API URL and its
  // own listen settings. No database URL or seed password.
  const webEnv = Object.fromEntries(
    Object.entries(env).filter(([k]) => k.startsWith('PUBLIC_') || k === 'API_INTERNAL_URL')
  );
  apps.push({
    name: `${name}-web`,
    cwd: path.join(current, 'web'),
    script: 'build/index.js',
    // Inherit nothing from the shell that runs pm2: on a fresh start pm2 otherwise copies that
    // whole environment (the full env file) into the app. pm2 6 ignores `filter_env: true` (it
    // checks .length), so use [''], which matches every variable name.
    filter_env: [''],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      ...webEnv,
      PORT: process.env.WEB_PORT || '3000',
      HOST: process.env.WEB_BIND || '127.0.0.1',
      ORIGIN: process.env.ORIGIN,
    },
    max_restarts: 10,
    min_uptime: '10s',
    kill_timeout: 10000,
  });
}

module.exports = { apps };
