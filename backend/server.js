const http = require('http');
const env = require('./config/env');
const app = require('./app');
const { sequelize } = require('./models');
const sockets = require('./sockets');
const { startJobs } = require('./services/jobs');

async function main() {
  await sequelize.authenticate();
  const server = http.createServer(app);
  sockets.start(server);
  server.listen(env.port, () => console.log(`Backend running on http://localhost:${env.port}`));
  startJobs();
}

main().catch((error) => {
  console.error(`Could not start: ${error.message || error}\nCheck that MySQL is running and that the DB_ values in backend/.env are correct.`);
  process.exit(1);
});
