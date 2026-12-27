export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    req.validatedBody = parsed.data;
    return next();
  };
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorHandler(err, req, res, _next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message || 'Internal server error';

  if (err.name === 'MulterError') {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the maximum allowed size limit.'
        : err.message;
  } else if (message.includes('Unsupported file type')) {
    status = 400;
  }

  if (status >= 500 && process.env.NODE_ENV === 'production') {
    message = 'Internal server error';
  }

  if (status >= 500) {
    console.error(`[ConnectHub Server Error] ${req.method} ${req.originalUrl}:`, err);
  }
  res.status(status).json({ error: message });
}
