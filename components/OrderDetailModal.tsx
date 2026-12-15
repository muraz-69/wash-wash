'use client';

import React, { useState } from 'react';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  Banknote,
  Smartphone,
  RotateCcw,
  MessageSquare,
  Printer,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { HydratedOrder } from '../src/db/repository.ts';
import {
  buildCustomerWhatsAppText,
  formatMpesaInstruction,
  type ShopSettingsData,
} from '../src/lib/shop-utils.ts';
import PrintableReceipt from './PrintableReceipt.tsx';
import {
  formatKes,
  formatNairobiDateTime,
  generateRequestKey,
  kesToMinor,
  type Language,
} from '../src/lib/laundry-utils.ts';

interface OrderDetailModalProps {
  order: HydratedOrder;
  isOwner: boolean;
  lang: Language;
  shopSettings: ShopSettingsData;
  onClose: () => void;
  onRecordPayment: (payload: {
    orderId: string;
    amountMinor: number;
    method: 'Cash' | 'M-Pesa';
    reference?: string;
    requestKey: string;
  }) => Promise<void>;
  onReversePayment: (payload: {
    orderId: string;
    paymentId: string;
    reason: string;
    requestKey: string;
  }) => Promise<void>;
  onAdvanceStatus: (payload: {
    orderId: string;
    newStatus: 'Received' | 'Washing' | 'Ready' | 'Handed over';
    expectedVersion: number;
    reason?: string;
  }) => Promise<void>;
  onCancelOrder: (payload: {
    orderId: string;
    reason: string;
    expectedVersion: number;
  }) => Promise<void>;
  onCreditApprove: (orderId: string) => Promise<void>;
}

