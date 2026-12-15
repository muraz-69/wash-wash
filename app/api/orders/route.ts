import { NextRequest, NextResponse } from 'next/server';
import { AuthError, getAuthenticatedStaff } from '../../../src/lib/auth-server.ts';
import {
  DomainError,
  createOrderTransaction,
  recordPaymentTransaction,
  reversePaymentTransaction,
  advanceOrderStatusTransaction,
  cancelOrderTransaction,
  correctOrderLinesTransaction,
  handleCreditRequestTransaction,
} from '../../../src/db/repository.ts';

export async function POST(req: NextRequest) {
  try {
    const currentStaff = await getAuthenticatedStaff(req);
    const body = await req.json();
    const { action } = body;

    if (action === 'create_order') {
      const order = await createOrderTransaction(body, currentStaff);
      return NextResponse.json({ order });
    }

    if (action === 'record_payment') {
      const order = await recordPaymentTransaction(body, currentStaff);
      return NextResponse.json({ order });
    }

    if (action === 'reverse_payment') {
      const order = await reversePaymentTransaction(body, currentStaff);
      return NextResponse.json({ order });
    }

    if (action === 'advance_status') {
      const order = await advanceOrderStatusTransaction(body, currentStaff);
      return NextResponse.json({ order });
    }

    if (action === 'cancel_order') {
      const order = await cancelOrderTransaction(
        {
          orderId: body.orderId,
          reason: body.reason,
          expectedVersion: body.expectedVersion,
        },
        currentStaff
      );
      return NextResponse.json({ order });
    }

    if (action === 'correct_lines') {
      const order = await correctOrderLinesTransaction(body, currentStaff);
      return NextResponse.json({ order });
    }

    if (action === 'credit_request') {
      const order = await handleCreditRequestTransaction(
        {
          action: body.creditAction,
          orderId: body.orderId,
          reason: body.reason,
        },
        currentStaff
      );
      return NextResponse.json({ order });
    }

    return NextResponse.json({ error: 'Unknown order action.' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    if (error instanceof DomainError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error('Order mutation API error');
    return NextResponse.json(
      { error: error.message || 'Order operation failed.' },
      { status: 500 }
    );
  }
}
