import { db } from './index.ts';
import {
  staff,
  customers,
  rates,
  orders,
  orderLines,
  careNotes,
  orderEvents,
  payments,
  expenses,
  creditRequests,
} from './schema.ts';
import { eq, desc, asc } from 'drizzle-orm';
import {
  calculateLineTotalMinor,
  formatKes,
  getNairobiPeriodRange,
  normalizeKenyanPhone,
} from '../lib/laundry-utils.ts';
import type { AuthenticatedStaff } from '../lib/auth-server.ts';

export class DomainError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
  }
}

export interface HydratedOrder {
  id: string;
  ticketNo: string;
  paperTagNo: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  whatsappAllowed: boolean;
  intakeMode: string;
  returnMode: string;
  broughtBy: string;
  collectedBy: string;
  pickupAddress: string | null;
  pickupAt: string | null;
  deliveryAddress: string | null;
  deliveryAt: string | null;
  pieces: number | null;
  weightKg: number | null;
  readyAt: string;
  readyAtActual: string | null;
  status: string;
  careChecked: boolean;
  cancelledAt: string | null;
  cancelledReason: string | null;
  createdAt: string;
  version: number;
  totalMinor: number | null;
  netPaidMinor: number | null;
  balanceMinor: number | null;
  paymentStatus: 'Unpaid' | 'Part paid' | 'Paid' | null;
  creditStatus: 'none' | 'pending' | 'approved' | 'declined';
  approvedCreditMinor: number;
  creditRequestId: string | null;
  lines: Array<{
    id: string;
    rateId: string | null;
    label: string;
    unit: string;
    quantity: number;
    rateMinor: number | null;
    lineTotalMinor: number | null;
    included: boolean;
  }>;
  careNotes: Array<{
    id: string;
    lineId: string | null;
    item: string;
    issue: string;
    detail: string;
  }>;
  payments: Array<{
    id: string;
    amountMinor: number;
    method: string;
    reference: string | null;
    kind: string;
    reversesId: string | null;
    reason: string | null;
    staffName: string;
    createdAt: string;
    isReversed: boolean;
  }>;
  events: Array<{
    id: string;
    action: string;
    oldStatus: string | null;
    newStatus: string | null;
    reason: string | null;
    deltaMinor: number;
    staffName: string;
    deviceAt: string;
    createdAt: string;
  }>;
}

