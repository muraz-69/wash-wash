import { NextRequest, NextResponse } from 'next/server';
import { AuthError, getAuthenticatedStaff } from '../../../src/lib/auth-server.ts';
import {
  getAllHydratedOrders,
  getCustomersWithBalances,
} from '../../../src/db/repository.ts';
import { db } from '../../../src/db/index.ts';
import { rates, shopSettings, staff } from '../../../src/db/schema.ts';
import { asc, eq } from 'drizzle-orm';
import { DEFAULT_SHOP_SETTINGS } from '../../../src/lib/shop-utils.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const currentStaff = await getAuthenticatedStaff(req);
    const [hydratedOrders, customerList, allRates, allStaff, shopRows] =
      await Promise.all([
        getAllHydratedOrders(currentStaff),
        getCustomersWithBalances(currentStaff),
        db.select().from(rates).orderBy(asc(rates.label)),
        db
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
          .orderBy(asc(staff.displayName)),
        db.select().from(shopSettings).where(eq(shopSettings.id, 'default')),
      ]);

    return NextResponse.json({
      currentStaff,
      orders: hydratedOrders,
      customers: customerList,
      rates: allRates,
      staffList: allStaff,
      shopSettings: shopRows[0] || DEFAULT_SHOP_SETTINGS,
      serverTimeIso: new Date().toISOString(),
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Bootstrap API error');
    return NextResponse.json(
      { error: error.message || 'Failed to load shop data.' },
      { status: 500 }
    );
  }
}
