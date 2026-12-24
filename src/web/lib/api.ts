import type { z } from 'zod';
import type { ErrorCode, errorSchema } from '../../shared/schemas.ts';

/** "offline" and "too_large" are for answers that do not come from the app itself. */
type Code = ErrorCode | 'offline' | 'too_large';

export class ApiError extends Error {
  readonly code: Code;
  readonly fields: Record<string, string>;

  constructor(code: Code, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.code = code;
    this.fields = fields;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      ...(body !== undefined && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError('offline', 'The server did not answer.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (response.ok) return data as T;
  throw refusal(response.status, data);
}

function refusal(status: number, data: Partial<z.infer<typeof errorSchema>> | null): ApiError {
  if (data?.error) return new ApiError(data.error.code, data.error.message, data.error.fields);
  // A reverse proxy answers with its own page while the app restarts, or when a file is too big.
  if (status === 413) return new ApiError('too_large', 'The file is too large.');
  return new ApiError('offline', 'The server did not answer.');
}

/** Sends a file as it is. `fetch` cannot say how far it has got, so this uses the older way. */
function upload<T>(
  path: string,
  file: Blob,
  type: string,
  { onProgress, signal }: { onProgress: (sent: number) => void; signal: AbortSignal },
): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const offline = () => reject(new ApiError('offline', 'The server did not answer.'));
    request.open('POST', `/api/v1${path}`);
    request.setRequestHeader('content-type', type);
    request.responseType = 'json';
    request.upload.onprogress = (event) => onProgress(event.loaded / event.total);
    request.onerror = offline;
    request.onabort = offline;
    request.onload = () => {
      if (request.status < 400) resolve(request.response as T);
      else reject(refusal(request.status, request.response));
    };
    signal.addEventListener('abort', () => request.abort());
    request.send(file);
  });
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T = void>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T = void>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T = void>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: (path: string) => request<void>('DELETE', path),
  upload,
};
