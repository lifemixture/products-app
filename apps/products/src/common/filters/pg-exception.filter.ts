import { ArgumentsHost, Catch, ConflictException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

interface PgError extends Error {
  code: string;
  detail?: string;
  constraint?: string;
}

function isPgError(err: unknown): err is PgError {
  return err instanceof Error && typeof (err as { code?: unknown }).code === 'string';
}

// Drizzle wraps pg errors in DrizzleQueryError — original pg error is in `.cause`.
function unwrapPgError(err: unknown): PgError | undefined {
  if (isPgError(err)) return err;
  if (err instanceof Error && err.cause) return unwrapPgError(err.cause);
  return undefined;
}

@Catch()
export class PgExceptionFilter extends BaseExceptionFilter {
  catch(err: unknown, host: ArgumentsHost): void {
    const pgErr = unwrapPgError(err);
    if (pgErr) {
      const mapped = mapPgError(pgErr);
      if (mapped) {
        return super.catch(mapped, host);
      }
    }
    // Other DB errors (incl. 23502/23503) intentionally fall through to default 500 —
    // they signal an application bug or schema drift, not a user-fixable error.
    super.catch(err, host);
  }
}

function mapPgError(err: PgError): Error | undefined {
  if (err.code === '23505') {
    // unique_violation — the only DB error that is genuinely user-fixable in this service.
    return new ConflictException(formatUniqueMessage(err));
  }
  return undefined;
}

function formatUniqueMessage(err: PgError): string {
  // Map by stable constraint name. Avoid leaking err.detail (contains raw column names
  // and the actual conflicting value — DB-internal language, not for API consumers).
  switch (err.constraint) {
    case 'products_name_uq':
      return 'A product with this name already exists';
    default:
      return 'Resource already exists';
  }
}
