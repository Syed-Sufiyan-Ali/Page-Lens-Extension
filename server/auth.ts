import crypto from 'node:crypto';
import { conflict, forbidden, unauthorized } from './errors.ts';
import {
  countOrgAccounts,
  createOrgAccount,
  findOrgAccountByEmail,
  getSupabaseConfig,
  recordAuditEvent,
  type StoredOrgAccount,
} from './db.ts';

export type OrgRole = 'admin' | 'member';

export interface AuthSession {
  userId: string;
  email: string;
  orgId: string;
  role: OrgRole;
  jti: string;
  exp: number;
  provider: 'local' | 'env' | 'supabase';
}

interface TokenPayload {
  sub: string;
  email: string;
  orgId: string;
  role: OrgRole;
  jti: string;
  iat: number;
  exp: number;
}

const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

// Store fallback ephemeral secret and revoked token JTIs on globalThis so dev reloads stay consistent
const secretGlobalKey = '__pagelens_ephemeral_session_secret__';
const revokedGlobalKey = '__pagelens_revoked_jtis__';
const g = globalThis as typeof globalThis & {
  [secretGlobalKey]?: string;
  [revokedGlobalKey]?: Map<string, number>;
};

function getSessionSecret(): string {
  const configured = process.env.PAGELENS_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!g[secretGlobalKey]) {
    g[secretGlobalKey] = crypto.randomBytes(32).toString('hex');
  }
  return g[secretGlobalKey]!;
}

function getRevokedJtis(): Map<string, number> {
  if (!g[revokedGlobalKey]) {
    g[revokedGlobalKey] = new Map<string, number>();
  }
  return g[revokedGlobalKey]!;
}