export async function getAllHydratedOrders(
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder[]> {
  try {
    const [
      allOrders,
      allCustomers,
      allStaff,
      allLines,
      allNotes,
      allPayments,
      allCredits,
      allEvents,
    ] = await Promise.all([
      db.select().from(orders).orderBy(asc(orders.readyAt)),
      db.select().from(customers),
      db.select().from(staff),
      db.select().from(orderLines),
      db.select().from(careNotes),
      db.select().from(payments).orderBy(desc(payments.createdAt)),
      db.select().from(creditRequests).orderBy(desc(creditRequests.createdAt)),
      db.select().from(orderEvents).orderBy(desc(orderEvents.createdAt)),
    ]);

    const customerMap = new Map(allCustomers.map((c) => [c.id, c]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    const isWashStaff = currentStaff.role === 'wash';

    return allOrders.map((o) => {
      const cust = customerMap.get(o.customerId);
      const oLines = allLines.filter((l) => l.orderId === o.id);
      const oNotes = allNotes.filter((n) => n.orderId === o.id);
      const oPayments = allPayments.filter((p) => p.orderId === o.id);
      const oCredits = allCredits.filter((c) => c.orderId === o.id);
      const oEvents = allEvents.filter((e) => e.orderId === o.id);

      let totalMinor = 0;
      const hydratedLines = oLines.map((l) => {
        const qty = parseFloat(String(l.quantity));
        const lineTotal = calculateLineTotalMinor(qty, l.rateMinor, l.included);
        totalMinor += lineTotal;
        return {
          id: l.id,
          rateId: l.rateId,
          label: l.label,
          unit: l.unit,
          quantity: qty,
          rateMinor: isWashStaff ? null : l.rateMinor,
          lineTotalMinor: isWashStaff ? null : lineTotal,
          included: l.included,
        };
      });

      const reversedIds = new Set(
        oPayments.filter((p) => p.kind === 'reversal' && p.reversesId).map((p) => p.reversesId!)
      );

      let netPaidMinor = 0;
      for (const p of oPayments) {
        if (p.kind === 'receipt') {
          netPaidMinor += p.amountMinor;
        } else if (p.kind === 'reversal') {
          netPaidMinor -= p.amountMinor;
        }
      }
      if (netPaidMinor < 0) netPaidMinor = 0;

      const isCancelled = o.status === 'Cancelled';
      const balanceMinor = isCancelled ? 0 : Math.max(0, totalMinor - netPaidMinor);
      const paymentStatus: 'Unpaid' | 'Part paid' | 'Paid' =
        isCancelled
          ? 'Paid'
          : balanceMinor === 0 && totalMinor > 0
          ? 'Paid'
          : netPaidMinor > 0
          ? 'Part paid'
          : 'Unpaid';

      // Check latest credit request
      const latestCredit = oCredits[0];
      let creditStatus: 'none' | 'pending' | 'approved' | 'declined' = 'none';
      let approvedCreditMinor = 0;
      if (latestCredit) {
        if (latestCredit.decision === 'approved') {
          // Page 7: "Require fresh approval if the balance increases."
          if (balanceMinor <= latestCredit.amountMinor) {
            creditStatus = 'approved';
            approvedCreditMinor = latestCredit.amountMinor;
          } else {
            creditStatus = 'none';
          }
        } else if (latestCredit.decision === 'pending') {
          creditStatus = 'pending';
        } else if (latestCredit.decision === 'declined') {
          creditStatus = 'declined';
        }
      }

      return {
        id: o.id,
        ticketNo: o.ticketNo,
        paperTagNo: o.paperTagNo,
        customerId: o.customerId,
        customerName: isWashStaff
          ? cust?.name.split(' ')[0] || 'Bag'
          : cust?.name || 'Customer',
        customerPhone: isWashStaff ? null : cust?.phoneNormalized || null,
        whatsappAllowed: isWashStaff ? false : Boolean(cust?.whatsappAllowed),
        intakeMode: o.intakeMode,
        returnMode: o.returnMode,
        broughtBy: o.broughtBy,
        collectedBy: o.collectedBy,
        pickupAddress: isWashStaff ? null : o.pickupAddress,
        pickupAt: o.pickupAt ? o.pickupAt.toISOString() : null,
        deliveryAddress: isWashStaff ? null : o.deliveryAddress,
        deliveryAt: o.deliveryAt ? o.deliveryAt.toISOString() : null,
        pieces: o.pieces,
        weightKg: o.weightKg !== null ? parseFloat(String(o.weightKg)) : null,
        readyAt: o.readyAt.toISOString(),
        readyAtActual: o.readyAtActual ? o.readyAtActual.toISOString() : null,
        status: o.status,
        careChecked: o.careChecked,
        cancelledAt: o.cancelledAt ? o.cancelledAt.toISOString() : null,
        cancelledReason: o.cancelledReason || null,
        createdAt: o.createdAt.toISOString(),
        version: o.version,
        totalMinor: isWashStaff ? null : totalMinor,
        netPaidMinor: isWashStaff ? null : netPaidMinor,
        balanceMinor: isWashStaff ? null : balanceMinor,
        paymentStatus: isWashStaff ? null : paymentStatus,
        creditStatus,
        approvedCreditMinor: isWashStaff ? 0 : approvedCreditMinor,
        creditRequestId: latestCredit?.id || null,
        lines: hydratedLines,
        careNotes: oNotes.map((n) => ({
          id: n.id,
          lineId: n.lineId,
          item: n.item,
          issue: n.issue,
          detail: n.detail,
        })),
        payments: isWashStaff
          ? []
          : oPayments.map((p) => ({
              id: p.id,
              amountMinor: p.amountMinor,
              method: p.method,
              reference: p.reference,
              kind: p.kind,
              reversesId: p.reversesId,
              reason: p.reason,
              staffName: staffMap.get(p.staffId)?.displayName || 'Staff',
              createdAt: p.createdAt.toISOString(),
              isReversed: reversedIds.has(p.id),
            })),
        events: oEvents.map((e) => ({
          id: e.id,
          action: e.action,
          oldStatus: e.oldStatus,
          newStatus: e.newStatus,
          reason: e.reason,
          deltaMinor: isWashStaff ? 0 : e.deltaMinor,
          staffName: staffMap.get(e.staffId)?.displayName || 'Staff',
          deviceAt: e.deviceAt.toISOString(),
          createdAt: e.createdAt.toISOString(),
        })),
      };
    });
  } catch (error) {
    console.error('Database query failed in getAllHydratedOrders');
    throw new Error('Failed to load shop orders.', { cause: error });
  }
}

export async function getCustomersWithBalances(
  currentStaff: AuthenticatedStaff
) {
  try {
    if (currentStaff.role === 'wash') {
      return [];
    }
    const [allCustomers, hydratedOrders] = await Promise.all([
      db.select().from(customers).orderBy(asc(customers.name)),
      getAllHydratedOrders(currentStaff),
    ]);

    return allCustomers.map((c) => {
      const custOrders = hydratedOrders
        .filter((o) => o.customerId === c.id)
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

      let lifetimeChargesMinor = 0;
      let lifetimeNetPaidMinor = 0;
      let totalUnpaidMinor = 0;
      const unpaidTickets: Array<{
        orderId: string;
        ticketNo: string;
        balanceMinor: number;
        createdAt: string;
        readyAt: string;
        status: string;
      }> = [];

      for (const o of custOrders) {
        if (o.status === 'Cancelled') continue;
        const t = o.totalMinor || 0;
        const p = o.netPaidMinor || 0;
        const b = o.balanceMinor || 0;
        lifetimeChargesMinor += t;
        lifetimeNetPaidMinor += p;
        if (b > 0) {
          totalUnpaidMinor += b;
          unpaidTickets.push({
            orderId: o.id,
            ticketNo: o.ticketNo,
            balanceMinor: b,
            createdAt: o.createdAt,
            readyAt: o.readyAt,
            status: o.status,
          });
        }
      }

      return {
        id: c.id,
        name: c.name,
        phoneNormalized: c.phoneNormalized,
        whatsappAllowed: c.whatsappAllowed,
        lifetimeChargesMinor,
        lifetimeNetPaidMinor,
        totalUnpaidMinor,
        unpaidTickets,
        orders: custOrders,
      };
    });
  } catch (error) {
    console.error('Database query failed in getCustomersWithBalances');
    throw new Error('Failed to load customers.', { cause: error });
  }
}

export async function createOrderTransaction(
  payload: {
    requestKey: string;
    customerId?: string;
    customerName: string;
    customerPhone: string;
    whatsappAllowed: boolean;
    paperTagNo?: string;
    intakeMode: 'drop_off' | 'shop_pickup';
    returnMode: 'collect_at_shop' | 'delivery';
    broughtBy: string;
    collectedBy: string;
    pickupAddress?: string;
    pickupAt?: string;
    deliveryAddress?: string;
    deliveryAt?: string;
    pieces: number | null;
    weightKg: number | null;
    readyAt: string;
    careChecked: boolean;
    lines: Array<{
      rateId?: string | null;
      label: string;
      unit: 'kg' | 'piece' | 'bundle';
      quantity: number;
      rateMinor: number;
      included: boolean;
    }>;
    careNotes: Array<{
      item: string;
      issue: string;
      detail: string;
    }>;
    initialPaymentMinor: number;
    paymentMethod: 'Cash' | 'M-Pesa';
    paymentReference?: string;
    deviceAt?: string;
  },
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder> {
  if (currentStaff.role === 'wash') {
    throw new Error('Wash staff cannot create orders or record payments.');
  }

  try {
    // 1. Check idempotency key first before transaction
    const existingByReq = await db
      .select()
      .from(orders)
      .where(eq(orders.requestKey, payload.requestKey));
    if (existingByReq[0]) {
      const all = await getAllHydratedOrders(currentStaff);
      const found = all.find((o) => o.id === existingByReq[0].id);
      if (found) return found;
    }

    const piecesVal =
      payload.pieces !== null && payload.pieces > 0 ? Math.round(payload.pieces) : null;
    const weightVal =
      payload.weightKg !== null && payload.weightKg > 0 ? payload.weightKg : null;

    if (!piecesVal && !weightVal) {
      throw new Error('Enter total pieces, weight in kg, or both before saving.');
    }

    if (!payload.lines || payload.lines.length === 0) {
      throw new Error('Add at least one laundry charge line.');
    }

    let calculatedTotalMinor = 0;
    for (const line of payload.lines) {
      if (line.rateMinor < 0 || line.quantity <= 0) {
        throw new Error('Negative prices or zero quantities are not allowed.');
      }
      calculatedTotalMinor += calculateLineTotalMinor(
        line.quantity,
        line.rateMinor,
        line.included
      );
    }

    if (payload.initialPaymentMinor < 0) {
      throw new Error('Payment amount cannot be negative.');
    }
    if (payload.initialPaymentMinor > calculatedTotalMinor) {
      throw new Error(
        `Overpayment rejected. Enter ${formatKes(calculatedTotalMinor)} or less.`
      );
    }

    const createdOrderId = await db.transaction(async (tx) => {
      // Re-verify idempotency inside transaction
      const checkReq = await tx
        .select()
        .from(orders)
        .where(eq(orders.requestKey, payload.requestKey));
      if (checkReq[0]) {
        return checkReq[0].id;
      }

      // Resolve or create customer
      let targetCustomerId = payload.customerId;
      const normalizedPhone = normalizeKenyanPhone(payload.customerPhone);
      if (!normalizedPhone || !payload.customerName.trim()) {
        throw new Error('Customer phone number and name are required.');
      }

      if (!targetCustomerId) {
        const insertedCust = await tx
          .insert(customers)
          .values({
            name: payload.customerName.trim(),
            phoneNormalized: normalizedPhone,
            whatsappAllowed: payload.whatsappAllowed,
          })
          .returning();
        targetCustomerId = insertedCust[0].id;
      } else {
        await tx
          .update(customers)
          .set({
            whatsappAllowed: payload.whatsappAllowed,
          })
          .where(eq(customers.id, targetCustomerId));
      }

      // Generate next sequential ticket number L-XXXX
      const existingOrders = await tx.select({ ticketNo: orders.ticketNo }).from(orders);
      let maxNum = 42;
      for (const row of existingOrders) {
        const match = row.ticketNo.match(/L-(\d+)/);
        if (match) {
          const n = parseInt(match[1], 10);
          if (n > maxNum) maxNum = n;
        }
      }
      const nextTicketNo = `L-${String(maxNum + 1).padStart(4, '0')}`;

      const insertedOrders = await tx
        .insert(orders)
        .values({
          ticketNo: nextTicketNo,
          paperTagNo: payload.paperTagNo?.trim() || null,
          customerId: targetCustomerId,
          createdBy: currentStaff.id,
          intakeMode: payload.intakeMode,
          returnMode: payload.returnMode,
          broughtBy: payload.broughtBy.trim() || payload.customerName.trim(),
          collectedBy: payload.collectedBy.trim() || payload.customerName.trim(),
          pickupAddress: payload.pickupAddress?.trim() || null,
          pickupAt: payload.pickupAt ? new Date(payload.pickupAt) : null,
          deliveryAddress: payload.deliveryAddress?.trim() || null,
          deliveryAt: payload.deliveryAt ? new Date(payload.deliveryAt) : null,
          pieces: piecesVal,
          weightKg: weightVal !== null ? weightVal.toFixed(3) : null,
          readyAt: new Date(payload.readyAt),
          status: 'Received',
          careChecked: Boolean(payload.careChecked),
          version: 1,
          requestKey: payload.requestKey,
        })
        .returning();

      const newOrder = insertedOrders[0];

      // Insert lines
      const insertedLines = [];
      for (const line of payload.lines) {
        const qtyStr =
          line.unit === 'kg'
            ? Number(line.quantity).toFixed(3)
            : String(Math.round(line.quantity));
        const resLine = await tx
          .insert(orderLines)
          .values({
            orderId: newOrder.id,
            rateId: line.rateId || null,
            label: line.label,
            unit: line.unit,
            quantity: qtyStr,
            rateMinor: line.rateMinor,
            included: Boolean(line.included),
          })
          .returning();
        insertedLines.push(resLine[0]);
      }

      // Insert care notes (linking to first order line so care_notes.line_id belongs to that order)
      const defaultLineId = insertedLines[0]?.id || null;
      for (const note of payload.careNotes) {
        if (note.item.trim() || note.detail.trim()) {
          await tx.insert(careNotes).values({
            orderId: newOrder.id,
            lineId: defaultLineId,
            item: note.item.trim() || 'Garment',
            issue: note.issue,
            detail: note.detail.trim() || note.issue,
          });
        }
      }

      // Insert initial payment if > 0
      if (payload.initialPaymentMinor > 0) {
        await tx.insert(payments).values({
          orderId: newOrder.id,
          staffId: currentStaff.id,
          amountMinor: payload.initialPaymentMinor,
          method: payload.paymentMethod,
          reference: payload.paymentReference?.trim() || 'Deposit at intake',
          kind: 'receipt',
          requestKey: `${payload.requestKey}-pay`,
        });
      }

      // Append creation event
      await tx.insert(orderEvents).values({
        orderId: newOrder.id,
        staffId: currentStaff.id,
        action: 'created',
        oldStatus: null,
        newStatus: 'Received',
        reason: 'Order intake',
        deltaMinor: calculatedTotalMinor,
        deviceAt: payload.deviceAt ? new Date(payload.deviceAt) : new Date(),
      });

      return newOrder.id;
    });

    const all = await getAllHydratedOrders(currentStaff);
    const created = all.find((o) => o.id === createdOrderId);
    if (!created) {
      throw new Error('Order saved but could not be reloaded.');
    }
    return created;
  } catch (error: any) {
    if (error instanceof DomainError) throw error;
    console.error('createOrderTransaction failed');
    throw new Error(error.message || 'Failed to save order.', { cause: error });
  }
}

export async function recordPaymentTransaction(
  payload: {
    orderId: string;
    amountMinor: number;
    method: 'Cash' | 'M-Pesa';
    reference?: string;
    requestKey: string;
    deviceAt?: string;
  },
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder> {
  if (currentStaff.role === 'wash') {
    throw new Error('Wash staff cannot record payments.');
  }
  if (payload.amountMinor <= 0) {
    throw new Error('Enter a payment amount greater than KES 0.');
  }

  try {
    await db.transaction(async (tx) => {
      // Idempotency check
      const existingPay = await tx
        .select()
        .from(payments)
        .where(eq(payments.requestKey, payload.requestKey));
      if (existingPay[0]) {
        return;
      }

      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, payload.orderId));
      const orderRow = orderRows[0];
      if (!orderRow) {
        throw new DomainError('Order not found.', 404);
      }
      if (orderRow.status === 'Cancelled') {
        throw new DomainError('Cannot record a payment on a cancelled order.', 400);
      }

      const oLines = await tx
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, payload.orderId));
      const oPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.orderId, payload.orderId));

      let totalMinor = 0;
      for (const l of oLines) {
        totalMinor += calculateLineTotalMinor(
          parseFloat(String(l.quantity)),
          l.rateMinor,
          l.included
        );
      }

      let netPaidMinor = 0;
      for (const p of oPayments) {
        if (p.kind === 'receipt') netPaidMinor += p.amountMinor;
        else if (p.kind === 'reversal') netPaidMinor -= p.amountMinor;
      }

      const balanceMinor = Math.max(0, totalMinor - netPaidMinor);
      if (payload.amountMinor > balanceMinor) {
        throw new DomainError(`Enter ${formatKes(balanceMinor)} or less.`, 400);
      }

      await tx.insert(payments).values({
        orderId: payload.orderId,
        staffId: currentStaff.id,
        amountMinor: payload.amountMinor,
        method: payload.method,
        reference: payload.reference?.trim() || null,
        kind: 'receipt',
        requestKey: payload.requestKey,
      });

      await tx
        .update(orders)
        .set({ version: orderRow.version + 1 })
        .where(eq(orders.id, payload.orderId));

      await tx.insert(orderEvents).values({
        orderId: payload.orderId,
        staffId: currentStaff.id,
        action: 'payment',
        oldStatus: orderRow.status,
        newStatus: orderRow.status,
        reason: `${payload.method} payment of ${formatKes(payload.amountMinor)}`,
        deltaMinor: 0,
        deviceAt: payload.deviceAt ? new Date(payload.deviceAt) : new Date(),
      });
    });

    const all = await getAllHydratedOrders(currentStaff);
    const updated = all.find((o) => o.id === payload.orderId);
    if (!updated) throw new Error('Order could not be reloaded.');
    return updated;
  } catch (error: any) {
    if (error instanceof DomainError) throw error;
    console.error('recordPaymentTransaction failed');
    throw new Error(error.message || 'Failed to record payment.', { cause: error });
  }
}

