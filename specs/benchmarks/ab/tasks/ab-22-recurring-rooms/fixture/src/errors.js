export class BookingError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'BookingError';
    this.code = code;
    Object.assign(this, details);
  }
}
