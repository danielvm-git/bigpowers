export class AccessError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'AccessError';
    this.code = code;
  }
}
