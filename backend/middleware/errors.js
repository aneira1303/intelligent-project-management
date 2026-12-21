const multer = require('multer');
const AppError = require('../utils/AppError');

const notFound = (req, res) => res.status(404).json({ error: 'This address does not exist.' });

// Express needs all four arguments to recognise an error handler.
// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  if (error instanceof AppError) return res.status(error.status).json({ error: error.message, fields: error.details });
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 10 MB.' : 'The file could not be uploaded.';
    return res.status(422).json({ error: message });
  }
  if (error.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ error: 'This already exists.' });
  if (error.name === 'SequelizeForeignKeyConstraintError') return res.status(409).json({ error: 'This is linked to something that does not exist or is still in use.' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request is not valid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' });
  console.error(error);
  return res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}

module.exports = { notFound, errorHandler };
