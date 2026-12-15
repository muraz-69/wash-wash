import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../src/db/index.ts';
import { shopSettings, staff } from '../../../src/db/schema.ts';
import { eq } from 'drizzle-orm';
import {
  AuthError,
  OWNER_UID,
  STAFF_UID,
  checkPinRateLimit,
  clearPinAttempts,
  ensureShopRolesExist,
  getAuthenticatedStaff,
  hashPin,
  isValidPinFormat,
  issueStaffSessionToken,
  recordFailedPinAttempt,
  verifyPin,
} from '../../../src/lib/auth-server.ts';

export const dynamic = 'force-dynamic';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  return forwarded.split(',')[0]?.trim() || 'shop-client';
}

function getValidEnvPin(value: string | undefined): string {
  const cleaned = (value || '').trim().replace(/^["']|["']$/g, '');
  return isValidPinFormat(cleaned) ? cleaned : '';
}

export async function GET() {
  try {
    const [{ ownerRow, staffRow }, shopRows] = await Promise.all([
      ensureShopRolesExist(),
      db.select().from(shopSettings).where(eq(shopSettings.id, 'default')),
    ]);

    const envOwnerPin = getValidEnvPin(process.env.OWNER_INITIAL_PIN);
    const envStaffPin = getValidEnvPin(process.env.STAFF_INITIAL_PIN);

    const ownerConfigured = Boolean(envOwnerPin || (ownerRow.pinHash && ownerRow.pinSalt));
    const staffConfigured = Boolean(envStaffPin || (staffRow.pinHash && staffRow.pinSalt));

    return NextResponse.json(
      {
        pinsConfigured: ownerConfigured && staffConfigured,
        shopName: shopRows[0]?.shopName || 'Laundry Desk',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('PIN auth status check failed');
    return NextResponse.json(
      { error: error.message || 'Could not check shop lock status.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || '');
    const clientKey = getClientKey(req);

    // 1. One-time First-Run PIN Setup (locks itself permanently once Owner & Staff PINs exist)
    if (action === 'setup_pins') {
      const { ownerRow, staffRow } = await ensureShopRolesExist();
      const envOwnerPin = getValidEnvPin(process.env.OWNER_INITIAL_PIN);
      const alreadyClaimed =
        Boolean(envOwnerPin) ||
        (Boolean(ownerRow.pinHash && ownerRow.pinSalt) &&
          Boolean(staffRow.pinHash && staffRow.pinSalt));

      if (alreadyClaimed) {
        return NextResponse.json(
          { error: 'Shop PINs are already set. Enter your PIN to unlock.' },
          { status: 403 }
        );
      }

      const ownerPin = String(body.ownerPin || '').trim();
      const staffPin = String(body.staffPin || '').trim();

      if (!isValidPinFormat(ownerPin) || !isValidPinFormat(staffPin)) {
        return NextResponse.json(
          { error: 'Both Owner PIN and Staff PIN must be 4 to 6 numbers.' },
          { status: 400 }
        );
      }
      if (ownerPin === staffPin) {
        return NextResponse.json(
          { error: 'Owner PIN and Staff PIN must be different numbers.' },
          { status: 400 }
        );
      }

      const ownerCred = hashPin(ownerPin);
      const staffCred = hashPin(staffPin);

      await db.transaction(async (tx) => {
        await tx
          .update(staff)
          .set({ pinHash: ownerCred.hash, pinSalt: ownerCred.salt })
          .where(eq(staff.uid, OWNER_UID));
        await tx
          .update(staff)
          .set({ pinHash: staffCred.hash, pinSalt: staffCred.salt })
          .where(eq(staff.uid, STAFF_UID));
      });

      const token = issueStaffSessionToken(ownerRow);
      return NextResponse.json({
        token,
        user: {
          id: ownerRow.id,
          uid: ownerRow.uid,
          displayName: ownerRow.displayName,
          role: 'owner',
          preferredLang: ownerRow.preferredLang === 'sw' ? 'sw' : 'en',
        },
      });
    }

    // 2. PIN Login (verifies PIN strictly on the server with rate-limiting)
    if (action === 'login') {
      if (!checkPinRateLimit(clientKey)) {
        return NextResponse.json(
          { error: 'Too many wrong PIN attempts. Wait 1 minute and try again.' },
          { status: 429 }
        );
      }

      const role = body.role === 'owner' ? 'owner' : 'staff';
      const pin = String(body.pin || '').trim();
      if (!isValidPinFormat(pin)) {
        recordFailedPinAttempt(clientKey);
        return NextResponse.json(
          { error: 'Enter a valid 4 to 6 digit PIN.' },
          { status: 400 }
        );
      }

      const { ownerRow, staffRow } = await ensureShopRolesExist();
      const targetRow = role === 'owner' ? ownerRow : staffRow;
      const envPin =
        role === 'owner'
          ? getValidEnvPin(process.env.OWNER_INITIAL_PIN)
          : getValidEnvPin(process.env.STAFF_INITIAL_PIN);

      let matched = false;
      if (envPin) {
        const envBuf = Buffer.from(envPin, 'utf8');
        const pinBuf = Buffer.from(pin, 'utf8');
        matched =
          envBuf.length === pinBuf.length &&
          crypto.timingSafeEqual(envBuf, pinBuf);
      } else if (targetRow.pinHash && targetRow.pinSalt) {
        matched = verifyPin(pin, targetRow.pinHash, targetRow.pinSalt);
      } else {
        return NextResponse.json(
          { error: 'PINs are not set up yet. Reload to set your first PINs.' },
          { status: 400 }
        );
      }

      if (!matched) {
        recordFailedPinAttempt(clientKey);
        return NextResponse.json(
          {
            error:
              role === 'owner'
                ? 'Wrong Owner PIN. Please try again.'
                : 'Wrong Staff PIN. Please try again.',
          },
          { status: 401 }
        );
      }

      clearPinAttempts(clientKey);
      const token = issueStaffSessionToken(targetRow);
      return NextResponse.json({
        token,
        user: {
          id: targetRow.id,
          uid: targetRow.uid,
          displayName: targetRow.displayName,
          role: targetRow.role === 'owner' ? 'owner' : 'counter',
          preferredLang: targetRow.preferredLang === 'sw' ? 'sw' : 'en',
        },
      });
    }

    // 3. Owner-Only PIN Change (from Settings)
    if (action === 'change_pins') {
      const currentStaff = await getAuthenticatedStaff(req);
      if (currentStaff.role !== 'owner') {
        return NextResponse.json(
          { error: 'Only the Owner can change shop PINs.' },
          { status: 403 }
        );
      }

      const targetRole = body.targetRole === 'owner' ? 'owner' : 'staff';
      const newPin = String(body.newPin || '').trim();
      if (!isValidPinFormat(newPin)) {
        return NextResponse.json(
          { error: 'PIN must be 4 to 6 digits (numbers only).' },
          { status: 400 }
        );
      }

      const { ownerRow, staffRow } = await ensureShopRolesExist();
      // Ensure new Owner PIN doesn't collide with Staff PIN and vice versa
      const otherRow = targetRole === 'owner' ? staffRow : ownerRow;
      if (
        otherRow.pinHash &&
        otherRow.pinSalt &&
        verifyPin(newPin, otherRow.pinHash, otherRow.pinSalt)
      ) {
        return NextResponse.json(
          { error: 'Owner PIN and Staff PIN must be different numbers.' },
          { status: 400 }
        );
      }

      const cred = hashPin(newPin);
      const targetUid = targetRole === 'owner' ? OWNER_UID : STAFF_UID;
      await db
        .update(staff)
        .set({ pinHash: cred.hash, pinSalt: cred.salt })
        .where(eq(staff.uid, targetUid));

      return NextResponse.json({
        ok: true,
        message:
          targetRole === 'owner'
            ? 'Owner PIN updated successfully.'
            : 'Staff PIN updated successfully.',
      });
    }

    return NextResponse.json({ error: 'Unknown PIN action.' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('PIN auth API error');
    return NextResponse.json(
      { error: error.message || 'PIN verification failed.' },
      { status: 500 }
    );
  }
}
