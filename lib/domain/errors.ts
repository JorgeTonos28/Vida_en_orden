/** The record may be absent or outside the caller's scope; do not distinguish them. */
export class DomainReferenceError extends Error {
  constructor(message = "Referencia no encontrada o sin acceso") {
    super(message);
    this.name = "DomainReferenceError";
  }
}

/** A safe, expected domain validation failure that must not be surfaced as an internal error. */
export class DomainValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "DomainValidationError";
    this.code = code;
  }
}
