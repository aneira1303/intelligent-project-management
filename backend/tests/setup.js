// The tests use their own database, so your project data is never touched.
process.env.NODE_ENV = 'test';
process.env.DB_NAME = 'ipm_test';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:1'; // Nothing listens here: shows what happens when the AI service is off.
