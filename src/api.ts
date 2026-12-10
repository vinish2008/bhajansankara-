import type {
  AdminRequest,
  AdminSnapshot,
  BootstrapData,
  CalendarSlot,
  ConcertEvent,
  GalleryItem,
  LyricItem,
  PublicRequestSummary,
  SevaCreateResponse,
} from './types';

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
export const API_BASE_URL = (RAW_API_BASE || 'https://bhajansankara.onrender.com').replace(/\/+$/, '');
const BOOTSTRAP_CACHE_KEY = 'bhajansankara_bootstrap_cache_v1';
export const REQUEST_TIMEOUT_MS = 65000;
export const COLD_START_MESSAGE =
  'Waking up Bhajan Sankara server (~50s on first load)... Please wait a few seconds and tap Retry.';

export const EMPTY_BOOTSTRAP_DATA: BootstrapData = {
  db_mode: 'connecting',
  calendar_slots: [],
  public_requests: [],
  events: [],
  gallery: [],
  lyrics: [],
  seva_ledger: [],
};

export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export function resolveAssetUrl(
  url: string | null | undefined,
  fallback = './assets/mahaperiyava-blessing.png'
): string {
  if (!url) return fallback;
  if (url.startsWith('/api/')) return apiUrl(url);
  if (url.startsWith('/assets/')) return `.${url}`;
  if (url.startsWith('/media/')) return `.${url}`;
  return url;
}

function ensureArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

export function normalizeBootstrapData(raw: Partial<BootstrapData> | null | undefined): BootstrapData {
  if (!raw || typeof raw !== 'object') {
    return EMPTY_BOOTSTRAP_DATA;
  }
  return {
    db_mode: typeof raw.db_mode === 'string' && raw.db_mode ? raw.db_mode : 'online',
    calendar_slots: ensureArray(raw.calendar_slots),
    public_requests: ensureArray(raw.public_requests),
    events: ensureArray(raw.events),
    gallery: ensureArray(raw.gallery),
    lyrics: ensureArray(raw.lyrics),
    seva_ledger: ensureArray(raw.seva_ledger),
  };
}

export function readCachedBootstrap(): BootstrapData | null {
  try {
    const raw = window.localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BootstrapData>;
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizeBootstrapData(parsed);
  } catch {
    return null;
  }
}

