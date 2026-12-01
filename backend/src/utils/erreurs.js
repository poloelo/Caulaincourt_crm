export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    if (details) this.details = details;
  }

  static badRequest(message, details) { return new ApiError(400, message, details); }
  static unauthorized(message = 'Authentification requise') { return new ApiError(401, message); }
  static forbidden(message = 'Accès refusé') { return new ApiError(403, message); }
  static notFound(message = 'Ressource introuvable') { return new ApiError(404, message); }
  static conflict(message, details) { return new ApiError(409, message, details); }
  static tropDeTentatives(message, details) { return new ApiError(429, message, details); }
}

/** Enrobe un handler async pour que les rejets partent dans next(). */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};
