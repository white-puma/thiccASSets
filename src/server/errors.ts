import type { ErrorCode } from '../shared/schemas.ts';

const STATUS: Record<ErrorCode, number> = {
  validation: 400,
  unauthenticated: 401,
  invalid_credentials: 401,
  wrong_password: 400,
  forbidden: 403,
  bad_origin: 403,
  not_found: 404,
  link_invalid: 404,
  conflict: 409,
  setup_complete: 409,
  email_taken: 409,
  already_member: 409,
  last_household_admin: 409,
  last_system_admin: 409,
  has_account: 409,
  tag_taken: 409,
  inside_itself: 409,
  already_linked: 409,
  not_yours: 403,
  still_member: 409,
  last_status: 409,
  too_many: 409,
  backup_invalid: 422,
  not_a_picture: 422,
  file_too_large: 413,
  no_space: 507,
  no_memory: 507,
  rate_limited: 429,
  internal: 500,
};

/** An expected failure that the person using the app can be told about. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields: Record<string, string> | undefined;

  constructor(code: ErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS[code];
    this.fields = fields;
  }
}

export const notFound = (what: string) => new AppError('not_found', `${what} was not found.`);
/** For a record that another record points to, but that is not in this household. */
export const unknownReference = (field: string) =>
  new AppError('validation', 'That choice does not exist.', { [field]: 'Does not exist' });
export const staleVersion = () =>
  new AppError('conflict', 'Somebody else changed this since you opened it.');
