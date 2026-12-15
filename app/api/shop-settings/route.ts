import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../src/db/index.ts';
import { shopSettings } from '../../../src/db/schema.ts';
import { eq } from 'drizzle-orm';
import { AuthError, getAuthenticatedStaff } from '../../../src/lib/auth-server.ts';
import { DEFAULT_SHOP_SETTINGS } from '../../../src/lib/shop-utils.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await getAuthenticatedStaff(req);
    const rows = await db
      .select()
      .from(shopSettings)
      .where(eq(shopSettings.id, 'default'));
    return NextResponse.json({
      shopSettings: rows[0] || DEFAULT_SHOP_SETTINGS,
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Shop settings GET error');
    return NextResponse.json(
      { error: error.message || 'Could not load shop settings.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentStaff = await getAuthenticatedStaff(req);
    if (currentStaff.role !== 'owner') {
      return NextResponse.json(
        { error: 'Only the Owner can update shop name and M-Pesa details.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const shopName = String(body.shopName || '').trim().slice(0, 80);
    const location = String(body.location || '').trim().slice(0, 120);
    const phone = String(body.phone || '').trim().slice(0, 30);
    const mpesaType = ['till', 'paybill', 'send_money'].includes(body.mpesaType)
      ? body.mpesaType
      : 'till';
    const mpesaNumber = String(body.mpesaNumber || '').trim().slice(0, 30);
    const mpesaAccount = String(body.mpesaAccount || '').trim().slice(0, 60);

    if (!shopName) {
      return NextResponse.json(
        { error: 'Please enter your shop name.' },
        { status: 400 }
      );
    }

    const saved = await db
      .insert(shopSettings)
      .values({
        id: 'default',
        shopName,
        location,
        phone,
        mpesaType,
        mpesaNumber,
        mpesaAccount,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: shopSettings.id,
        set: {
          shopName,
          location,
          phone,
          mpesaType,
          mpesaNumber,
          mpesaAccount,
          updatedAt: new Date(),
        },
      })
      .returning();

    return NextResponse.json({ shopSettings: saved[0] });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Shop settings POST error');
    return NextResponse.json(
      { error: error.message || 'Could not save shop settings.' },
      { status: 500 }
    );
  }
}
