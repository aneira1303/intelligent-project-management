const path = require('path');
// ENV_FILE selects another settings file, for example .env.online to set up the online database.
require('dotenv').config({ path: path.join(__dirname, '..', process.env.ENV_FILE || '.env'), quiet: true });

const required = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  throw new Error(`Missing in backend/.env: ${missing.join(', ')}. See backend/.env.example.`);
}

const env = process.env;
const dbHost = env.DB_HOST || '127.0.0.1';
// MySQL 8 logins need either TLS or the server's public key. Fetching that key is only safe when
// nobody can sit between the two programs: on this computer, or inside a private Docker network.
const trustedNetwork = ['127.0.0.1', 'localhost', '::1'].includes(dbHost) || env.DB_PRIVATE_NETWORK === 'true';
const dbConnection = env.DB_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : { allowPublicKeyRetrieval: trustedNetwork };

module.exports = {
  port: Number(env.PORT || 5000),
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  frontendUrls: (env.FRONTEND_URL || 'http://localhost:5173').split(',').map((u) => u.trim()),
  timezone: env.APP_TIMEZONE || 'Asia/Kolkata',
  db: {
    host: dbHost,
    port: Number(env.DB_PORT || 3306),
    name: env.DB_NAME || 'intelligent_project_management',
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    connection: dbConnection,
  },
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessTtl: '30m',
    refreshDays: 7,
  },
  cookieSameSite: env.COOKIE_SAMESITE || 'lax',
  ai: { url: env.AI_SERVICE_URL || 'http://127.0.0.1:8000', key: env.AI_SERVICE_KEY || '' },
  mail: {
    brevoKey: env.BREVO_API_KEY || '',
    brevoUrl: env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email',
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
    from: env.MAIL_FROM || 'IPM Platform <no-reply@example.com>',
  },
};