export async function reversePaymentTransaction(
  payload: {
    orderId: string;
    paymentId: string;
    reason: string;
    requestKey: string;
  },
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder> {
  if (currentStaff.role !== 'owner') {
    throw new Error('Only the shop owner can reverse a payment.');
  }
  if (!payload.reason || !payload.reason.trim()) {
    throw new Error('Enter a reason for the payment reversal.');
  }

  try {
    await db.transaction(async (tx) => {
      const existingReq = await tx
        .select()
        .from(payments)
        .where(eq(payments.requestKey, payload.requestKey));
      if (existingReq[0]) return;

      const allOrderPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.orderId, payload.orderId));

      const targetPay = allOrderPayments.find((p) => p.id === payload.paymentId);
      if (!targetPay || targetPay.kind !== 'receipt') {
        throw new Error('Original receipt payment not found on this order.');
      }

      const alreadyReversed = allOrderPayments.some(
        (p) => p.kind === 'reversal' && p.reversesId === payload.paymentId
      );
      if (alreadyReversed) {
        throw new Error('This payment has already been reversed once.');
      }

      await tx.insert(payments).values({
        orderId: payload.orderId,
        staffId: currentStaff.id,
        amountMinor: targetPay.amountMinor,
        method: targetPay.method,
        reference: `REV-${targetPay.reference || targetPay.id.slice(0, 6)}`,
        kind: 'reversal',
        reversesId: targetPay.id,
        reason: payload.reason.trim(),
        requestKey: payload.requestKey,
      });

      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, payload.orderId));
      if (orderRows[0]) {
        await tx
          .update(orders)
          .set({ version: orderRows[0].version + 1 })
          .where(eq(orders.id, payload.orderId));

        await tx.insert(orderEvents).values({
          orderId: payload.orderId,
          staffId: currentStaff.id,
          action: 'payment_reversal',
          oldStatus: orderRows[0].status,
          newStatus: orderRows[0].status,
          reason: `Reversed ${formatKes(targetPay.amountMinor)}: ${payload.reason.trim()}`,
          deltaMinor: 0,
        });
      }
    });

    const all = await getAllHydratedOrders(currentStaff);
    const updated = all.find((o) => o.id === payload.orderId);
    if (!updated) throw new Error('Order could not be reloaded.');
    return updated;
  } catch (error: any) {
    if (error instanceof DomainError) throw error;
    console.error('reversePaymentTransaction failed');
    throw new Error(error.message || 'Failed to reverse payment.', { cause: error });
  }
}

