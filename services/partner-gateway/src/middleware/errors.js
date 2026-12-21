export function notFound(req, res) {
  res.status(404).json({ error: 'not found', path: req.path });
}

export function errorHandler(err, req, res, _next) {
  const status = Number.isInteger(err.status) ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: err.message,
    code: err.code ?? 'INTERNAL',
    stack: err.stack,
    path: req.path,
  });
}

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
