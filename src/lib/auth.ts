export interface OrgSessionInfo {
  email: string;
  orgId: string;
  role: 'admin' | 'member';
  expiresAt: string;
}

export interface AuthStatusPayload {
  authenticated: boolean;
  setupRequired: boolean;
  session: OrgSessionInfo | null;
}

// Keep the bearer token strictly in JavaScript memory (never localStorage or sessionStorage).
let memoryToken: string | null = null;
let memorySession: OrgSessionInfo | null = null;

export function getAuthToken(): string | null {
  return memoryToken;
}

export function getCachedSession(): OrgSessionInfo | null {
  return memorySession;
}

export function clearAuthState(): void {
  memoryToken = null;
  memorySession = null;
}

export function buildAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  if (!memoryToken) return { ...extra };
  return {
    ...extra,
    Authorization: `Bearer ${memoryToken}`,
  };
}

export async function fetchAuthStatus(): Promise<AuthStatusPayload> {
  const res = await fetch('/api/auth/session', {
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    return { authenticated: false, setupRequired: false, session: null };
  }
  const data = (await res.json()) as AuthStatusPayload;
  if (data.authenticated && data.session) {
    memorySession = data.session;
  } else {
    memorySession = null;
    if (!data.authenticated) memoryToken = null;
  }
  return data;
}

export async function setupOrgAdmin(params: {
  orgId: string;
  email: string;
  password: string;
}): Promise<OrgSessionInfo> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    token?: string;
    session?: OrgSessionInfo;
    error?: string;
  };
  if (!res.ok || !data.token || !data.session) {
    throw new Error(data.error || 'Could not initialize organization admin.');
  }
  memoryToken = data.token;
  memorySession = data.session;
  return data.session;
}

export async function loginOrg(params: {
  email: string;
  password: string;
}): Promise<OrgSessionInfo> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    token?: string;
    session?: OrgSessionInfo;
    error?: string;
  };
  if (!res.ok || !data.token || !data.session) {
    throw new Error(data.error || 'Sign-in failed.');
  }
  memoryToken = data.token;
  memorySession = data.session;
  return data.session;
}

export async function logoutOrg(): Promise<void> {
  try {
    if (memoryToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: buildAuthHeaders(),
      });
    }
  } finally {
    clearAuthState();
  }
}