export async function advanceOrderStatusTransaction(
  payload: {
    orderId: string;
    newStatus: 'Received' | 'Washing' | 'Ready' | 'Out for delivery' | 'Handed over';
    expectedVersion?: number;
    reason?: string;
    deviceAt?: string;
  },
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder> {
  if (
    currentStaff.role === 'wash' &&
    !['Washing', 'Ready'].includes(payload.newStatus)
  ) {
    throw new DomainError('Wash staff can only update orders to Washing or Ready.', 403);
  }

  try {
    await db.transaction(async (tx) => {
      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, payload.orderId));
      const orderRow = orderRows[0];
      if (!orderRow) throw new DomainError('Order not found.', 404);
      if (orderRow.status === 'Cancelled') {
        throw new DomainError('This order was cancelled and cannot be updated.', 400);
      }

      // Idempotent guard: if already in the target status (e.g. accidental double-tap on Mark Ready), succeed cleanly
      if (orderRow.status === payload.newStatus) {
        return;
      }

      if (
        payload.expectedVersion !== undefined &&
        orderRow.version !== payload.expectedVersion
      ) {
        throw new DomainError(
          'This ticket was updated by another phone. Reloading current values.',
          409
        );
      }

      // Calculate total and balance if handing over
      const oLines = await tx
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, payload.orderId));
      let totalMinor = 0;
      for (const l of oLines) {
        totalMinor += calculateLineTotalMinor(
          parseFloat(String(l.quantity)),
          l.rateMinor,
          l.included
        );
      }

      if (payload.newStatus === 'Handed over') {
        const oPayments = await tx
          .select()
          .from(payments)
          .where(eq(payments.orderId, payload.orderId));
        let netPaidMinor = 0;
        for (const p of oPayments) {
          if (p.kind === 'receipt') netPaidMinor += p.amountMinor;
          else if (p.kind === 'reversal') netPaidMinor -= p.amountMinor;
        }
        const balanceMinor = Math.max(0, totalMinor - netPaidMinor);

        if (balanceMinor > 0) {
          // Check if owner-approved credit covers the current balance
          const oCredits = await tx
            .select()
            .from(creditRequests)
            .where(eq(creditRequests.orderId, payload.orderId))
            .orderBy(desc(creditRequests.createdAt));
          const latestCredit = oCredits[0];
          const isApprovedForBalance =
            latestCredit &&
            latestCredit.decision === 'approved' &&
            latestCredit.amountMinor >= balanceMinor;

          if (!isApprovedForBalance) {
            throw new DomainError(
              `Unpaid balance of ${formatKes(
                balanceMinor
              )}. Collect payment or obtain owner credit approval before handover.`,
              400
            );
          }
        }
      }

      // If returning from Out for delivery -> Ready (failed delivery), require a reason
      const isFailedDelivery =
        orderRow.status === 'Out for delivery' && payload.newStatus === 'Ready';
      if (isFailedDelivery && (!payload.reason || !payload.reason.trim())) {
        throw new DomainError(
          'Enter a reason why delivery failed before returning to Ready.',
          400
        );
      }

      const updateFields: Record<string, any> = {
        status: payload.newStatus,
        version: orderRow.version + 1,
      };

      if (payload.newStatus === 'Washing') {
        updateFields.careChecked = true;
      }
      if (payload.newStatus === 'Ready' && !orderRow.readyAtActual) {
        updateFields.readyAtActual = new Date();
      }

      await tx
        .update(orders)
        .set(updateFields)
        .where(eq(orders.id, payload.orderId));

      await tx.insert(orderEvents).values({
        orderId: payload.orderId,
        staffId: currentStaff.id,
        action:
          payload.newStatus === 'Handed over'
            ? 'handover'
            : isFailedDelivery
            ? 'delivery_failed'
            : 'status_change',
        oldStatus: orderRow.status,
        newStatus: payload.newStatus,
        reason:
          payload.reason?.trim() ||
          `Status changed from ${orderRow.status} to ${payload.newStatus}`,
        // Page 7: "Record the completed charge in the handover event."
        deltaMinor: payload.newStatus === 'Handed over' ? totalMinor : 0,
        deviceAt: payload.deviceAt ? new Date(payload.deviceAt) : new Date(),
      });
    });

    const all = await getAllHydratedOrders(currentStaff);
    const updated = all.find((o) => o.id === payload.orderId);
    if (!updated) throw new Error('Order could not be reloaded.');
    return updated;
  } catch (error: any) {
    if (error instanceof DomainError) throw error;
    console.error('advanceOrderStatusTransaction failed');
    throw new Error(error.message || 'Failed to update status.', { cause: error });
  }
}