export default function OrderDetailModal({
  order,
  isOwner,
  lang,
  shopSettings,
  onClose,
  onRecordPayment,
  onReversePayment,
  onAdvanceStatus,
  onCancelOrder,
  onCreditApprove,
}: OrderDetailModalProps) {
  const isSw = lang === 'sw';
  const isCancelled = order.status === 'Cancelled';
  const balanceMinor = isCancelled ? 0 : order.balanceMinor || 0;
  const totalMinor = order.totalMinor || 0;
  const paidMinor = order.netPaidMinor || 0;

  const [customPayKes, setCustomPayKes] = useState<string | null>(null);
  const payKes =
    customPayKes !== null
      ? customPayKes
      : balanceMinor > 0
      ? String(balanceMinor / 100)
      : '';
  const [payMethod, setPayMethod] = useState<'M-Pesa' | 'Cash'>('M-Pesa');
  const [payRef, setPayRef] = useState('');
  const [payRequestKey, setPayRequestKey] = useState(() =>
    generateRequestKey(`pay-${order.id}`)
  );

  const [reversingPaymentId, setReversingPaymentId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [showCancelBox, setShowCancelBox] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const canPickUp =
    !isCancelled &&
    (balanceMinor === 0 ||
      (order.creditStatus === 'approved' &&
        order.approvedCreditMinor >= balanceMinor));

  const whatsappText = buildCustomerWhatsAppText(
    {
      customerName: order.customerName,
      ticketNo: order.ticketNo,
      readyAt: order.readyAt,
      balanceMinor,
      status: order.status,
    },
    shopSettings,
    lang
  );
  const mpesaInstruction = formatMpesaInstruction(shopSettings, order.ticketNo);

  const handlePayNow = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    const amt = kesToMinor(payKes);
    if (amt <= 0) {
      setErrorMsg(
        isSw ? 'Weka kiasi zaidi ya KES 0.' : 'Enter an amount greater than KES 0.'
      );
      return;
    }
    if (amt > balanceMinor) {
      setErrorMsg(`Enter ${formatKes(balanceMinor)} or less.`);
      return;
    }

    setBusy(true);
    try {
      await onRecordPayment({
        orderId: order.id,
        amountMinor: amt,
        method: payMethod,
        reference: payRef.trim() || undefined,
        requestKey: payRequestKey,
      });
      setPayRequestKey(generateRequestKey(`pay-${order.id}`));
      setCustomPayKes(null);
      setPayRef('');
      setSuccessMsg(
        isSw
          ? `Malipo ya ${formatKes(amt)} (${payMethod}) yamehifadhiwa!`
          : `Saved ${payMethod} payment of ${formatKes(amt)}!`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not record payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusUpdate = async (
    nextStatus: 'Washing' | 'Ready' | 'Handed over'
  ) => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(true);
    try {
      await onAdvanceStatus({
        orderId: order.id,
        newStatus: nextStatus,
        expectedVersion: order.version,
      });
      if (nextStatus === 'Handed over') {
        setSuccessMsg(
          isSw
            ? `Nguo za ${order.customerName} zimekabidhiwa!`
            : `Confirmed: ${order.customerName} picked up order ${order.ticketNo}!`
        );
      } else {
        setSuccessMsg(`Order ${order.ticketNo} is now ${nextStatus}.`);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Status update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerCredit = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(true);
    try {
      await onCreditApprove(order.id);
      setSuccessMsg(
        'Owner approved pick up on credit. You can now confirm pick up.'
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not approve credit.');
    } finally {
      setBusy(false);
    }
  };

  const handleReverseSubmit = async (paymentId: string) => {
    setErrorMsg('');
    if (!reversalReason.trim()) {
      setErrorMsg('Enter a short reason for reversing this payment.');
      return;
    }
    setBusy(true);
    try {
      await onReversePayment({
        orderId: order.id,
        paymentId,
        reason: reversalReason.trim(),
        requestKey: generateRequestKey(`rev-${paymentId}`),
      });
      setReversingPaymentId(null);
      setReversalReason('');
      setCustomPayKes(null);
      setSuccessMsg('Payment reversed.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not reverse payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancelOrder = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!cancelReason.trim()) {
      setErrorMsg('Enter a short reason why you are cancelling this order.');
      return;
    }
    setBusy(true);
    try {
      await onCancelOrder({
        orderId: order.id,
        reason: cancelReason.trim(),
        expectedVersion: order.version,
      });
      setShowCancelBox(false);
      setCancelReason('');
      setSuccessMsg(`Order ${order.ticketNo} has been cancelled.`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not cancel order.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PrintableReceipt
        shopSettings={shopSettings}
        ticketNo={order.ticketNo}
        customerName={order.customerName}
        customerPhone={order.customerPhone}
        readyAt={order.readyAt}
        lines={order.lines.map((l) => ({
          label: l.label,
          quantity: l.quantity,
          lineTotalMinor: l.lineTotalMinor || 0,
        }))}
        totalMinor={totalMinor}
        paidMinor={paidMinor}
        balanceMinor={balanceMinor}
      />
      <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto print:hidden">
        <div className="bg-white w-full max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p
                className={`text-base font-bold ${
                  isCancelled ? 'text-red-700' : 'text-[#007469]'
                }`}
              >
                {isCancelled
                  ? isSw
                    ? 'Agizo Limefutwa'
                    : 'Cancelled Order'
                  : order.status === 'Handed over'
                  ? isSw
                    ? 'Imekabidhiwa'
                    : 'Picked Up'
                  : order.status}
              </p>
              <h2 className="text-[26px] font-bold text-[#163449] leading-tight">
                <span className="font-mono">{order.ticketNo}</span> ·{' '}
                {order.customerName}
              </h2>
              <p className="text-base text-slate-600 mt-0.5 font-mono">
                {order.customerPhone || ''} · Ready{' '}
                {formatNairobiDateTime(order.readyAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] min-w-[48px] rounded-xl border-2 border-slate-300 flex items-center justify-center text-[#163449] hover:bg-slate-50"
              aria-label="Close"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {isCancelled && (
            <div className="p-4 rounded-xl bg-red-50 border-2 border-red-400 text-red-900 space-y-1">
              <p className="text-[18px] font-bold flex items-center gap-2">
                <XCircle className="w-5 h-5 text-red-700" />
                <span>This order was cancelled by the Owner</span>
              </p>
              {order.cancelledReason && (
                <p className="text-base">Reason: {order.cancelledReason}</p>
              )}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 text-[18px] font-bold flex items-center gap-2.5"
            >
              <AlertTriangle className="w-6 h-6 text-red-700 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-4 rounded-xl bg-teal-50 border-2 border-[#007469] text-[#163449] text-[18px] font-bold flex items-center gap-2.5">
              <CheckCircle2 className="w-6 h-6 text-[#007469] shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* 1. PICK UP BALANCE CHECK (Front & Center!) */}
          {!isCancelled && (
            <div
              className={`p-5 rounded-2xl border-2 space-y-4 ${
                balanceMinor > 0
                  ? 'bg-amber-50 border-amber-500'
                  : 'bg-teal-50/70 border-[#007469]'
              }`}
            >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-base font-bold text-[#163449]">
                {balanceMinor > 0
                  ? isSw
                    ? 'Salio la kulipa kabla ya kuchukua:'
                    : 'Balance to pay on pick up:'
                  : isSw
                  ? 'Imelipwa yote — Hakuna salio'
                  : 'Paid in full — No balance left'}
              </p>
              <p
                className={`text-[30px] font-bold font-mono tabular-nums ${
                  balanceMinor > 0 ? 'text-red-700' : 'text-[#007469]'
                }`}
              >
                {formatKes(balanceMinor)}
              </p>
            </div>
            <div className="text-right text-base text-slate-700 font-mono tabular-nums">
              <p>Total: {formatKes(totalMinor)}</p>
              <p>Paid: {formatKes(paidMinor)}</p>
            </div>
          </div>

          {/* Inline M-Pesa / Cash Payment Form whenever Balance > 0 */}
          {balanceMinor > 0 && (
            <div className="pt-4 border-t border-amber-300 space-y-3">
              <p className="text-base font-bold text-[#163449]">
                {isSw
                  ? 'Rekodi malipo sasa (M-Pesa au Cash):'
                  : 'Collect payment now (M-Pesa or Cash):'}
              </p>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPayMethod('M-Pesa')}
                  className={`min-h-[54px] rounded-xl font-bold text-[18px] border-2 flex items-center justify-center gap-2 ${
                    payMethod === 'M-Pesa'
                      ? 'border-[#007469] bg-[#007469] text-white'
                      : 'border-slate-300 bg-white text-[#163449]'
                  }`}
                >
                  <Smartphone className="w-5 h-5" />
                  <span>M-Pesa</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPayMethod('Cash')}
                  className={`min-h-[54px] rounded-xl font-bold text-[18px] border-2 flex items-center justify-center gap-2 ${
                    payMethod === 'Cash'
                      ? 'border-[#007469] bg-[#007469] text-white'
                      : 'border-slate-300 bg-white text-[#163449]'
                  }`}
                >
                  <Banknote className="w-5 h-5" />
                  <span>Cash</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-[#163449] mb-1">
                    {isSw ? 'Kiasi (KES)' : 'Amount (KES)'}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={payKes}
                    onChange={(e) => setCustomPayKes(e.target.value)}
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white font-mono text-[20px] font-bold"
                  />
                </div>
                {payMethod === 'M-Pesa' && (
                  <div>
                    <label className="block text-sm font-bold text-[#163449] mb-1">
                      M-Pesa Code (optional)
                    </label>
                    <input
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder="e.g. QKL9482M"
                      className="w-full min-h-[52px] px-4 py-2 rounded-xl border border-slate-300 bg-white font-mono text-[18px]"
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handlePayNow}
                className="w-full min-h-[54px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[19px] hover:opacity-95 disabled:opacity-50"
              >
                {busy
                  ? 'Saving...'
                  : `Save ${payMethod} Payment (${formatKes(
                      kesToMinor(payKes || '0')
                    )})`}
              </button>

                {isOwner && order.creditStatus !== 'approved' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleOwnerCredit}
                    className="w-full min-h-[48px] px-4 py-2 rounded-xl border-2 border-[#163449] bg-white text-[#163449] font-bold text-base flex items-center justify-center gap-2"
                  >
                    <ShieldCheck className="w-5 h-5" />
                    <span>Owner: Allow Pick Up on Credit</span>
                  </button>
                )}
              </div>
            )}

            {mpesaInstruction && balanceMinor > 0 && (
              <p className="text-sm font-mono font-semibold text-[#163449] bg-white/80 px-3 py-2 rounded-lg border border-amber-300">
                Shop {mpesaInstruction}
              </p>
            )}
          </div>
          )}

          {/* 2. PRIMARY WORKFLOW BUTTON (Start Washing / Mark Ready / Confirm Pick Up) */}
          {!isCancelled && order.status !== 'Handed over' && (
          <div className="space-y-2">
            {order.status === 'Received' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStatusUpdate('Washing')}
                className="w-full min-h-[58px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] hover:opacity-95 disabled:opacity-50"
              >
                {busy ? 'Updating...' : isSw ? 'Anza Kufua' : 'Start Washing'}
              </button>
            )}

            {order.status === 'Washing' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStatusUpdate('Ready')}
                className="w-full min-h-[58px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] hover:opacity-95 disabled:opacity-50"
              >
                {busy
                  ? 'Updating...'
                  : isSw
                  ? 'Weka Tayari Kuchukuliwa'
                  : 'Mark Ready for Pick Up'}
              </button>
            )}

            {(order.status === 'Ready' || order.status === 'Out for delivery') && (
              <button
                type="button"
                disabled={busy || !canPickUp}
                onClick={() => handleStatusUpdate('Handed over')}
                className="w-full min-h-[60px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-40"
              >
                <CheckCircle2 className="w-6 h-6" />
                <span>
                  {!canPickUp
                    ? isSw
                      ? `Lipa salio la ${formatKes(balanceMinor)} kwanza`
                      : `Pay ${formatKes(balanceMinor)} balance above to confirm pick up`
                    : busy
                    ? 'Saving...'
                    : isSw
                    ? 'Thibitisha Mteja Amechukua Nguo'
                    : 'Confirm Customer Picked Up Clothes'}
                </span>
              </button>
            )}
          </div>
        )}

        {/* 3. CLOTHES LIST & CARE NOTES */}
        <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
          <h3 className="text-[18px] font-bold text-[#163449]">
            {isSw ? 'Nguo kwenye mfuko huu' : 'Clothes in this bag'}
          </h3>
          {order.lines.map((l) => (
            <div
              key={l.id}
              className="flex justify-between text-[18px] text-[#163449] py-1 border-b border-slate-100 last:border-b-0 tabular-nums"
            >
              <span>
                {Math.round(l.quantity)} × {l.label}
              </span>
              <span className="font-mono font-bold">
                {formatKes(l.lineTotalMinor || 0)}
              </span>
            </div>
          ))}
          {order.careNotes.length > 0 && (
            <div className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-base text-[#163449] flex items-start gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
              <div>
                {order.careNotes.map((n) => (
                  <p key={n.id} className="font-semibold">
                    Note: {n.item} — {n.issue} ({n.detail})
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 4. WHATSAPP & PRINT RECEIPT */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {order.customerPhone && (
            <a
              href={`https://wa.me/${order.customerPhone.replace(
                '+',
                ''
              )}?text=${encodeURIComponent(whatsappText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[52px] px-4 py-2.5 rounded-xl border-2 border-[#007469] text-[#007469] font-bold text-base flex items-center justify-center gap-2 hover:bg-teal-50/40"
            >
              <MessageSquare className="w-5 h-5" />
              <span>WhatsApp Customer</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[52px] px-4 py-2.5 rounded-xl border-2 border-[#163449] text-[#163449] font-bold text-base flex items-center justify-center gap-2 hover:bg-slate-50"
          >
            <Printer className="w-5 h-5" />
            <span>Print Receipt</span>
          </button>
        </div>

        {/* 5. PAYMENT HISTORY (With Owner Reversal) */}
        {order.payments.length > 0 && (
          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <h4 className="text-base font-bold text-slate-600">
              {isSw ? 'Historia ya Malipo' : 'Payments Recorded'}
            </h4>
            {order.payments.map((p) => (
              <div
                key={p.id}
                className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-bold font-mono text-[#163449]">
                    {p.kind === 'reversal' ? '-' : '+'}
                    {formatKes(p.amountMinor)} · {p.method}
                    {p.reference ? ` (${p.reference})` : ''}
                  </span>
                  {isOwner && p.kind === 'receipt' && !p.isReversed && (
                    <button
                      type="button"
                      onClick={() =>
                        setReversingPaymentId(
                          reversingPaymentId === p.id ? null : p.id
                        )
                      }
                      className="min-h-[40px] px-3 py-1 rounded-lg border border-red-300 text-red-700 text-xs font-bold flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reverse</span>
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {formatNairobiDateTime(p.createdAt)} · {p.staffName}
                  {p.reason ? ` · ${p.reason}` : ''}
                </p>

                {reversingPaymentId === p.id && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={reversalReason}
                      onChange={(e) => setReversalReason(e.target.value)}
                      placeholder="Reason for reversal"
                      className="flex-1 min-h-[44px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReverseSubmit(p.id)}
                      className="min-h-[44px] px-4 py-1.5 rounded-lg bg-red-700 text-white font-bold text-sm"
                    >
                      Confirm Reverse
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* 6. OWNER-ONLY CANCEL WRONG ORDER */}
        {isOwner && !isCancelled && order.status !== 'Handed over' && (
          <div className="border-t border-slate-200 pt-4 space-y-3">
            {!showCancelBox ? (
              <button
                type="button"
                onClick={() => setShowCancelBox(true)}
                className="min-h-[46px] px-4 py-2 rounded-xl border-2 border-red-300 text-red-700 font-bold text-sm flex items-center gap-2 hover:bg-red-50"
              >
                <XCircle className="w-4 h-4" />
                <span>Owner: Cancel Wrong Order</span>
              </button>
            ) : (
              <div className="p-4 rounded-xl bg-red-50 border-2 border-red-300 space-y-3">
                <p className="text-base font-bold text-red-900">
                  Cancel order {order.ticketNo}?
                </p>
                <p className="text-sm text-red-800">
                  {paidMinor > 0
                    ? `This order has ${formatKes(
                        paidMinor
                      )} paid. Reverse the payment above first before cancelling.`
                    : 'This removes the order from active shop work and clears its unpaid balance.'}
                </p>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Reason (e.g. Duplicate ticket entered by mistake)"
                  className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-red-300 bg-white text-base"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCancelBox(false);
                      setCancelReason('');
                    }}
                    className="min-h-[46px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-[#163449] font-bold text-sm"
                  >
                    Keep Order
                  </button>
                  <button
                    type="button"
                    disabled={busy || paidMinor > 0}
                    onClick={handleConfirmCancelOrder}
                    className="min-h-[46px] px-4 py-2 rounded-xl bg-red-700 text-white font-bold text-sm disabled:opacity-40"
                  >
                    {busy ? 'Cancelling...' : 'Confirm Cancel Order'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        </div>
      </div>
    </>
  );
}
