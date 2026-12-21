import { ObjectId } from 'mongodb';
import { HttpError } from '../middleware/errors.js';

export function parseObjectId(value, name = 'id') {
  if (typeof value !== 'string' || !ObjectId.isValid(value)) throw new HttpError(400, `invalid ${name}`, 'VALIDATION');
  return new ObjectId(value);
}