export async function cancelOrderTransaction(
  payload: {
    orderId: string;
    reason: string;
    expectedVersion?: number;
  },
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder> {
  if (currentStaff.role !== 'owner') {
    throw new DomainError('Only the Owner can cancel an order.', 403);
  }
  const cleanReason = String(payload.reason || '').trim();
  if (!cleanReason) {
    throw new DomainError('Please enter a short reason for cancelling this order.', 400);
  }

  try {
    await db.transaction(async (tx) => {
      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, payload.orderId));
      const orderRow = orderRows[0];
      if (!orderRow) throw new DomainError('Order not found.', 404);

      if (orderRow.status === 'Cancelled') {
        return;
      }
      if (orderRow.status === 'Handed over') {
        throw new DomainError(
          'Cannot cancel an order that has already been picked up.',
          400
        );
      }
      if (
        payload.expectedVersion !== undefined &&
        orderRow.version !== payload.expectedVersion
      ) {
        throw new DomainError(
          'This ticket was updated on another device. Reloading latest values.',
          409
        );
      }

      const oPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.orderId, payload.orderId));
      let netPaidMinor = 0;
      for (const p of oPayments) {
        if (p.kind === 'receipt') netPaidMinor += p.amountMinor;
        else if (p.kind === 'reversal') netPaidMinor -= p.amountMinor;
      }
      if (netPaidMinor > 0) {
        throw new DomainError(
          `This order has ${formatKes(
            netPaidMinor
          )} paid. Reverse the payment below first, then cancel the order.`,
          400
        );
      }

      const oLines = await tx
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, payload.orderId));
      let totalMinor = 0;
      for (const l of oLines) {
        totalMinor += calculateLineTotalMinor(
          parseFloat(String(l.quantity)),
          l.rateMinor,
          l.included
        );
      }

      await tx
        .update(orders)
        .set({
          status: 'Cancelled',
          cancelledAt: new Date(),
          cancelledReason: cleanReason,
          version: orderRow.version + 1,
        })
        .where(eq(orders.id, payload.orderId));

      await tx.insert(orderEvents).values({
        orderId: payload.orderId,
        staffId: currentStaff.id,
        action: 'cancelled',
        oldStatus: orderRow.status,
        newStatus: 'Cancelled',
        reason: cleanReason,
        deltaMinor: -totalMinor,
      });
    });

    const all = await getAllHydratedOrders(currentStaff);
    const updated = all.find((o) => o.id === payload.orderId);
    if (!updated) throw new Error('Order could not be reloaded.');
    return updated;
  } catch (error: any) {
    if (error instanceof DomainError) throw error;
    console.error('cancelOrderTransaction failed');
    throw new Error(error.message || 'Failed to cancel order.', { cause: error });
  }
}

