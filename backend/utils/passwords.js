const bcrypt = require('bcryptjs');

const hash = (password) => bcrypt.hash(password, 10);
const matches = (password, passwordHash) => bcrypt.compare(password, passwordHash);
// Compared when an email is unknown, so a login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync('no such user', 10);

module.exports = { hash, matches, DUMMY_HASH };