function pruneRevokedJtis(): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const map = getRevokedJtis();
  for (const [jti, exp] of map.entries()) {
    if (exp <= nowSec) map.delete(jti);
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getEnvAdminConfig(): {
  orgId: string;
  email: string;
  password: string;
} | null {
  const email = process.env.PAGELENS_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.PAGELENS_ADMIN_PASSWORD;
  if (!email || !password || password.length < 8) return null;
  const orgId = (process.env.PAGELENS_ORG_ID?.trim() || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  return { orgId: orgId || 'default', email, password };
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function signPayload(encodedPayload: string): string {
  return base64UrlEncode(
    crypto.createHmac('sha256', getSessionSecret()).update(encodedPayload).digest(),
  );
}

export function issueSessionToken(params: {
  userId: string;
  email: string;
  orgId: string;
  role: OrgRole;
}): { token: string; session: AuthSession } {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = {
    sub: params.userId,
    email: params.email.toLowerCase(),
    orgId: params.orgId,
    role: params.role,
    jti: crypto.randomUUID(),
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encoded);
  return {
    token: `${encoded}.${signature}`,
    session: {
      userId: payload.sub,
      email: payload.email,
      orgId: payload.orgId,
      role: payload.role,
      jti: payload.jti,
      exp: payload.exp,
      provider: 'local',
    },
  };
}

function verifyLocalToken(token: string): AuthSession | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig || sig.includes('.')) return null;

  const expectedSig = signPayload(encoded);
  if (!safeEqualStrings(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as TokenPayload;
    if (!parsed.sub || !parsed.email || !parsed.orgId || !parsed.jti || !parsed.exp) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp <= nowSec) return null;
    if (getRevokedJtis().has(parsed.jti)) return null;
    return {
      userId: parsed.sub,
      email: parsed.email,
      orgId: parsed.orgId,
      role: parsed.role === 'admin' ? 'admin' : 'member',
      jti: parsed.jti,
      exp: parsed.exp,
      provider: 'local',
    };
  } catch {
    return null;
  }
}

async function verifySupabaseJwt(token: string): Promise<AuthSession | null> {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  // Supabase Auth JWTs have 3 dot-separated segments
  if (token.split('.').length !== 3) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${cfg.url}/auth/v1/user`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as {
      id?: string;
      email?: string;
      app_metadata?: { org_id?: string; role?: string };
    };
    if (!user.id || !user.email) return null;
    const orgId =
      typeof user.app_metadata?.org_id === 'string' && user.app_metadata.org_id.trim()
        ? user.app_metadata.org_id.trim()
        : null;
    if (!orgId) {
      // Fail closed if Supabase user has no assigned org_id claim
      return null;
    }
    return {
      userId: user.id,
      email: user.email.toLowerCase(),
      orgId,
      role: user.app_metadata?.role === 'admin' ? 'admin' : 'member',
      jti: `sb:${user.id}`,
      exp: Math.floor(Date.now() / 1000) + 3600,
      provider: 'supabase',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function extractBearerToken(
  headers: Record<string, string | string[] | undefined>,
): string | null {
  const raw = headers.authorization ?? headers.Authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

export async function getSessionFromRequest(req: {
  headers?: Record<string, string | string[] | undefined>;
}): Promise<AuthSession | null> {
  const token = extractBearerToken(req.headers ?? {});
  if (!token) return null;

  const localSession = verifyLocalToken(token);
  if (localSession) return localSession;

  return verifySupabaseJwt(token);
}

export async function requireAuthSession(req: {
  headers?: Record<string, string | string[] | undefined>;
}): Promise<AuthSession> {
  const session = await getSessionFromRequest(req);
  if (!session) {
    throw unauthorized('Sign in required to access organization records.');
  }
  return session;
}

export async function requireAdminSession(req: {
  headers?: Record<string, string | string[] | undefined>;
}): Promise<AuthSession> {
  const session = await requireAuthSession(req);
  if (session.role !== 'admin') {
    throw forbidden('Organization admin permission is required for this action.');
  }
  return session;
}

export async function getAuthStatus(req: {
  headers?: Record<string, string | string[] | undefined>;
}): Promise<{
  authenticated: boolean;
  setupRequired: boolean;
  session: {
    email: string;
    orgId: string;
    role: OrgRole;
    expiresAt: string;
  } | null;
}> {
  const session = await getSessionFromRequest(req);
  const envAdmin = getEnvAdminConfig();
  const accountCount = envAdmin ? 1 : await countOrgAccounts();
  return {
    authenticated: Boolean(session),
    setupRequired: !envAdmin && accountCount === 0,
    session: session
      ? {
          email: session.email,
          orgId: session.orgId,
          role: session.role,
          expiresAt: new Date(session.exp * 1000).toISOString(),
        }
      : null,
  };
}

export async function setupInitialOrgAdmin(params: {
  orgId: string;
  email: string;
  password: string;
}): Promise<{ token: string; session: AuthSession }> {
  if (getEnvAdminConfig()) {
    throw conflict(
      'Organization admin is already configured via server environment variables.',
      'SETUP_LOCKED',
    );
  }
  const existingCount = await countOrgAccounts();
  if (existingCount > 0) {
    throw conflict(
      'Initial organization setup has already been completed. Please sign in.',
      'SETUP_LOCKED',
    );
  }

  const account: StoredOrgAccount = {
    id: crypto.randomUUID(),
    orgId: params.orgId.trim(),
    email: params.email.trim().toLowerCase(),
    passwordHash: hashPassword(params.password),
    role: 'admin',
    createdAt: new Date().toISOString(),
  };

  await createOrgAccount(account);
  const issued = issueSessionToken({
    userId: account.id,
    email: account.email,
    orgId: account.orgId,
    role: account.role,
  });

  await recordAuditEvent({
    orgId: account.orgId,
    actor: account.email,
    action: 'auth.org_initialized',
    target: account.orgId,
  });

  return issued;
}

export async function loginWithCredentials(params: {
  email: string;
  password: string;
}): Promise<{ token: string; session: AuthSession }> {
  const normalizedEmail = params.email.trim().toLowerCase();

  const envAdmin = getEnvAdminConfig();
  if (envAdmin && safeEqualStrings(normalizedEmail, envAdmin.email)) {
    if (safeEqualStrings(params.password, envAdmin.password)) {
      const issued = issueSessionToken({
        userId: `env-admin:${envAdmin.orgId}`,
        email: envAdmin.email,
        orgId: envAdmin.orgId,
        role: 'admin',
      });
      await recordAuditEvent({
        orgId: envAdmin.orgId,
        actor: envAdmin.email,
        action: 'auth.login',
        metadata: { provider: 'env' },
      });
      return issued;
    }
    throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  const account = await findOrgAccountByEmail(normalizedEmail);
  if (!account || !verifyPassword(params.password, account.passwordHash)) {
    throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  const issued = issueSessionToken({
    userId: account.id,
    email: account.email,
    orgId: account.orgId,
    role: account.role,
  });

  await recordAuditEvent({
    orgId: account.orgId,
    actor: account.email,
    action: 'auth.login',
    metadata: { role: account.role },
  });

  return issued;
}

export async function registerOrgMember(
  adminSession: AuthSession,
  params: { email: string; password: string; role: OrgRole },
): Promise<{ id: string; email: string; orgId: string; role: OrgRole }> {
  const existing = await findOrgAccountByEmail(params.email);
  if (existing) {
    throw conflict('An account with that email already exists.', 'ACCOUNT_EXISTS');
  }
  const account: StoredOrgAccount = {
    id: crypto.randomUUID(),
    orgId: adminSession.orgId,
    email: params.email.trim().toLowerCase(),
    passwordHash: hashPassword(params.password),
    role: params.role,
    createdAt: new Date().toISOString(),
  };
  await createOrgAccount(account);
  await recordAuditEvent({
    orgId: adminSession.orgId,
    actor: adminSession.email,
    action: 'auth.member_created',
    target: account.email,
    metadata: { role: account.role },
  });
  return {
    id: account.id,
    email: account.email,
    orgId: account.orgId,
    role: account.role,
  };
}

export function revokeSession(session: AuthSession): void {
  pruneRevokedJtis();
  getRevokedJtis().set(session.jti, session.exp);
}