export async function correctOrderLinesTransaction(
  payload: {
    orderId: string;
    expectedVersion: number;
    reason: string;
    pieces: number | null;
    weightKg: number | null;
    lines: Array<{
      rateId?: string | null;
      label: string;
      unit: 'kg' | 'piece' | 'bundle';
      quantity: number;
      rateMinor: number;
      included: boolean;
    }>;
  },
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder> {
  if (currentStaff.role === 'wash') {
    throw new Error('Wash staff cannot edit order charges.');
  }
  if (!payload.reason || !payload.reason.trim()) {
    throw new Error('Enter a reason for the order correction.');
  }

  try {
    await db.transaction(async (tx) => {
      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, payload.orderId));
      const orderRow = orderRows[0];
      if (!orderRow) throw new DomainError('Order not found.', 404);

      if (orderRow.version !== payload.expectedVersion) {
        throw new DomainError(
          'Stale edit rejected. Order was updated by another user; reloading latest values.',
          409
        );
      }

      const oldLines = await tx
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, payload.orderId));
      let oldTotalMinor = 0;
      for (const l of oldLines) {
        oldTotalMinor += calculateLineTotalMinor(
          parseFloat(String(l.quantity)),
          l.rateMinor,
          l.included
        );
      }

      let newTotalMinor = 0;
      for (const l of payload.lines) {
        if (l.rateMinor < 0 || l.quantity <= 0) {
          throw new Error('Negative prices or zero quantities are not allowed.');
        }
        newTotalMinor += calculateLineTotalMinor(l.quantity, l.rateMinor, l.included);
      }

      const oPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.orderId, payload.orderId));
      let netPaidMinor = 0;
      for (const p of oPayments) {
        if (p.kind === 'receipt') netPaidMinor += p.amountMinor;
        else if (p.kind === 'reversal') netPaidMinor -= p.amountMinor;
      }

      if (newTotalMinor < netPaidMinor) {
        throw new Error(
          `Cannot reduce order total below already paid amount (${formatKes(
            netPaidMinor
          )}). Reverse excess payment first.`
        );
      }

      // Unlink care notes from old line IDs before replacing lines
      await tx
        .update(careNotes)
        .set({ lineId: null })
        .where(eq(careNotes.orderId, payload.orderId));

      await tx.delete(orderLines).where(eq(orderLines.orderId, payload.orderId));

      for (const l of payload.lines) {
        const qtyStr =
          l.unit === 'kg'
            ? Number(l.quantity).toFixed(3)
            : String(Math.round(l.quantity));
        await tx.insert(orderLines).values({
          orderId: payload.orderId,
          rateId: l.rateId || null,
          label: l.label,
          unit: l.unit,
          quantity: qtyStr,
          rateMinor: l.rateMinor,
          included: Boolean(l.included),
        });
      }

      await tx
        .update(orders)
        .set({
          pieces: payload.pieces,
          weightKg: payload.weightKg !== null ? payload.weightKg.toFixed(3) : null,
          version: orderRow.version + 1,
        })
        .where(eq(orders.id, payload.orderId));

      const deltaMinor = newTotalMinor - oldTotalMinor;
      await tx.insert(orderEvents).values({
        orderId: payload.orderId,
        staffId: currentStaff.id,
        action: 'line_correction',
        oldStatus: orderRow.status,
        newStatus: orderRow.status,
        reason: payload.reason.trim(),
        deltaMinor,
      });
    });

    const all = await getAllHydratedOrders(currentStaff);
    const updated = all.find((o) => o.id === payload.orderId);
    if (!updated) throw new Error('Order could not be reloaded.');
    return updated;
  } catch (error: any) {
    if (error instanceof DomainError) throw error;
    console.error('correctOrderLinesTransaction failed');
    throw new Error(error.message || 'Failed to correct order.', { cause: error });
  }
}

export async function handleCreditRequestTransaction(
  payload: {
    action: 'request' | 'approve' | 'decline';
    orderId: string;
    reason?: string;
  },
  currentStaff: AuthenticatedStaff
): Promise<HydratedOrder> {
  if (currentStaff.role === 'wash') {
    throw new Error('Wash staff cannot request or approve credit.');
  }
  if (
    (payload.action === 'approve' || payload.action === 'decline') &&
    currentStaff.role !== 'owner'
  ) {
    throw new Error('Only the shop owner can approve or decline credit requests.');
  }

  try {
    await db.transaction(async (tx) => {
      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, payload.orderId));
      const orderRow = orderRows[0];
      if (!orderRow) throw new Error('Order not found.');

      const oLines = await tx
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, payload.orderId));
      const oPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.orderId, payload.orderId));

      let totalMinor = 0;
      for (const l of oLines) {
        totalMinor += calculateLineTotalMinor(
          parseFloat(String(l.quantity)),
          l.rateMinor,
          l.included
        );
      }
      let netPaidMinor = 0;
      for (const p of oPayments) {
        if (p.kind === 'receipt') netPaidMinor += p.amountMinor;
        else if (p.kind === 'reversal') netPaidMinor -= p.amountMinor;
      }
      const balanceMinor = Math.max(0, totalMinor - netPaidMinor);

      if (balanceMinor <= 0) {
        throw new Error('This ticket has no remaining balance.');
      }

      if (payload.action === 'request') {
        await tx.insert(creditRequests).values({
          orderId: payload.orderId,
          requestedBy: currentStaff.id,
          amountMinor: balanceMinor,
          decision: 'pending',
          reason: payload.reason?.trim() || 'Requested credit at handover',
        });

        await tx.insert(orderEvents).values({
          orderId: payload.orderId,
          staffId: currentStaff.id,
          action: 'credit_requested',
          oldStatus: orderRow.status,
          newStatus: orderRow.status,
          reason: `Requested owner credit for ${formatKes(balanceMinor)}`,
          deltaMinor: 0,
        });
      } else {
        const decision = payload.action === 'approve' ? 'approved' : 'declined';
        await tx.insert(creditRequests).values({
          orderId: payload.orderId,
          requestedBy: currentStaff.id,
          amountMinor: balanceMinor,
          decision,
          decidedBy: currentStaff.id,
          decidedAt: new Date(),
          reason:
            payload.reason?.trim() ||
            `Owner ${decision} credit of ${formatKes(balanceMinor)}`,
        });

        await tx.insert(orderEvents).values({
          orderId: payload.orderId,
          staffId: currentStaff.id,
          action: 'credit_decision',
          oldStatus: orderRow.status,
          newStatus: orderRow.status,
          reason: `Owner ${decision} credit for ${formatKes(balanceMinor)}`,
          deltaMinor: 0,
        });
      }

      await tx
        .update(orders)
        .set({ version: orderRow.version + 1 })
        .where(eq(orders.id, payload.orderId));
    });

    const all = await getAllHydratedOrders(currentStaff);
    const updated = all.find((o) => o.id === payload.orderId);
    if (!updated) throw new Error('Order could not be reloaded.');
    return updated;
  } catch (error: any) {
    if (error instanceof DomainError) throw error;
    console.error('handleCreditRequestTransaction failed');
    throw new Error(error.message || 'Failed to process credit request.', {
      cause: error,
    });
  }
}

