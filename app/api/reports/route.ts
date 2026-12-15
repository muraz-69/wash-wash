import { NextRequest, NextResponse } from 'next/server';
import { AuthError, getAuthenticatedStaff } from '../../../src/lib/auth-server.ts';
import { getOwnerReport } from '../../../src/db/repository.ts';
import { db } from '../../../src/db/index.ts';
import { expenses } from '../../../src/db/schema.ts';
import { eq } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const currentStaff = await getAuthenticatedStaff(req);
    if (currentStaff.role !== 'owner') {
      return NextResponse.json(
        { error: 'Only the shop owner can open financial reports.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const periodParam = searchParams.get('period') || 'this_week';
    const validPeriod = ['this_week', 'last_week', 'this_month', 'last_month'].includes(
      periodParam
    )
      ? (periodParam as 'this_week' | 'last_week' | 'this_month' | 'last_month')
      : 'this_week';

    const report = await getOwnerReport(validPeriod, currentStaff);
    return NextResponse.json({ report });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Reports GET error');
    return NextResponse.json(
      { error: error.message || 'Failed to load owner report.' },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentStaff = await getAuthenticatedStaff(req);
    if (currentStaff.role !== 'owner') {
      return NextResponse.json(
        { error: 'Only the shop owner can record or reverse expenses.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'add_expense') {
      const { category, amountMinor, paidAt, note, requestKey } = body;
      if (!amountMinor || amountMinor <= 0) {
        return NextResponse.json(
          { error: 'Enter an expense amount greater than KES 0.' },
          { status: 400 }
        );
      }

      const existing = await db
        .select()
        .from(expenses)
        .where(eq(expenses.requestKey, requestKey));
      if (!existing[0]) {
        await db.insert(expenses).values({
          category: category || 'Other',
          amountMinor: Math.round(amountMinor),
          paidAt: paidAt ? new Date(paidAt) : new Date(),
          note: note?.trim() || null,
          staffId: currentStaff.id,
          requestKey,
        });
      }

      const report = await getOwnerReport(body.period || 'this_week', currentStaff);
      return NextResponse.json({ report });
    }

    if (action === 'reverse_expense') {
      const { expenseId, reason, requestKey } = body;
      if (!reason || !reason.trim()) {
        return NextResponse.json(
          { error: 'Enter a reason before reversing an expense.' },
          { status: 400 }
        );
      }

      const existingReq = await db
        .select()
        .from(expenses)
        .where(eq(expenses.requestKey, requestKey));
      if (!existingReq[0]) {
        const origRows = await db
          .select()
          .from(expenses)
          .where(eq(expenses.id, expenseId));
        const orig = origRows[0];
        if (!orig || orig.reversesId) {
          return NextResponse.json(
            { error: 'Original expense not found or cannot be reversed.' },
            { status: 400 }
          );
        }

        const alreadyReversed = await db
          .select()
          .from(expenses)
          .where(eq(expenses.reversesId, expenseId));
        if (alreadyReversed[0]) {
          return NextResponse.json(
            { error: 'This expense has already been reversed.' },
            { status: 400 }
          );
        }

        await db.insert(expenses).values({
          category: orig.category,
          amountMinor: orig.amountMinor,
          paidAt: new Date(),
          note: `Reversal of ${orig.note || orig.category}`,
          staffId: currentStaff.id,
          reversesId: orig.id,
          reason: reason.trim(),
          requestKey,
        });
      }

      const report = await getOwnerReport(body.period || 'this_week', currentStaff);
      return NextResponse.json({ report });
    }

    return NextResponse.json({ error: 'Unknown report action.' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Reports POST error');
    return NextResponse.json(
      { error: error.message || 'Expense operation failed.' },
      { status: 400 }
    );
  }
}
