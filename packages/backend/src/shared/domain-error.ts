export type DomainErrorCode =
  | 'conflict'
  | 'invalid_command'
  | 'invalid_state'
  | 'not_found'
  | 'not_owned';

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