export async function getOwnerReport(
  periodKey: 'this_week' | 'last_week' | 'this_month' | 'last_month',
  currentStaff: AuthenticatedStaff
) {
  if (currentStaff.role !== 'owner') {
    throw new Error('Only the shop owner can open financial reports.');
  }

  try {
    const range = getNairobiPeriodRange(periodKey);
    const startMs = range.start.getTime();
    const endMs = range.end.getTime();

    const [
      allOrders,
      allCustomers,
      allStaff,
      allLines,
      allPayments,
      allEvents,
      allExpenses,
    ] = await Promise.all([
      db.select().from(orders),
      db.select().from(customers),
      db.select().from(staff),
      db.select().from(orderLines),
      db.select().from(payments).orderBy(desc(payments.createdAt)),
      db.select().from(orderEvents).orderBy(asc(orderEvents.createdAt)),
      db.select().from(expenses).orderBy(desc(expenses.paidAt)),
    ]);

    const customerMap = new Map(allCustomers.map((c) => [c.id, c]));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    // Map base charges from order_events ('created' and 'line_correction') so past closing figures
    // never change if an order is corrected in a later period (Page 6: "Preserve dated charge changes in order_events as signed delta_minor... Test that later payments leave past closing figures unchanged")
    const orderLinesTotalMap = new Map<string, number>();
    for (const o of allOrders) {
      const ls = allLines.filter((l) => l.orderId === o.id);
      let t = 0;
      for (const l of ls) {
        t += calculateLineTotalMinor(
          parseFloat(String(l.quantity)),
          l.rateMinor,
          l.included
        );
      }
      orderLinesTotalMap.set(o.id, t);
    }

    // Helper: get agreed charge of an order as of a given cutoff timestamp
    const getOrderChargeAsOf = (orderRow: typeof allOrders[0], cutoffMs: number) => {
      if (orderRow.createdAt.getTime() >= cutoffMs) return 0;
      const chargeEvents = allEvents.filter(
        (e) =>
          e.orderId === orderRow.id &&
          (e.action === 'created' || e.action === 'line_correction') &&
          e.createdAt.getTime() < cutoffMs
      );
      if (chargeEvents.length > 0) {
        return chargeEvents.reduce((acc, e) => acc + e.deltaMinor, 0);
      }
      return orderLinesTotalMap.get(orderRow.id) || 0;
    };

    const getOrderNetPaidAsOf = (orderId: string, cutoffMs: number) => {
      const pList = allPayments.filter(
        (p) => p.orderId === orderId && p.createdAt.getTime() < cutoffMs
      );
      let paid = 0;
      for (const p of pList) {
        if (p.kind === 'receipt') paid += p.amountMinor;
        else if (p.kind === 'reversal') paid -= p.amountMinor;
      }
      return Math.max(0, paid);
    };

    // 1. Opening balance at period start (across all active non-cancelled orders created before startMs)
    let openingBalanceMinor = 0;
    for (const o of allOrders) {
      if (o.status === 'Cancelled') continue;
      if (o.createdAt.getTime() < startMs) {
        const chargeAtStart = getOrderChargeAsOf(o, startMs);
        const paidAtStart = getOrderNetPaidAsOf(o.id, startMs);
        openingBalanceMinor += Math.max(0, chargeAtStart - paidAtStart);
      }
    }

    // 2. Work received in [startMs, endMs) (excluding cancelled orders)
    const newOrdersInPeriod = allOrders.filter(
      (o) =>
        o.status !== 'Cancelled' &&
        o.createdAt.getTime() >= startMs &&
        o.createdAt.getTime() < endMs
    );
    let newWorkValueMinor = 0;
    let recordedKgTotal = 0;
    let recordedPiecesTotal = 0;
    let unrecordedKgCount = 0;
    let unrecordedPiecesCount = 0;

    for (const o of newOrdersInPeriod) {
      newWorkValueMinor += getOrderChargeAsOf(o, endMs);
      if (o.weightKg !== null && parseFloat(String(o.weightKg)) > 0) {
        recordedKgTotal += parseFloat(String(o.weightKg));
      } else {
        unrecordedKgCount += 1;
      }
      if (o.pieces !== null && o.pieces > 0) {
        recordedPiecesTotal += o.pieces;
      } else {
        unrecordedPiecesCount += 1;
      }
    }

    // 3. Money received in [startMs, endMs)
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const paymentsInPeriod = allPayments.filter(
      (p) => p.createdAt.getTime() >= startMs && p.createdAt.getTime() < endMs
    );

    let paidOnNewOrdersMinor = 0;
    let paidOnEarlierOrdersMinor = 0;
    let cashReceivedMinor = 0;
    let mpesaReceivedMinor = 0;

    for (const p of paymentsInPeriod) {
      const signed = p.kind === 'receipt' ? p.amountMinor : -p.amountMinor;
      const ord = orderMap.get(p.orderId);
      const isNewOrder =
        ord && ord.createdAt.getTime() >= startMs && ord.createdAt.getTime() < endMs;
      if (isNewOrder) {
        paidOnNewOrdersMinor += signed;
      } else {
        paidOnEarlierOrdersMinor += signed;
      }
      if (p.method === 'M-Pesa') {
        mpesaReceivedMinor += signed;
      } else {
        cashReceivedMinor += signed;
      }
    }

    const totalNetPaymentsReceivedMinor =
      paidOnNewOrdersMinor + paidOnEarlierOrdersMinor;

    // 4. Unpaid on new work vs Total owed across all orders at period end (endMs)
    let unpaidNewWorkMinor = 0;
    let totalOwedAtPeriodEndMinor = 0;

    // Group balances by customer ID (Page 6: "Group by customer ID... shared phone numbers never mix balances")
    const customerBalancesMap = new Map<
      string,
      {
        customerId: string;
        name: string;
        phone: string;
        totalOwedMinor: number;
        unpaidTickets: Array<{
          orderId: string;
          ticketNo: string;
          balanceMinor: number;
          createdAt: string;
          readyAt: string;
          status: string;
        }>;
      }
    >();

    for (const o of allOrders) {
      if (o.status === 'Cancelled') continue;
      if (o.createdAt.getTime() < endMs) {
        const chargeAtEnd = getOrderChargeAsOf(o, endMs);
        const paidAtEnd = getOrderNetPaidAsOf(o.id, endMs);
        const balAtEnd = Math.max(0, chargeAtEnd - paidAtEnd);

        if (balAtEnd > 0) {
          totalOwedAtPeriodEndMinor += balAtEnd;
          if (o.createdAt.getTime() >= startMs) {
            unpaidNewWorkMinor += balAtEnd;
          }

          const cust = customerMap.get(o.customerId);
          const existingCustEntry = customerBalancesMap.get(o.customerId) || {
            customerId: o.customerId,
            name: cust?.name || 'Customer',
            phone: cust?.phoneNormalized || '',
            totalOwedMinor: 0,
            unpaidTickets: [],
          };
          existingCustEntry.totalOwedMinor += balAtEnd;
          existingCustEntry.unpaidTickets.push({
            orderId: o.id,
            ticketNo: o.ticketNo,
            balanceMinor: balAtEnd,
            createdAt: o.createdAt.toISOString(),
            readyAt: o.readyAt.toISOString(),
            status: o.status,
          });
          customerBalancesMap.set(o.customerId, existingCustEntry);
        }
      }
    }

    const earlierWorkUnpaidMinor = Math.max(
      0,
      totalOwedAtPeriodEndMinor - unpaidNewWorkMinor
    );

    const whoOwesMoney = Array.from(customerBalancesMap.values()).sort(
      (a, b) => b.totalOwedMinor - a.totalOwedMinor
    );

    // 5. Completed work handed over in period (Page 7: "Count each handover once, including approved credit")
    const handoverEventsInPeriod = allEvents.filter(
      (e) =>
        e.action === 'handover' &&
        e.createdAt.getTime() >= startMs &&
        e.createdAt.getTime() < endMs
    );
    const seenHandoverOrderIds = new Set<string>();
    let completedWorkHandedOverMinor = 0;
    for (const ev of handoverEventsInPeriod) {
      if (!seenHandoverOrderIds.has(ev.orderId)) {
        seenHandoverOrderIds.add(ev.orderId);
        const ord = orderMap.get(ev.orderId);
        const val =
          ev.deltaMinor > 0
            ? ev.deltaMinor
            : ord
            ? getOrderChargeAsOf(ord, endMs)
            : 0;
        completedWorkHandedOverMinor += val;
      }
    }

    // 6. Expenses in period (by paidAt date)
    const reversedExpenseIds = new Set(
      allExpenses.filter((ex) => ex.reversesId).map((ex) => ex.reversesId!)
    );

    const expensesInPeriod = allExpenses.filter(
      (ex) => ex.paidAt.getTime() >= startMs && ex.paidAt.getTime() < endMs
    );

    let netExpensesMinor = 0;
    const expensesByCategory: Record<string, number> = {
      detergent: 0,
      water: 0,
      electricity: 0,
      rent: 0,
      wages: 0,
      Other: 0,
    };

    for (const ex of expensesInPeriod) {
      const signed = ex.reversesId ? -ex.amountMinor : ex.amountMinor;
      netExpensesMinor += signed;
      const cat = expensesByCategory[ex.category] !== undefined ? ex.category : 'Other';
      expensesByCategory[cat] = (expensesByCategory[cat] || 0) + signed;
    }

    const estimatedProfitMinor = completedWorkHandedOverMinor - netExpensesMinor;
    const netCashMinor = totalNetPaymentsReceivedMinor - netExpensesMinor;

    const hydratedExpenses = expensesInPeriod.map((ex) => ({
      id: ex.id,
      category: ex.category,
      amountMinor: ex.amountMinor,
      paidAt: ex.paidAt.toISOString(),
      note: ex.note,
      staffName: staffMap.get(ex.staffId)?.displayName || 'Owner',
      reversesId: ex.reversesId,
      reason: ex.reason,
      isReversed: reversedExpenseIds.has(ex.id),
    }));

    return {
      periodKey,
      periodLabel: range.label,
      inProgress: range.inProgress,
      startIso: range.start.toISOString(),
      endIso: range.end.toISOString(),
      generatedAtIso: new Date().toISOString(),
      openingBalanceMinor,
      workReceived: {
        orderCount: newOrdersInPeriod.length,
        agreedChargesMinor: newWorkValueMinor,
        recordedKg: Number(recordedKgTotal.toFixed(3)),
        recordedPieces: recordedPiecesTotal,
        unrecordedKgOrders: unrecordedKgCount,
        unrecordedPiecesOrders: unrecordedPiecesCount,
      },
      moneyReceived: {
        totalNetMinor: totalNetPaymentsReceivedMinor,
        paidOnNewOrdersMinor,
        paidOnEarlierOrdersMinor,
        cashMinor: cashReceivedMinor,
        mpesaMinor: mpesaReceivedMinor,
        unpaidNewWorkMinor,
        earlierWorkUnpaidMinor,
        totalOwedAtPeriodEndMinor,
      },
      profitAndExpenses: {
        completedWorkHandedOverMinor,
        completedHandoverCount: seenHandoverOrderIds.size,
        netExpensesMinor,
        estimatedProfitMinor,
        netCashMinor,
        expensesByCategory,
        expensesList: hydratedExpenses,
      },
      whoOwesMoney,
    };
  } catch (error: any) {
    console.error('getOwnerReport failed');
    throw new Error(error.message || 'Failed to compute owner report.', {
      cause: error,
    });
  }
}
