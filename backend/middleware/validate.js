const { validationResult, matchedData } = require('express-validator');
const AppError = require('../utils/AppError');

const withoutMissing = (value) => {
  if (Array.isArray(value)) return value.map(withoutMissing);
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([key, v]) => [key, withoutMissing(v)]));
};

/** Runs the checks, then puts only the checked body fields in req.data. */
module.exports = (checks) => [
  ...checks,
  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const fields = Object.fromEntries(errors.array().reverse().map((e) => [e.path, e.msg]));
      throw new AppError(422, Object.values(fields)[0], fields);
    }
    // A null empties an optional field, so it has to stay. Fields that were not sent are left out.
    req.data = withoutMissing(matchedData(req, { locations: ['body'], includeOptionals: true }));
    next();
  },
];
