import { NextRequest, NextResponse } from 'next/server';
import { AuthError, getAuthenticatedStaff } from '../../../src/lib/auth-server.ts';
import { db } from '../../../src/db/index.ts';
import { rates, staff } from '../../../src/db/schema.ts';
import { eq, asc } from 'drizzle-orm';

export async function POST(req: NextRequest) {
  try {
    const currentStaff = await getAuthenticatedStaff(req);
    const body = await req.json();
    const { action } = body;

    // Any worker can update their preferred language (English / Kiswahili)
    if (action === 'set_language') {
      const lang = body.lang === 'sw' ? 'sw' : 'en';
      await db
        .update(staff)
        .set({ preferredLang: lang })
        .where(eq(staff.id, currentStaff.id));
      return NextResponse.json({ preferredLang: lang });
    }

    // Owner-only rate and staff management actions
    if (currentStaff.role !== 'owner') {
      return NextResponse.json(
        { error: 'Only the shop owner can change prices or staff roles.' },
        { status: 403 }
      );
    }

    if (action === 'save_rate') {
      const { id, label, unit, priceMinor, active } = body;
      if (!label || !label.trim() || priceMinor < 0) {
        return NextResponse.json(
          { error: 'Enter a valid item name and non-negative price.' },
          { status: 400 }
        );
      }

      if (id) {
        await db
          .update(rates)
          .set({
            label: label.trim(),
            unit,
            priceMinor: Math.round(priceMinor),
            active: Boolean(active),
          })
          .where(eq(rates.id, id));
      } else {
        await db.insert(rates).values({
          label: label.trim(),
          unit: unit || 'piece',
          priceMinor: Math.round(priceMinor),
          active: true,
        });
      }

      const allRates = await db.select().from(rates).orderBy(asc(rates.label));
      return NextResponse.json({ rates: allRates });
    }

    if (action === 'update_staff_role') {
      const { staffId, role, active } = body;
      if (!['owner', 'counter', 'wash'].includes(role)) {
        return NextResponse.json({ error: 'Invalid staff role.' }, { status: 400 });
      }
      await db
        .update(staff)
        .set({ role, active: Boolean(active) })
        .where(eq(staff.id, staffId));
      const allStaff = await db
        .select({
          id: staff.id,
          uid: staff.uid,
          email: staff.email,
          displayName: staff.displayName,
          role: staff.role,
          active: staff.active,
          preferredLang: staff.preferredLang,
        })
        .from(staff)
        .orderBy(asc(staff.displayName));
      return NextResponse.json({ staffList: allStaff });
    }

    return NextResponse.json({ error: 'Unknown setting action.' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Rates/Settings API error');
    return NextResponse.json(
      { error: error.message || 'Failed to update shop settings.' },
      { status: 400 }
    );
  }
}
