/** Creates backend/.env and ai-service/.env with fresh random keys. Existing files are never changed. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const secret = () => crypto.randomBytes(48).toString('hex');
const serviceKey = secret();
const files = {
  backend: { JWT_ACCESS_SECRET: secret(), JWT_REFRESH_SECRET: secret(), AI_SERVICE_KEY: serviceKey },
  'ai-service': { INTERNAL_API_KEY: serviceKey },
};
const existing = Object.keys(files).filter((folder) => fs.existsSync(path.join(root, folder, '.env')));
if (existing.length) {
  console.log(`Nothing changed, because these already exist: ${existing.map((f) => `${f}/.env`).join(', ')}. Delete both files to start again.`);
} else {
  for (const [folder, values] of Object.entries(files)) {
    let text = fs.readFileSync(path.join(root, folder, '.env.example'), 'utf8');
    for (const [key, value] of Object.entries(values)) text = text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`);
    fs.writeFileSync(path.join(root, folder, '.env'), text);
  }
  console.log('Created backend/.env and ai-service/.env.\nNext: put your MySQL password in backend/.env and your Groq key in ai-service/.env.');
}
