export class StockError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'StockError';
    this.code = code;
    Object.assign(this, details);
  }
}
