import { ApiError } from '../utils/erreurs.js';
import { config } from '../config.js';

export function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`Route inconnue : ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars -- Express identifie le handler d'erreur à son arité.
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ erreur: err.message, details: err.details });
  }

  // Contraintes SQLite traduites en 409 : messages lisibles côté UI.
  if (err?.code?.startsWith?.('SQLITE_CONSTRAINT')) {
    return res.status(409).json({
      erreur: 'Opération refusée par une contrainte de la base.',
      details: config.env === 'production' ? undefined : err.message,
    });
  }

  console.error('[erreur]', err);
  return res.status(500).json({
    erreur: 'Erreur interne du serveur.',
    details: config.env === 'production' ? undefined : err.message,
  });
}
