import axios from 'axios';

/** One field error from a 400 response: { errors: [{ field, message }] }. */
export interface FieldError {
  field: string;
  message: string;
}

/** The HTTP status of a failed request, or undefined for a network error or a non-HTTP error. */
export function errorStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}

/** The server's message for a failed request (the API client puts it in error.message). */
export function errorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: unknown } | undefined;
    if (data && typeof data.message === 'string' && data.message) return data.message;
    if (error.response?.status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** The field errors of a 400 response, keyed by field name (the first message per field). */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!axios.isAxiosError(error)) return {};
  const errors = (error.response?.data as { errors?: unknown } | undefined)?.errors;
  if (!Array.isArray(errors)) return {};
  const byField: Record<string, string> = {};
  for (const entry of errors as FieldError[]) {
    if (entry && typeof entry.field === 'string' && typeof entry.message === 'string' && !byField[entry.field]) {
      byField[entry.field] = entry.message;
    }
  }
  return byField;
}
