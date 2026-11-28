import { setAxiosAuthToken } from './api/axios.ts';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const TOKEN_STORAGE_KEY = 'contractguard_auth_token';

let memoryAuthToken: string | null = (() => {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
})();

export function setInMemoryToken(token: string | null) {
  memoryAuthToken = token;
  setAxiosAuthToken(token);
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {}
}



export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly requiresHumanConfirmation?: boolean;
  public readonly data?: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.code = data?.code;
    this.requiresHumanConfirmation = data?.requiresHumanConfirmation;
    this.data = data;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'ContractGuardAI');
  if (memoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message =
      (typeof data === 'object' && data?.error) ||
      (typeof data === 'string' && data) ||
      `Request failed (${res.status})`;
    throw new ApiError(message, res.status, typeof data === 'object' ? data : undefined);
  }

  return data as T;
}

export function uploadFileWithProgress<T>(
  path: string,
  formData: FormData,
  options?: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  }
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}${path}`, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'ContractGuardAI');
    if (memoryAuthToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${memoryAuthToken}`);
    }

    const onAbort = () => {
      xhr.abort();
      reject(new ApiError('Upload cancelled by user', 0, { aborted: true }));
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && options?.onProgress) {
        const pct = Math.min(95, Math.max(5, Math.round((evt.loaded / evt.total) * 90)));
        options.onProgress(pct);
      }
    };

    xhr.onload = () => {
      options?.signal?.removeEventListener('abort', onAbort);
      let parsed: any = null;
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        parsed = xhr.responseText;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        options?.onProgress?.(100);
        resolve(parsed as T);
      } else {
        const msg =
          (typeof parsed === 'object' && parsed?.error) ||
          (typeof parsed === 'string' && parsed) ||
          `Upload failed (${xhr.status})`;
        reject(new ApiError(msg, xhr.status, typeof parsed === 'object' ? parsed : undefined));
      }
    };

    xhr.onerror = () => {
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new ApiError('Network error while uploading file', 0));
    };

    xhr.send(formData);
  });
}

export async function downloadAuthenticatedFile(path: string, filename: string) {
  const headers = new Headers();
  headers.set('X-Requested-With', 'ContractGuardAI');
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  const res = await fetch(`${API_BASE}${path}`, {
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new ApiError(`Download failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
