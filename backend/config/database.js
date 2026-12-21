const { Sequelize, QueryTypes } = require('sequelize');
const env = require('./env');

const sequelize = new Sequelize(env.db.name, env.db.user, env.db.password, {
  host: env.db.host,
  port: env.db.port,
  dialect: 'mysql',
  logging: false,
  timezone: '+00:00', // Times are stored in UTC and shown in the browser's time zone.
  dialectOptions: {
    decimalNumbers: true,
    ...env.db.connection,
  },
  define: { timestamps: false, underscored: true, freezeTableName: true },
  pool: { max: 10, min: 0, idle: 10000 },
});

/** Runs a SELECT with named replacements, for example query('... WHERE id = :id', { id }). */
const query = (sql, replacements = {}, options = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT, ...options });

module.exports = { sequelize, query };
