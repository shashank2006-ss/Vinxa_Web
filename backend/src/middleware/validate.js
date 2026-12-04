import { ValidationError } from "../utils/errors.js";
import { isValidUuid as checkUuid } from "../utils/tokens.js";

export function validateBody(schema) {
  return (req, _res, next) => {
    try {
      req.body = schema.parse(req.body ?? {});
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function validateUuidParam(paramName = "id") {
  return (req, _res, next) => {
    const val = req.params[paramName];
    if (!checkUuid(val)) {
      return next(new ValidationError(`Invalid UUID for parameter "${paramName}".`));
    }
    return next();
  };
}
