const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const AppError = require('../utils/AppError');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const ALLOWED = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.zip']);

// First bytes that a file of each type must have, so a renamed program is refused.
const SIGNATURES = {
  '.pdf': ['25504446'], '.png': ['89504e47'], '.jpg': ['ffd8ff'], '.jpeg': ['ffd8ff'], '.gif': ['47494638'],
  '.webp': ['52494646'], '.zip': ['504b'], '.docx': ['504b'], '.xlsx': ['504b'], '.pptx': ['504b'],
  '.doc': ['d0cf11e0'], '.xls': ['d0cf11e0'], '.ppt': ['d0cf11e0'],
};

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, done) => done(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, done) => {
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(-200);
    if (ALLOWED.has(path.extname(file.originalname).toLowerCase())) return done(null, true);
    return done(new AppError(422, 'This file type is not allowed. Use a document, image, CSV or zip file.'));
  },
}).single('file');

async function checkSignature(req, res, next) {
  if (!req.file) throw new AppError(422, 'Choose a file to upload.');
  const expected = SIGNATURES[path.extname(req.file.filename)];
  const handle = await fs.promises.open(req.file.path);
  const { buffer } = await handle.read(Buffer.alloc(8), 0, 8, 0);
  await handle.close();
  const start = buffer.toString('hex');
  if (expected && !expected.some((signature) => start.startsWith(signature))) {
    await fs.promises.unlink(req.file.path);
    throw new AppError(422, 'The content of this file does not match its type.');
  }
  next();
}

const removeFile = (storedName) => fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(storedName))).catch(() => {});

module.exports = { receiveFile: [upload, checkSignature], removeFile, UPLOAD_DIR };
