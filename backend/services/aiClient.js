const axios = require('axios');
const env = require('../config/env');
const AppError = require('../utils/AppError');

const client = axios.create({ baseURL: env.ai.url, timeout: 100000, headers: { 'X-Internal-Key': env.ai.key } });

/** Calls the Python AI service and returns its JSON answer. */
async function callAi(path, data) {
  try {
    return (await (data === undefined ? client.get(path) : client.post(path, data))).data;
  } catch (error) {
    if (error.response?.status === 401) throw new AppError(502, 'The AI service refused the request. AI_SERVICE_KEY must match INTERNAL_API_KEY in ai-service/.env.');
    if (error.response?.data?.detail && error.response.status === 503) throw new AppError(503, error.response.data.detail);
    // A free Render service sleeps when nobody uses it. Until it is awake, Render answers for it.
    if ([429, 502, 503, 504].includes(error.response?.status)) throw new AppError(503, 'The AI service is waking up. Try again in a minute.');
    if (error.response) {
      console.error('AI service error', error.response.status, JSON.stringify(error.response.data).slice(0, 500));
      throw new AppError(502, 'The AI service could not process this request.');
    }
    throw new AppError(503, 'The AI service is not running. Start it, then try again.');
  }
}
module.exports = { callAi };
