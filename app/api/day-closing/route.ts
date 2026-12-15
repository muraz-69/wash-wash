import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../src/db/index.ts';
import { dayClosings, expenses, payments, staff } from '../../../src/db/schema.ts';
import { desc, eq } from 'drizzle-orm';
import { AuthError, getAuthenticatedStaff } from '../../../src/lib/auth-server.ts';
import {
  getNairobiDayRange,
  getNairobiTodayDateStr,
} from '../../../src/lib/shop-utils.ts';

export const dynamic = 'force-dynamic';

async function computeDayTotals(businessDate: string) {
  const { start, end } = getNairobiDayRange(businessDate);
  const startMs = start.getTime();
  const endMs = end.getTime();

  const [allPayments, allExpenses] = await Promise.all([
    db.select().from(payments),
    db.select().from(expenses),
  ]);

  let expectedCashMinor = 0;
  let expectedMpesaMinor = 0;
  let cashPaymentCount = 0;
  let mpesaPaymentCount = 0;

  for (const p of allPayments) {
    const t = p.createdAt.getTime();
    if (t >= startMs && t < endMs) {
      const signed = p.kind === 'receipt' ? p.amountMinor : -p.amountMinor;
      if (p.method === 'M-Pesa') {
        expectedMpesaMinor += signed;
        if (p.kind === 'receipt') mpesaPaymentCount += 1;
      } else {
        expectedCashMinor += signed;
        if (p.kind === 'receipt') cashPaymentCount += 1;
      }
    }
  }

  let cashExpensesMinor = 0;
  for (const ex of allExpenses) {
    const t = ex.paidAt.getTime();
    if (t >= startMs && t < endMs) {
      const signed = ex.reversesId ? -ex.amountMinor : ex.amountMinor;
      cashExpensesMinor += signed;
    }
  }

  const netExpectedCashInDrawerMinor = Math.max(
    0,
    expectedCashMinor - Math.max(0, cashExpensesMinor)
  );

  return {
    businessDate,
    expectedCashMinor: Math.max(0, expectedCashMinor),
    expectedMpesaMinor: Math.max(0, expectedMpesaMinor),
    cashExpensesMinor: Math.max(0, cashExpensesMinor),
    netExpectedCashInDrawerMinor,
    cashPaymentCount,
    mpesaPaymentCount,
  };
}

async function hydrateClosings() {
  const [closings, allStaff] = await Promise.all([
    db
      .select()
      .from(dayClosings)
      .orderBy(desc(dayClosings.businessDate))
      .limit(14),
    db.select().from(staff),
  ]);

  const staffMap = new Map(allStaff.map((s) => [s.id, s.displayName]));

  return closings.map((c) => ({
    id: c.id,
    businessDate: c.businessDate,
    expectedCashMinor: c.expectedCashMinor,
    expectedMpesaMinor: c.expectedMpesaMinor,
    cashExpensesMinor: c.cashExpensesMinor,
    countedCashMinor: c.countedCashMinor,
    varianceMinor: c.varianceMinor,
    staffNote: c.staffNote,
    submittedByName: staffMap.get(c.submittedBy) || 'Staff',
    submittedAt: c.submittedAt.toISOString(),
    verifiedByName: c.verifiedBy ? staffMap.get(c.verifiedBy) || 'Owner' : null,
    verifiedAt: c.verifiedAt ? c.verifiedAt.toISOString() : null,
    ownerNote: c.ownerNote,
    status: c.status as 'submitted' | 'verified',
  }));
}

