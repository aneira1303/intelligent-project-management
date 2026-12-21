const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/errors');

const app = express();
if (env.isProduction) app.set('trust proxy', 1); // One proxy in front, as on Render. Needed for correct IP addresses.
app.use(helmet());
app.use(cors({ origin: env.frontendUrls, credentials: true, exposedHeaders: ['Content-Disposition'] }));
app.use('/api/hooks/github', express.raw({ type: () => true, limit: '2mb' })); // The signature covers the exact bytes.
app.use(express.json({ limit: '250kb' }));
app.get('/health', (req, res) => res.json({ status: 'ok' }));
// Answers are private to one user, so no proxy (such as Vercel) may keep a copy.
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, routes, notFound);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
