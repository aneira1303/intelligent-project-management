/**
 * Creates the database from database/schema.sql and loads the demo data.
 *   npm run db:setup             create everything (stops if tables already exist)
 *   npm run db:reset             delete everything and start again
 *   npm run db:upgrade           add what newer versions need, and keep all data
 *   node utils/setupDatabase.js --no-seed   tables and roles only
 * Add --password=YourPassword to give the demo accounts another password. Do this for a database that is online.
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/env');
const passwords = require('./passwords');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', '..', 'database', file), 'utf8')
  .replaceAll('intelligent_project_management', env.db.name);

const connect = () => mysql.createConnection({
  host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, multipleStatements: true, ...env.db.connection,
});
// "Already there" answers from MySQL: table, column, index name and foreign key name.
const ALREADY_DONE = new Set([1050, 1060, 1061, 1826]);

async function applyUpgrade(connection) {
  const statements = read('upgrade-2.sql').replace(/^--.*$/gm, '').split(/;\s*\n/).map((part) => part.trim()).filter(Boolean);
  for (const statement of statements) {
    try {
      await connection.query(statement);
    } catch (error) {
      if (!ALREADY_DONE.has(error.errno)) throw error;
    }
  }
}

async function upgrade() {
  const connection = await connect();
  try {
    await applyUpgrade(connection);
  } finally {
    await connection.end();
  }
}

async function setup({ reset = false, seed = true, password = null } = {}) {
  const connection = await connect();
  try {
    const [tables] = await connection.query(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?', [env.db.name]);
    if (tables.length && !reset) {
      throw new Error(`The database "${env.db.name}" already has tables. Run "npm run db:upgrade" to keep the data, or "npm run db:reset" to delete it and start again.`);
    }
    if (tables.length) {
      const names = tables.map((t) => `${mysql.escapeId(env.db.name)}.${mysql.escapeId(t.name)}`).join(', ');
      await connection.query(`SET FOREIGN_KEY_CHECKS = 0; DROP TABLE IF EXISTS ${names}; SET FOREIGN_KEY_CHECKS = 1;`);
    }
    await connection.query(read('schema.sql'));
    await applyUpgrade(connection);
    if (seed) {
      await connection.query(read('seed.sql'));
      await connection.query(read('seed-2.sql'));
      if (password) await connection.query('UPDATE users SET password_hash = ?', [await passwords.hash(password)]);
    }
  } finally {
    await connection.end();
  }
}

module.exports = setup;
module.exports.upgrade = upgrade;

if (require.main === module) {
  const password = process.argv.find((a) => a.startsWith('--password='))?.slice('--password='.length) || null;
  if (password !== null && (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
    console.error('Use a password of at least 8 characters, with a letter and a number.');
    process.exit(1);
  }
  const job = process.argv.includes('--upgrade') ? upgrade : setup;
  job({ reset: process.argv.includes('--reset'), seed: !process.argv.includes('--no-seed'), password })
    .then(() => console.log(`Database "${env.db.name}" is ready.`))
    .catch((error) => { console.error(error.message || error.code || error); process.exit(1); });
}