export async function GET(req: NextRequest) {
  try {
    await getAuthenticatedStaff(req);
    const todayDate = getNairobiTodayDateStr();
    const [todaySummary, history] = await Promise.all([
      computeDayTotals(todayDate),
      hydrateClosings(),
    ]);
    const todayClosing =
      history.find((h) => h.businessDate === todayDate) || null;

    return NextResponse.json({
      todaySummary,
      todayClosing,
      history,
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Day closing GET error');
    return NextResponse.json(
      { error: error.message || 'Could not load daily close summary.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentStaff = await getAuthenticatedStaff(req);
    const body = await req.json();
    const action = String(body.action || '');
    const todayDate = getNairobiTodayDateStr();

    if (action === 'submit_closing') {
      const countedCashMinor = Math.round(Number(body.countedCashMinor ?? -1));
      if (!Number.isFinite(countedCashMinor) || countedCashMinor < 0) {
        return NextResponse.json(
          { error: 'Enter the cash amount counted in the drawer (0 or more).' },
          { status: 400 }
        );
      }
      const staffNote = String(body.staffNote || '').trim().slice(0, 240);

      // Compute fresh expected numbers strictly on the server
      const summary = await computeDayTotals(todayDate);
      const varianceMinor =
        countedCashMinor - summary.netExpectedCashInDrawerMinor;

      const existing = await db
        .select()
        .from(dayClosings)
        .where(eq(dayClosings.businessDate, todayDate));

      if (existing[0] && existing[0].status === 'verified' && currentStaff.role !== 'owner') {
        return NextResponse.json(
          { error: 'Today has already been verified by the Owner.' },
          { status: 403 }
        );
      }

      if (existing[0]) {
        await db
          .update(dayClosings)
          .set({
            expectedCashMinor: summary.expectedCashMinor,
            expectedMpesaMinor: summary.expectedMpesaMinor,
            cashExpensesMinor: summary.cashExpensesMinor,
            countedCashMinor,
            varianceMinor,
            staffNote: staffNote || null,
            submittedBy: currentStaff.id,
            submittedAt: new Date(),
            status: currentStaff.role === 'owner' ? 'verified' : 'submitted',
            verifiedBy: currentStaff.role === 'owner' ? currentStaff.id : null,
            verifiedAt: currentStaff.role === 'owner' ? new Date() : null,
          })
          .where(eq(dayClosings.id, existing[0].id));
      } else {
        await db.insert(dayClosings).values({
          businessDate: todayDate,
          expectedCashMinor: summary.expectedCashMinor,
          expectedMpesaMinor: summary.expectedMpesaMinor,
          cashExpensesMinor: summary.cashExpensesMinor,
          countedCashMinor,
          varianceMinor,
          staffNote: staffNote || null,
          submittedBy: currentStaff.id,
          status: currentStaff.role === 'owner' ? 'verified' : 'submitted',
          verifiedBy: currentStaff.role === 'owner' ? currentStaff.id : null,
          verifiedAt: currentStaff.role === 'owner' ? new Date() : null,
        });
      }

      const history = await hydrateClosings();
      const todayClosing =
        history.find((h) => h.businessDate === todayDate) || null;
      return NextResponse.json({
        todaySummary: summary,
        todayClosing,
        history,
      });
    }

    if (action === 'verify_closing') {
      if (currentStaff.role !== 'owner') {
        return NextResponse.json(
          { error: 'Only the Owner can verify a daily cash handover.' },
          { status: 403 }
        );
      }

      const closingId = String(body.closingId || '');
      const ownerNote = String(body.ownerNote || '').trim().slice(0, 240);
      if (!closingId) {
        return NextResponse.json(
          { error: 'Missing day closing record ID.' },
          { status: 400 }
        );
      }

      const updated = await db
        .update(dayClosings)
        .set({
          status: 'verified',
          verifiedBy: currentStaff.id,
          verifiedAt: new Date(),
          ownerNote: ownerNote || null,
        })
        .where(eq(dayClosings.id, closingId))
        .returning();

      if (!updated[0]) {
        return NextResponse.json(
          { error: 'Day closing record not found.' },
          { status: 404 }
        );
      }

      const [todaySummary, history] = await Promise.all([
        computeDayTotals(todayDate),
        hydrateClosings(),
      ]);
      const todayClosing =
        history.find((h) => h.businessDate === todayDate) || null;
      return NextResponse.json({
        todaySummary,
        todayClosing,
        history,
      });
    }

    return NextResponse.json({ error: 'Unknown day closing action.' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Day closing POST error');
    return NextResponse.json(
      { error: error.message || 'Could not save day closing.' },
      { status: 500 }
    );
  }
}
