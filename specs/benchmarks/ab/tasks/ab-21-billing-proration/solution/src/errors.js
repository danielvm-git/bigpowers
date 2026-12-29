export class BillingError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'BillingError';
    this.code = code;
  }
}
