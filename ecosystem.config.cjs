// PM2 process file for UAT/production. Used by `make prod-up`; do not run pm2 by hand with another cwd.
// Env comes from scripts/prod-run.sh (the file named by ENV_FILE). Names: PM2_NAME-api and PM2_NAME-web.
const path = require('path');
const name = process.env.PM2_NAME || 'app';
const current = path.join(__dirname, 'dist', 'current');
const withWeb = !!process.env.WITH_WEB;

const apps = [
  {
    name: `${name}-api`,
    cwd: current,
    script: './api',
    interpreter: 'none',
    env: { PORT: process.env.API_PORT || '8080' },
    max_restarts: 10,
    min_uptime: '10s',
    kill_timeout: 10000,
  },
];

if (withWeb) {
  apps.push({
    name: `${name}-web`,
    cwd: path.join(current, 'web'),
    script: 'build/index.js',
    env: {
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
