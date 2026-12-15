import { NextRequest, NextResponse } from 'next/server';
import { AuthError, getAuthenticatedStaff } from '../../../src/lib/auth-server.ts';
import { db } from '../../../src/db/index.ts';
import { customers } from '../../../src/db/schema.ts';
import { eq } from 'drizzle-orm';
import { normalizeKenyanPhone } from '../../../src/lib/laundry-utils.ts';

export async function POST(req: NextRequest) {
  try {
    await getAuthenticatedStaff(req);
    const body = await req.json();
    const { action } = body;

    if (action === 'create_customer') {
      const name = String(body.name || '').trim();
      const phoneNormalized = normalizeKenyanPhone(String(body.phone || ''));
      if (!name) {
        return NextResponse.json(
          { error: 'Please enter the customer name.' },
          { status: 400 }
        );
      }
      if (!phoneNormalized || phoneNormalized.length < 10) {
        return NextResponse.json(
          { error: 'Please enter a valid phone number (e.g. 0712 345 678).' },
          { status: 400 }
        );
      }

      const inserted = await db
        .insert(customers)
        .values({
          name,
          phoneNormalized,
          whatsappAllowed: body.whatsappAllowed !== false,
        })
        .returning();

      return NextResponse.json({ customer: inserted[0] });
    }

    if (action === 'update_customer') {
      const id = String(body.id || '');
      const name = String(body.name || '').trim();
      const phoneNormalized = normalizeKenyanPhone(String(body.phone || ''));
      if (!id || !name || !phoneNormalized || phoneNormalized.length < 10) {
        return NextResponse.json(
          { error: 'Customer name and valid phone number are required.' },
          { status: 400 }
        );
      }

      const updated = await db
        .update(customers)
        .set({
          name,
          phoneNormalized,
          whatsappAllowed: body.whatsappAllowed !== false,
        })
        .where(eq(customers.id, id))
        .returning();

      if (!updated[0]) {
        return NextResponse.json(
          { error: 'Customer not found.' },
          { status: 404 }
        );
      }

      return NextResponse.json({ customer: updated[0] });
    }

    return NextResponse.json({ error: 'Unknown customer action.' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Customers API error');
    return NextResponse.json(
      { error: error.message || 'Could not save customer profile.' },
      { status: 500 }
    );
  }
}
