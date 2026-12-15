import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { adminAuth } from './firebase-admin.ts';
import { db } from '../db/index.ts';
import { staff } from '../db/schema.ts';
import { eq } from 'drizzle-orm';

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

export interface AuthenticatedStaff {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: 'owner' | 'counter' | 'wash';
  active: boolean;
  preferredLang: 'en' | 'sw';
}

export const OWNER_UID = 'demo-owner-wanjiku';
export const STAFF_UID = 'demo-counter-grace';

const globalForAuth = globalThis as unknown as {
  __laundrySessionSecret?: string;
  __pinAttempts?: Map<string, { count: number; resetAt: number }>;
};

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!globalForAuth.__laundrySessionSecret) {
    globalForAuth.__laundrySessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__laundrySessionSecret;
}

export function hashPin(pin: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPin(pin: string, hash: string, salt: string): boolean {
  try {
    const derived = crypto.scryptSync(pin, salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function checkPinRateLimit(clientKey: string): boolean {
  if (!globalForAuth.__pinAttempts) {
    globalForAuth.__pinAttempts = new Map();
  }
  const now = Date.now();
  const entry = globalForAuth.__pinAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    return true;
  }
  return entry.count < 6;
}

export function recordFailedPinAttempt(clientKey: string): void {
  if (!globalForAuth.__pinAttempts) {
    globalForAuth.__pinAttempts = new Map();
  }
  const now = Date.now();
  const entry = globalForAuth.__pinAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    globalForAuth.__pinAttempts.set(clientKey, {
      count: 1,
      resetAt: now + 60_000,
    });
  } else {
    entry.count += 1;
  }
}

export function clearPinAttempts(clientKey: string): void {
  globalForAuth.__pinAttempts?.delete(clientKey);
}

interface SessionPayload {
  sub: string;
  uid: string;
  role: 'owner' | 'counter' | 'wash';
  iat: number;
  exp: number;
}

export function issueStaffSessionToken(staffRow: {
  id: string;
  uid: string;
  role: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: staffRow.id,
    uid: staffRow.uid,
    role: staffRow.role as 'owner' | 'counter' | 'wash',
    iat: nowSec,
    exp: nowSec + 12 * 3600, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `ld1.${encoded}.${sig}`;
}

export function verifyStaffSessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('ld1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!parsed.sub || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function ensureShopRolesExist() {
  const [ownerRows, staffRows] = await Promise.all([
    db.select().from(staff).where(eq(staff.uid, OWNER_UID)),
    db.select().from(staff).where(eq(staff.uid, STAFF_UID)),
  ]);

  let ownerRow = ownerRows[0];
  let staffRow = staffRows[0];

  if (!ownerRow) {
    const inserted = await db
      .insert(staff)
      .values({
        uid: OWNER_UID,
        email: 'owner@laundrydesk.co.ke',
        displayName: 'Owner',
        role: 'owner',
        active: true,
        preferredLang: 'en',
      })
      .returning();
    ownerRow = inserted[0];
  }

  if (!staffRow) {
    const inserted = await db
      .insert(staff)
      .values({
        uid: STAFF_UID,
        email: 'staff@laundrydesk.co.ke',
        displayName: 'Staff',
        role: 'counter',
        active: true,
        preferredLang: 'en',
      })
      .returning();
    staffRow = inserted[0];
  }

  return { ownerRow, staffRow };
}

/**
 * Verifies the incoming request's signed PIN session Bearer token (or Firebase ID token)
 * strictly on the server. Never trusts unsigned client role headers.
 */
export async function getAuthenticatedStaff(
  req: NextRequest
): Promise<AuthenticatedStaff> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AuthError('Please enter your PIN to continue.', 401);
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new AuthError('Please enter your PIN to continue.', 401);
  }

  // 1. Verify HMAC-signed Laundry Desk PIN session token
  const session = verifyStaffSessionToken(token);
  if (session) {
    const rows = await db
      .select()
      .from(staff)
      .where(eq(staff.id, session.sub));
    const found = rows[0];
    if (!found || !found.active) {
      throw new AuthError('Session expired. Please enter your PIN again.', 401);
    }
    return {
      id: found.id,
      uid: found.uid,
      email: found.email,
      displayName: found.displayName,
      role: found.role as 'owner' | 'counter' | 'wash',
      active: found.active,
      preferredLang: (found.preferredLang === 'sw' ? 'sw' : 'en') as 'en' | 'sw',
    };
  }

  // 2. Optional fallback: verify Firebase ID token if signed in via Firebase Auth
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email || 'staff@laundrydesk.co.ke';
    const displayName = decoded.name || email.split('@')[0] || 'Shop Staff';

    const existing = await db
      .select()
      .from(staff)
      .where(eq(staff.uid, decoded.uid));
    if (existing[0] && existing[0].active) {
      return {
        id: existing[0].id,
        uid: existing[0].uid,
        email: existing[0].email,
        displayName: existing[0].displayName,
        role: existing[0].role as 'owner' | 'counter' | 'wash',
        active: existing[0].active,
        preferredLang: (existing[0].preferredLang === 'sw' ? 'sw' : 'en') as
          | 'en'
          | 'sw',
      };
    }

    const upserted = await db
      .insert(staff)
      .values({
        uid: decoded.uid,
        email,
        displayName,
        role: 'counter',
        active: true,
        preferredLang: 'en',
      })
      .onConflictDoUpdate({
        target: staff.uid,
        set: { email },
      })
      .returning();

    const row = upserted[0];
    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      displayName: row.displayName,
      role: row.role as 'owner' | 'counter' | 'wash',
      active: row.active,
      preferredLang: (row.preferredLang === 'sw' ? 'sw' : 'en') as 'en' | 'sw',
    };
  } catch {
    throw new AuthError('Session expired. Please enter your PIN again.', 401);
  }
}