export function writeCachedBootstrap(data: BootstrapData): void {
  try {
    window.localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function isAbortLikeError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /abort/i.test(msg);
}

async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const controller = options?.signal ? null : new AbortController();
  const timer = controller
    ? window.setTimeout(() => controller.abort(new Error(COLD_START_MESSAGE)), REQUEST_TIMEOUT_MS)
    : null;
  try {
    const res = await fetch(apiUrl(path), {
      ...options,
      signal: options?.signal ?? controller?.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
    });
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!res.ok) {
      const errObj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      const msg =
        (errObj && String(errObj.detail || errObj.error || '')) || `Request failed (${res.status})`;
      throw new Error(msg);
    }
    if (
      parsed === null ||
      (!contentType.includes('application/json') &&
        !text.trim().startsWith('{') &&
        !text.trim().startsWith('['))
    ) {
      throw new Error('Invalid JSON response from server');
    }
    return parsed as T;
  } catch (err) {
    if (isAbortLikeError(err)) {
      throw new Error(COLD_START_MESSAGE);
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(rawMsg)) {
      throw new Error(
        'Unable to reach Bhajan Sankara server (server may be waking up or connection dropped). Please wait a few seconds and try again.'
      );
    }
    throw err;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

function bearerHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export const api = {
  getBootstrap: async (): Promise<BootstrapData> => {
    const raw = await requestJson<Partial<BootstrapData>>('/api/bootstrap');
    const normalized = normalizeBootstrapData(raw);
    writeCachedBootstrap(normalized);
    return normalized;
  },

  createRequest: (payload: {
    requester_name: string;
    requester_email: string;
    phone: string;
    concept_title: string;
    slot_date: string;
    slot_time: string;
    venue: string;
    notes: string;
  }) =>
    requestJson<PublicRequestSummary>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  completePayment: (id: number, payment_mode: string, payment_ref: string) =>
    requestJson<PublicRequestSummary>(`/api/requests/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify({ payment_mode, payment_ref }),
    }),

  adminLogin: (pin: string) =>
    requestJson<{ ok: boolean; token: string; expires_in: number }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  adminLogout: (token: string) =>
    requestJson<{ ok: boolean }>('/api/admin/logout', {
      method: 'POST',
      headers: bearerHeader(token),
    }),

  getAdminSnapshot: async (token: string): Promise<AdminSnapshot> => {
    const raw = await requestJson<Partial<AdminSnapshot>>('/api/admin/snapshot', {
      headers: bearerHeader(token),
    });
    return {
      requests: ensureArray(raw?.requests),
      email_logs: ensureArray(raw?.email_logs),
      seva_ledger: ensureArray(raw?.seva_ledger),
    };
  },

  adminApprove: (token: string, id: number, admin_note: string) =>
    requestJson<{
      request: AdminRequest;
      smtp: { sent: boolean; smtp_status: string; subject: string; error_detail: string };
    }>(`/api/admin/requests/${id}/approve`, {
      method: 'POST',
      headers: bearerHeader(token),
      body: JSON.stringify({ admin_note }),
    }),

  adminReject: (token: string, id: number, admin_note: string) =>
    requestJson<{ request: AdminRequest }>(`/api/admin/requests/${id}/reject`, {
      method: 'POST',
      headers: bearerHeader(token),
      body: JSON.stringify({ admin_note }),
    }),

  resendApprovalEmail: (token: string, requestId: number) =>
    requestJson<{
      request: AdminRequest;
      smtp: { sent: boolean; smtp_status: string; subject: string; error_detail: string };
    }>(`/api/requests/${requestId}/resend-email`, {
      method: 'POST',
      headers: bearerHeader(token),
    }),

  exportLedger: async (token: string, format: 'csv' | 'json') => {
    const res = await fetch(apiUrl(`/api/admin/export?format=${format}`), {
      headers: bearerHeader(token),
    });
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bhajansankara_ledger.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  },

  verifyTeamCode: (code: string, signal?: AbortSignal) =>
    requestJson<{ ok: boolean; token: string }>('/api/admin/login', {
      method: 'POST',
      signal,
      body: JSON.stringify({ pin: code }),
    }),

  createEvent: (payload: {
    code: string;
    title: string;
    event_date_label: string;
    venue: string;
    program: string;
    notes: string;
  }) =>
    requestJson<ConcertEvent>('/api/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listGallery: (options?: { includeHidden?: boolean; code?: string }) => {
    const inc = options?.includeHidden ? '?include_hidden=true' : '';
    return requestJson<{ gallery: GalleryItem[] }>(`/api/gallery${inc}`, {
      headers: options?.code ? { 'X-Team-Code': options.code } : undefined,
    });
  },

  createGallery: (payload: {
    code: string;
    title: string;
    category: string;
    location: string;
    date_label: string;
    songs: string;
    description: string;
  }) =>
    requestJson<GalleryItem>('/api/gallery', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadGalleryMedia: (
    formData: FormData,
    onProgress?: (percent: number, loadedBytes?: number, totalBytes?: number) => void
  ): Promise<GalleryItem> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', apiUrl('/api/gallery/upload'));
      xhr.timeout = 30 * 60 * 1000; // 30 minutes for large 450 MB+ HD video uploads

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)), evt.loaded, evt.total);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (onProgress) onProgress(100);
          try {
            resolve(JSON.parse(xhr.responseText) as GalleryItem);
          } catch {
            reject(new Error('Invalid JSON response from upload server'));
          }
          return;
        }
        try {
          const err = JSON.parse(xhr.responseText) as { detail?: string; error?: string };
          reject(new Error(err.detail || err.error || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading media. Check your connection.'));
      xhr.ontimeout = () => reject(new Error(COLD_START_MESSAGE));
      xhr.send(formData);
    }),

  updateGalleryItem: (
    id: number,
    payload: {
      code: string;
      title?: string;
      category?: string;
      location?: string;
      date_label?: string;
      songs?: string;
      description?: string;
      is_visible?: boolean;
      is_featured?: boolean;
      display_order?: number;
    }
  ) =>
    requestJson<GalleryItem>(`/api/gallery/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteGalleryItem: (id: number, code: string) =>
    requestJson<{ ok: boolean; deleted_id: number }>(`/api/gallery/${id}`, {
      method: 'DELETE',
      headers: { 'X-Team-Code': code },
    }),

  createLyric: (payload: {
    code: string;
    title: string;
    language: string;
    metadata: string;
    lyrics_text: string;
  }) =>
    requestJson<LyricItem>('/api/lyrics', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createSeva: (payload: {
    category: string;
    amount: number;
    donor_name: string;
    donor_email?: string;
    phone: string;
    sankalpam: string;
    upi_txn_id: string;
  }) =>
    requestJson<SevaCreateResponse>('/api/seva', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  subscribeRealtime: (onSync: () => void) => {
    if (typeof EventSource === 'undefined') {
      return () => {};
    }
    try {
      const es = new EventSource(apiUrl('/api/stream'));
      es.addEventListener('sync', () => onSync());
      es.onerror = () => {
        es.close();
      };
      return () => es.close();
    } catch {
      return () => {};
    }
  },
};

export function timeToMinutes(hhmm: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function formatTime12h(hhmm: string): string {
  const mins = timeToMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function checkClientTimeConflict(
  slots: CalendarSlot[],
  dateISO: string,
  candidateTime: string
): { conflict: boolean; reason: string } {
  const candMins = timeToMinutes(candidateTime);
  if (candMins === null) return { conflict: false, reason: '' };
  const safeSlots = Array.isArray(slots) ? slots : [];
  const daySlots = safeSlots.filter((s) => s.slot_date === dateISO && s.status !== 'available');
  for (const s of daySlots) {
    const rMins = timeToMinutes(s.slot_time);
    if (rMins === null) continue;
    if (Math.abs(candMins - rMins) < 180) {
      return {
        conflict: true,
        reason: `±3 hour conflict: A ${s.status} slot already exists at ${formatTime12h(s.slot_time)} (${s.slot_time}) on ${dateISO}.`,
      };
    }
  }
  return { conflict: false, reason: '' };
}
