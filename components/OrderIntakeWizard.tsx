'use client';

import React, { useState, useMemo } from 'react';
import {
  Phone,
  UserCheck,
  AlertTriangle,
  Plus,
  Minus,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Printer,
  MessageSquare,
  ShieldAlert,
  Banknote,
  Smartphone,
} from 'lucide-react';
import {
  formatKes,
  formatNairobiDateTime,
  generateRequestKey,
  kesToMinor,
  normalizeKenyanPhone,
  type Language,
} from '../src/lib/laundry-utils.ts';
import type { HydratedOrder } from '../src/db/repository.ts';
import {
  buildCustomerWhatsAppText,
  formatMpesaInstruction,
  type ShopSettingsData,
} from '../src/lib/shop-utils.ts';
import PrintableReceipt from './PrintableReceipt.tsx';

export interface ShopRate {
  id: string;
  label: string;
  unit: 'kg' | 'piece' | 'bundle';
  priceMinor: number;
  active: boolean;
}

export interface CustomerSummary {
  id: string;
  name: string;
  phoneNormalized: string;
  whatsappAllowed: boolean;
  lifetimeChargesMinor: number;
  lifetimeNetPaidMinor: number;
  totalUnpaidMinor: number;
  unpaidTickets: Array<{
    orderId: string;
    ticketNo: string;
    balanceMinor: number;
    createdAt: string;
    readyAt: string;
    status: string;
  }>;
  orders: HydratedOrder[];
}

interface OrderIntakeWizardProps {
  lang: Language;
  rates: ShopRate[];
  customers: CustomerSummary[];
  shopSettings: ShopSettingsData;
  initialCustomer?: CustomerSummary | null;
  onSaveOrder: (payload: Record<string, any>) => Promise<{
    savedOrder?: HydratedOrder;
    queuedOffline?: boolean;
    offlineTicket?: string;
  }>;
  onPayOldTicket: (
    orderId: string,
    amountMinor: number,
    method: 'Cash' | 'M-Pesa',
    reference: string
  ) => Promise<void>;
  onCancel: () => void;
}

const CARE_CHIPS = ['Stain', 'Tear', 'Loose button', 'Colour may run'] as const;

export default function OrderIntakeWizard({
  lang,
  rates,
  customers,
  shopSettings,
  initialCustomer,
  onSaveOrder,
  onPayOldTicket,
  onCancel,
}: OrderIntakeWizardProps) {
  const isSw = lang === 'sw';

  // Only 3 super-simple steps! If started from a Customer Profile, jump straight to Step 2 (Tap the clothes)
  const [step, setStep] = useState<1 | 2 | 3>(initialCustomer ? 2 : 1);
  const [requestKey] = useState<string>(() => generateRequestKey('req-ord'));

  // Step 1: Customer Profile
  const [searchOrPhone, setSearchOrPhone] = useState(
    initialCustomer ? initialCustomer.phoneNormalized : ''
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | undefined>(
    initialCustomer?.id
  );
  const [customerName, setCustomerName] = useState(
    initialCustomer ? initialCustomer.name : ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    initialCustomer ? initialCustomer.phoneNormalized : ''
  );
  const [isNewCustomerMode, setIsNewCustomerMode] = useState(false);

  // Old Balance quick pay inside Step 1
  const [payingOldTicketId, setPayingOldTicketId] = useState<string | null>(null);
  const [oldPayKes, setOldPayKes] = useState('');
  const [oldPayMethod, setOldPayMethod] = useState<'M-Pesa' | 'Cash'>('M-Pesa');
  const [oldPayRef, setOldPayRef] = useState('');
  const [oldPayError, setOldPayError] = useState('');
  const [oldPayBusy, setOldPayBusy] = useState(false);

  // Step 2: Individual Itemized Clothes (NO kg!) -> map of rateId -> piece count
  const activePieceRates = useMemo(
    () => rates.filter((r) => r.active && r.unit !== 'kg'),
    [rates]
  );
  const [itemCounts, setItemCounts] = useState<Record<string, number>>({});
  const [noteTag, setNoteTag] = useState<string>('');
  const [noteText, setNoteText] = useState<string>('');

  // Step 3: Ready Day & Payment (M-Pesa or Cash)
  const [readyShortcut, setReadyShortcut] = useState<'today' | 'tomorrow' | 'custom'>(
    'tomorrow'
  );
  const [readyAtIso, setReadyAtIso] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T16:00`;
  });
  const [payChoice, setPayChoice] = useState<'later' | 'part' | 'full'>('later');
  const [partPayKes, setPartPayKes] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'M-Pesa' | 'Cash'>('M-Pesa');
  const [paymentReference, setPaymentReference] = useState<string>('');

  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savedResult, setSavedResult] = useState<{
    order?: HydratedOrder;
    offlineTicket?: string;
  } | null>(null);
  const [whatsappDraft, setWhatsappDraft] = useState('');

  // Customer search matching
  const matchingCustomers = useMemo(() => {
    const q = searchOrPhone.trim().toLowerCase();
    if (!q) return customers.slice(0, 6);
    const norm = normalizeKenyanPhone(q).toLowerCase();
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phoneNormalized.toLowerCase().includes(norm) ||
        c.phoneNormalized.replace('+254', '0').includes(q)
    );
  }, [customers, searchOrPhone]);

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  // Selected clothes summary
  const selectedItems = useMemo(() => {
    return activePieceRates
      .map((rate) => {
        const count = itemCounts[rate.id] || 0;
        return {
          rate,
          count,
          lineTotalMinor: count * rate.priceMinor,
        };
      })
      .filter((x) => x.count > 0);
  }, [activePieceRates, itemCounts]);

  const totalPieces = useMemo(
    () => selectedItems.reduce((sum, x) => sum + x.count, 0),
    [selectedItems]
  );

  const totalMinor = useMemo(
    () => selectedItems.reduce((sum, x) => sum + x.lineTotalMinor, 0),
    [selectedItems]
  );

  const paidNowMinor = useMemo(() => {
    if (payChoice === 'later') return 0;
    if (payChoice === 'full') return totalMinor;
    return Math.max(0, kesToMinor(partPayKes || '0'));
  }, [payChoice, totalMinor, partPayKes]);

  const balanceLeftMinor = Math.max(0, totalMinor - paidNowMinor);

  const adjustItemCount = (rateId: string, delta: number) => {
    setItemCounts((prev) => {
      const next = Math.max(0, (prev[rateId] || 0) + delta);
      return { ...prev, [rateId]: next };
    });
    setErrorMsg('');
  };

  const applyReadyShortcut = (mode: 'today' | 'tomorrow') => {
    setReadyShortcut(mode);
    const d = new Date();
    if (mode === 'tomorrow') d.setDate(d.getDate() + 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    setReadyAtIso(
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T16:00`
    );
  };

  const handleSelectReturningCustomer = (cust: CustomerSummary) => {
    setSelectedCustomerId(cust.id);
    setCustomerName(cust.name);
    setCustomerPhone(cust.phoneNormalized);
    setIsNewCustomerMode(false);
    setErrorMsg('');
  };

  const handleGoToStep2 = () => {
    setErrorMsg('');
    if (selectedCustomerId) {
      setStep(2);
      return;
    }
    const cleanName = customerName.trim();
    const normPhone = normalizeKenyanPhone(customerPhone || searchOrPhone);
    if (!cleanName) {
      setErrorMsg(
        isSw
          ? 'Chagua mteja au andika jina la mteja mpya.'
          : 'Tap a returning customer or type the new customer name.'
      );
      return;
    }
    if (!normPhone || normPhone.length < 10) {
      setErrorMsg(
        isSw
          ? 'Andika nambari sahihi ya simu (mfano 0712 345 678).'
          : 'Type a valid phone number (e.g. 0712 345 678).'
      );
      return;
    }
    setCustomerPhone(normPhone);
    setStep(2);
  };

  const handleGoToStep3 = () => {
    setErrorMsg('');
    if (selectedItems.length === 0) {
      setErrorMsg(
        isSw
          ? 'Bofya alama ya + kuchagua angalau nguo moja.'
          : 'Tap + on at least one clothing item to continue.'
      );
      return;
    }
    setStep(3);
  };

  const handlePayOldSubmit = async (ticket: {
    orderId: string;
    ticketNo: string;
    balanceMinor: number;
  }) => {
    setOldPayError('');
    const amt = kesToMinor(oldPayKes);
    if (amt <= 0) {
      setOldPayError('Enter an amount greater than KES 0.');
      return;
    }
    if (amt > ticket.balanceMinor) {
      setOldPayError(`Enter ${formatKes(ticket.balanceMinor)} or less.`);
      return;
    }
    setOldPayBusy(true);
    try {
      await onPayOldTicket(ticket.orderId, amt, oldPayMethod, oldPayRef);
      setPayingOldTicketId(null);
      setOldPayKes('');
      setOldPayRef('');
    } catch (err: any) {
      setOldPayError(err.message || 'Payment failed.');
    } finally {
      setOldPayBusy(false);
    }
  };

  const handleSave = async () => {
    setErrorMsg('');
    if (paidNowMinor > totalMinor) {
      setErrorMsg(`Enter ${formatKes(totalMinor)} or less.`);
      return;
    }

    const normPhone = normalizeKenyanPhone(customerPhone || searchOrPhone);
    const careNotesPayload =
      noteTag || noteText.trim()
        ? [
            {
              item: selectedItems[0]?.rate.label || 'Clothes',
              issue: noteTag || 'Other',
              detail: noteText.trim() || noteTag,
            },
          ]
        : [];

    setIsSaving(true);
    try {
      const payload = {
        action: 'create_order',
        requestKey,
        customerId: selectedCustomerId,
        customerName: customerName.trim(),
        customerPhone: normPhone,
        whatsappAllowed: true,
        intakeMode: 'drop_off',
        returnMode: 'collect_at_shop',
        broughtBy: customerName.trim(),
        collectedBy: customerName.trim(),
        pieces: totalPieces,
        weightKg: null,
        readyAt: new Date(readyAtIso).toISOString(),
        careChecked: true,
        lines: selectedItems.map((item) => ({
          rateId: item.rate.id,
          label: item.rate.label,
          unit: 'piece',
          quantity: item.count,
          rateMinor: item.rate.priceMinor,
          included: false,
        })),
        careNotes: careNotesPayload,
        initialPaymentMinor: paidNowMinor,
        paymentMethod,
        paymentReference:
          paidNowMinor > 0 ? paymentReference.trim() || undefined : undefined,
        deviceAt: new Date().toISOString(),
      };

      const res = await onSaveOrder(payload);
      const ticket = res.savedOrder?.ticketNo || res.offlineTicket || 'L-NEW';
      setWhatsappDraft(
        buildCustomerWhatsAppText(
          {
            customerName: customerName.trim(),
            ticketNo: ticket,
            readyAt: readyAtIso,
            balanceMinor: balanceLeftMinor,
            status: 'Received',
          },
          shopSettings,
          lang
        )
      );
      setSavedResult({
        order: res.savedOrder,
        offlineTicket: res.offlineTicket,
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save order.');
    } finally {
      setIsSaving(false);
    }
  };

  // POST-SAVE CONFIRMATION SCREEN
  if (savedResult) {
    const ticket = savedResult.order?.ticketNo || savedResult.offlineTicket || 'L-NEW';
    const normPhone = normalizeKenyanPhone(customerPhone || searchOrPhone);
    const mpesaInstruction = formatMpesaInstruction(shopSettings, ticket);
    return (
      <>
        <PrintableReceipt
          shopSettings={shopSettings}
          ticketNo={ticket}
          customerName={customerName}
          customerPhone={normPhone}
          readyAt={readyAtIso}
          lines={selectedItems.map((item) => ({
            label: item.rate.label,
            quantity: item.count,
            lineTotalMinor: item.lineTotalMinor,
          }))}
          totalMinor={totalMinor}
          paidMinor={paidNowMinor}
          balanceMinor={balanceLeftMinor}
        />
        <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 max-w-xl mx-auto space-y-6 print:hidden">
          <div className="p-5 rounded-2xl bg-teal-50 border-2 border-[#007469] text-center space-y-2">
            <CheckCircle2 className="w-12 h-12 text-[#007469] mx-auto" />
            <h2 className="text-[26px] font-bold text-[#163449]">
              {isSw ? `Agizo ${ticket} Limehifadhiwa!` : `Order ${ticket} Saved!`}
            </h2>
            <p className="text-[20px] font-bold text-[#007469]">
              {isSw
                ? `Andika ${ticket} kwenye mfuko wa nguo.`
                : `Write ${ticket} on the laundry bag.`}
            </p>
          </div>

          {/* Receipt Summary */}
          <div className="border border-slate-300 rounded-xl p-5 space-y-3 text-[18px]">
            <div className="text-center border-b border-slate-200 pb-2">
              <p className="font-bold text-[#163449]">{shopSettings.shopName}</p>
              {(shopSettings.location || shopSettings.phone) && (
                <p className="text-sm text-slate-600">
                  {[shopSettings.location, shopSettings.phone]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
            <div className="flex justify-between font-bold text-[#163449] border-b border-slate-200 pb-2">
              <span>{customerName}</span>
              <span className="font-mono">{ticket}</span>
            </div>
            {selectedItems.map((item) => (
              <div
                key={item.rate.id}
                className="flex justify-between text-base tabular-nums"
              >
                <span>
                  {item.count} × {item.rate.label}
                </span>
                <span className="font-mono font-semibold">
                  {formatKes(item.lineTotalMinor)}
                </span>
              </div>
            ))}
            <div className="border-t border-slate-200 pt-2 space-y-1 tabular-nums">
              <div className="flex justify-between font-bold">
                <span>{isSw ? 'Jumla:' : 'Total:'}</span>
                <span className="font-mono">{formatKes(totalMinor)}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  {isSw ? 'Amelipa leo' : 'Paid today'} ({paymentMethod}):
                </span>
                <span className="font-mono">{formatKes(paidNowMinor)}</span>
              </div>
              <div className="flex justify-between font-bold text-[20px] text-[#007469]">
                <span>{isSw ? 'Salio akichukua:' : 'Balance on pick up:'}</span>
                <span className="font-mono">{formatKes(balanceLeftMinor)}</span>
              </div>
            </div>
            {mpesaInstruction && (
              <div className="pt-2 border-t border-slate-200 text-sm font-mono font-semibold text-center text-[#163449]">
                {mpesaInstruction}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[54px] px-4 py-3 rounded-xl border-2 border-[#163449] text-[#163449] font-bold text-[18px] flex items-center justify-center gap-2"
            >
              <Printer className="w-5 h-5" />
              <span>{isSw ? 'Chapisha Risiti' : 'Print Receipt'}</span>
            </button>

            <a
              href={`https://wa.me/${normPhone.replace('+', '')}?text=${encodeURIComponent(
                whatsappDraft
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[54px] px-4 py-3 rounded-xl bg-[#007469] text-white font-bold text-[18px] flex items-center justify-center gap-2"
            >
              <MessageSquare className="w-5 h-5" />
              <span>WhatsApp</span>
            </a>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="w-full min-h-[56px] px-5 py-3 rounded-xl bg-[#163449] text-white font-bold text-[20px]"
          >
            {isSw ? 'Maliza (Rudi Dawati)' : 'Done — Back to Desk'}
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 sm:p-6 max-w-3xl mx-auto">
      {/* Simple 3-Step Header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-5">
        <div>
          <p className="text-base font-bold text-[#007469]">
            {isSw ? `Hatua ${step} kati ya 3` : `Step ${step} of 3`}
          </p>
          <h2 className="text-[24px] font-bold text-[#163449]">
            {step === 1 && (isSw ? '1. Chagua Mteja' : '1. Who is the customer?')}
            {step === 2 && (isSw ? '2. Chagua Nguo' : '2. Tap the clothes')}
            {step === 3 &&
              (isSw ? '3. Malipo na Kuhifadhi' : '3. Ready day & payment')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[48px] px-4 py-2 rounded-xl border-2 border-slate-300 text-[#163449] font-bold text-base hover:bg-slate-50"
        >
          {isSw ? 'Funga' : 'Cancel'}
        </button>
      </div>

      {/* 3-Step Visual Progress */}
      <div className="grid grid-cols-3 gap-2 mb-6">
        {[1, 2, 3].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              if (s < step) setStep(s as 1 | 2 | 3);
            }}
            className={`h-3 rounded-full transition-colors ${
              s <= step ? 'bg-[#007469]' : 'bg-slate-200'
            }`}
            aria-label={`Step ${s} of 3`}
          />
        ))}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mb-5 p-4 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 text-[18px] font-bold flex items-center gap-3"
        >
          <AlertTriangle className="w-6 h-6 text-red-700 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* STEP 1: CHOOSE OR ADD CUSTOMER */}
      {step === 1 && (
        <div className="space-y-5">
          <div>
            <label className="block text-[18px] font-bold text-[#163449] mb-2">
              {isSw
                ? 'Tafuta mteja kwa simu au jina'
                : 'Type phone number or customer name'}
            </label>
            <div className="relative">
              <Phone className="w-6 h-6 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchOrPhone}
                onChange={(e) => {
                  setSearchOrPhone(e.target.value);
                  setSelectedCustomerId(undefined);
                }}
                placeholder="e.g. 0712 345 678 or Amina"
                className="w-full min-h-[56px] pl-12 pr-4 py-3 rounded-xl border-2 border-slate-300 text-[20px] text-[#163449] focus:outline-none focus:border-[#007469]"
              />
            </div>
          </div>

          {/* Returning Customer Profile Cards */}
          {matchingCustomers.length > 0 && !isNewCustomerMode && (
            <div className="space-y-2.5">
              <p className="text-base font-bold text-slate-600">
                {isSw
                  ? 'Wateja wanaorudi (Bofya kuchagua):'
                  : 'Returning customer profiles (Tap to select):'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {matchingCustomers.map((c) => {
                  const isPicked = selectedCustomerId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectReturningCustomer(c)}
                      className={`p-4 rounded-xl border-2 text-left transition-colors ${
                        isPicked
                          ? 'border-[#007469] bg-teal-50/70'
                          : 'border-slate-200 bg-white hover:border-[#007469]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[19px] font-bold text-[#163449]">
                          {c.name}
                        </p>
                        {isPicked && (
                          <UserCheck className="w-6 h-6 text-[#007469] shrink-0" />
                        )}
                      </div>
                      <p className="text-base font-mono text-slate-600 mt-0.5">
                        {c.phoneNormalized}
                      </p>
                      <p className="text-sm font-semibold mt-1">
                        {c.totalUnpaidMinor > 0 ? (
                          <span className="text-red-700">
                            Unpaid balance: {formatKes(c.totalUnpaidMinor)}
                          </span>
                        ) : (
                          <span className="text-[#007469]">
                            {c.orders.length} past visit
                            {c.orders.length === 1 ? '' : 's'} · All paid
                          </span>
                        )}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Unpaid Balance Alert for Selected Returning Customer */}
          {selectedCustomerObj && selectedCustomerObj.totalUnpaidMinor > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-500 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-6 h-6 text-amber-800 shrink-0 mt-0.5" />
                <div>
                  <p className="text-[18px] font-bold text-[#163449]">
                    {selectedCustomerObj.name} has an old balance of{' '}
                    {formatKes(selectedCustomerObj.totalUnpaidMinor)}
                  </p>
                  <p className="text-base text-slate-700">
                    You can collect it now or tap Next to continue with today&apos;s
                    clothes.
                  </p>
                </div>
              </div>

              {selectedCustomerObj.unpaidTickets.map((ut) => (
                <div
                  key={ut.orderId}
                  className="p-3 rounded-xl bg-white border border-amber-300 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-bold text-[#163449] font-mono">
                      {ut.ticketNo} · {formatKes(ut.balanceMinor)} left
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPayingOldTicketId(
                          payingOldTicketId === ut.orderId ? null : ut.orderId
                        );
                        setOldPayKes(String(ut.balanceMinor / 100));
                        setOldPayError('');
                      }}
                      className="min-h-[44px] px-4 py-1.5 rounded-lg bg-[#007469] text-white font-bold text-sm"
                    >
                      {payingOldTicketId === ut.orderId ? 'Close' : 'Pay Now'}
                    </button>
                  </div>

                  {payingOldTicketId === ut.orderId && (
                    <div className="pt-2 border-t border-slate-200 space-y-2.5">
                      {oldPayError && (
                        <p className="text-sm font-bold text-red-700">
                          {oldPayError}
                        </p>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setOldPayMethod('M-Pesa')}
                          className={`min-h-[48px] rounded-xl font-bold text-base border-2 ${
                            oldPayMethod === 'M-Pesa'
                              ? 'border-[#007469] bg-[#007469] text-white'
                              : 'border-slate-300 text-[#163449]'
                          }`}
                        >
                          M-Pesa
                        </button>
                        <button
                          type="button"
                          onClick={() => setOldPayMethod('Cash')}
                          className={`min-h-[48px] rounded-xl font-bold text-base border-2 ${
                            oldPayMethod === 'Cash'
                              ? 'border-[#007469] bg-[#007469] text-white'
                              : 'border-slate-300 text-[#163449]'
                          }`}
                        >
                          Cash
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="number"
                          value={oldPayKes}
                          onChange={(e) => setOldPayKes(e.target.value)}
                          placeholder="Amount KES"
                          className="min-h-[48px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-[18px]"
                        />
                        <input
                          type="text"
                          value={oldPayRef}
                          onChange={(e) => setOldPayRef(e.target.value)}
                          placeholder="M-Pesa code (optional)"
                          className="min-h-[48px] px-3 py-2 rounded-xl border border-slate-300 text-base"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={oldPayBusy}
                        onClick={() => handlePayOldSubmit(ut)}
                        className="w-full min-h-[48px] rounded-xl bg-[#163449] text-white font-bold text-base"
                      >
                        {oldPayBusy ? 'Saving...' : `Save ${oldPayMethod} Payment`}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Create New Customer Profile Toggle */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <button
              type="button"
              onClick={() => {
                setIsNewCustomerMode(!isNewCustomerMode);
                setSelectedCustomerId(undefined);
                if (!isNewCustomerMode && /^\d/.test(searchOrPhone.trim())) {
                  setCustomerPhone(searchOrPhone.trim());
                } else if (!isNewCustomerMode && searchOrPhone.trim()) {
                  setCustomerName(searchOrPhone.trim());
                }
              }}
              className="w-full min-h-[52px] px-4 py-2.5 rounded-xl border-2 border-[#163449] text-[#163449] font-bold text-[18px] hover:bg-slate-50"
            >
              {isNewCustomerMode
                ? isSw
                  ? 'Chagua kutoka kwa wateja waliopo'
                  : 'Pick from existing customers instead'
                : isSw
                ? '+ Mteja Mpya (Fungua Wasifu)'
                : '+ New Customer (Create Profile)'}
            </button>

            {(isNewCustomerMode || (!selectedCustomerId && matchingCustomers.length === 0)) && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-base font-bold text-[#163449] mb-1">
                    {isSw ? 'Jina la Mteja' : 'Customer Name'}
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. John Kamau"
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white text-[18px]"
                  />
                </div>
                <div>
                  <label className="block text-base font-bold text-[#163449] mb-1">
                    {isSw ? 'Nambari ya Simu' : 'Phone Number'}
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="e.g. 0712 345 678"
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white font-mono text-[18px]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: TAP INDIVIDUAL CLOTHES (NO KG!) */}
      {step === 2 && (
        <div className="space-y-6">
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[18px] font-bold text-[#163449]">
              {isSw ? 'Mteja:' : 'Customer:'} {customerName}
            </span>
            <span className="text-[18px] font-bold font-mono tabular-nums text-[#007469]">
              {totalPieces} {totalPieces === 1 ? 'item' : 'items'} ·{' '}
              {formatKes(totalMinor)}
            </span>
          </div>

          {/* Big Tap-to-Count Clothes Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activePieceRates.map((rate) => {
              const count = itemCounts[rate.id] || 0;
              const isSelected = count > 0;
              return (
                <div
                  key={rate.id}
                  className={`p-4 rounded-2xl border-2 transition-colors flex flex-col justify-between gap-3 ${
                    isSelected
                      ? 'border-[#007469] bg-teal-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[20px] font-bold text-[#163449]">
                        {rate.label}
                      </p>
                      <p className="text-base font-mono text-slate-600 tabular-nums">
                        {formatKes(rate.priceMinor)} each
                      </p>
                    </div>
                    {isSelected && (
                      <p className="text-[18px] font-bold font-mono tabular-nums text-[#007469]">
                        {formatKes(count * rate.priceMinor)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={count === 0}
                      onClick={() => adjustItemCount(rate.id, -1)}
                      className="min-h-[54px] min-w-[60px] rounded-xl border-2 border-[#163449] text-[#163449] flex items-center justify-center hover:bg-slate-100 disabled:opacity-30"
                      aria-label={`Remove one ${rate.label}`}
                    >
                      <Minus className="w-6 h-6" />
                    </button>

                    <span className="text-[24px] font-bold font-mono tabular-nums text-[#163449]">
                      {count}
                    </span>

                    <button
                      type="button"
                      onClick={() => adjustItemCount(rate.id, 1)}
                      className="min-h-[54px] min-w-[60px] rounded-xl bg-[#007469] text-white flex items-center justify-center hover:opacity-95"
                      aria-label={`Add one ${rate.label}`}
                    >
                      <Plus className="w-6 h-6" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Simple Optional Care Note */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <p className="text-base font-bold text-[#163449]">
              {isSw
                ? 'Kuna tatizo lolote kwenye nguo? (Si lazima)'
                : 'Any stain, tear or special note? (Optional)'}
            </p>
            <div className="flex flex-wrap gap-2">
              {CARE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setNoteTag(noteTag === chip ? '' : chip)}
                  className={`min-h-[46px] px-4 py-2 rounded-xl text-base font-semibold border-2 ${
                    noteTag === chip
                      ? 'border-amber-600 bg-amber-50 text-amber-900'
                      : 'border-slate-300 bg-white text-[#163449]'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={
                isSw
                  ? 'Mfano: Shati nyeupe ina doa la mafuta'
                  : 'e.g. Blue jeans has a small tear on pocket'
              }
              className="w-full min-h-[50px] px-4 py-2 rounded-xl border border-slate-300 text-[18px]"
            />
          </div>
        </div>
      )}

      {/* STEP 3: READY DAY & PAYMENT (M-PESA OR CASH) */}
      {step === 3 && (
        <div className="space-y-6">
          {/* Ready Day Picker */}
          <div className="space-y-3">
            <p className="text-[18px] font-bold text-[#163449]">
              {isSw ? 'Nguo zitakuwa tayari lini?' : 'When will the clothes be ready?'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => applyReadyShortcut('today')}
                className={`min-h-[56px] rounded-xl font-bold text-[18px] border-2 ${
                  readyShortcut === 'today'
                    ? 'border-[#007469] bg-[#007469] text-white'
                    : 'border-slate-300 text-[#163449]'
                }`}
              >
                {isSw ? 'Leo (4:00 PM)' : 'Today (4:00 PM)'}
              </button>
              <button
                type="button"
                onClick={() => applyReadyShortcut('tomorrow')}
                className={`min-h-[56px] rounded-xl font-bold text-[18px] border-2 ${
                  readyShortcut === 'tomorrow'
                    ? 'border-[#007469] bg-[#007469] text-white'
                    : 'border-slate-300 text-[#163449]'
                }`}
              >
                {isSw ? 'Kesho (4:00 PM)' : 'Tomorrow (4:00 PM)'}
              </button>
            </div>
            <input
              type="datetime-local"
              value={readyAtIso}
              onChange={(e) => {
                setReadyShortcut('custom');
                setReadyAtIso(e.target.value);
              }}
              className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 text-[18px]"
            />
          </div>

          {/* Payment Now Options */}
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
            <p className="text-[18px] font-bold text-[#163449]">
              {isSw
                ? 'Je, mteja analipa sasa hivi?'
                : 'Is the customer paying now?'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setPayChoice('later')}
                className={`min-h-[56px] px-3 py-2 rounded-xl font-bold text-base border-2 ${
                  payChoice === 'later'
                    ? 'border-[#007469] bg-[#007469] text-white'
                    : 'border-slate-300 bg-white text-[#163449]'
                }`}
              >
                {isSw ? 'Atalipa Akichukua (KES 0)' : 'Pay on Pick Up (KES 0)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayChoice('part');
                  if (!partPayKes) {
                    setPartPayKes(String(Math.round(totalMinor / 200)));
                  }
                }}
                className={`min-h-[56px] px-3 py-2 rounded-xl font-bold text-base border-2 ${
                  payChoice === 'part'
                    ? 'border-[#007469] bg-[#007469] text-white'
                    : 'border-slate-300 bg-white text-[#163449]'
                }`}
              >
                {isSw ? 'Lipa Kiasi' : 'Pay Part Now'}
              </button>
              <button
                type="button"
                onClick={() => setPayChoice('full')}
                className={`min-h-[56px] px-3 py-2 rounded-xl font-bold text-base border-2 ${
                  payChoice === 'full'
                    ? 'border-[#007469] bg-[#007469] text-white'
                    : 'border-slate-300 bg-white text-[#163449]'
                }`}
              >
                {isSw
                  ? `Lipa Yote (${formatKes(totalMinor)})`
                  : `Pay Full (${formatKes(totalMinor)})`}
              </button>
            </div>

            {payChoice === 'part' && (
              <div>
                <label className="block text-base font-bold text-[#163449] mb-1">
                  {isSw ? 'Kiasi anacholipa sasa (KES)' : 'Amount paying now (KES)'}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={partPayKes}
                  onChange={(e) => setPartPayKes(e.target.value)}
                  className="w-full min-h-[54px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white font-mono text-[22px] font-bold"
                />
              </div>
            )}

            {payChoice !== 'later' && (
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <p className="text-base font-bold text-[#163449]">
                  {isSw ? 'Njia ya malipo:' : 'Payment method:'}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('M-Pesa')}
                    className={`min-h-[56px] rounded-xl font-bold text-[19px] border-2 flex items-center justify-center gap-2 ${
                      paymentMethod === 'M-Pesa'
                        ? 'border-[#007469] bg-[#007469] text-white'
                        : 'border-slate-300 bg-white text-[#163449]'
                    }`}
                  >
                    <Smartphone className="w-5 h-5" />
                    <span>M-Pesa</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('Cash')}
                    className={`min-h-[56px] rounded-xl font-bold text-[19px] border-2 flex items-center justify-center gap-2 ${
                      paymentMethod === 'Cash'
                        ? 'border-[#007469] bg-[#007469] text-white'
                        : 'border-slate-300 bg-white text-[#163449]'
                    }`}
                  >
                    <Banknote className="w-5 h-5" />
                    <span>Cash</span>
                  </button>
                </div>

                {paymentMethod === 'M-Pesa' && (
                  <input
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="M-Pesa code (optional, e.g. QKL9482M)"
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border border-slate-300 bg-white font-mono text-[18px]"
                  />
                )}
              </div>
            )}
          </div>

          {/* Crystal Clear Final Summary */}
          <div className="p-5 rounded-2xl border-2 border-[#163449] bg-white space-y-2.5 text-[18px]">
            <h3 className="text-[20px] font-bold text-[#163449] border-b border-slate-200 pb-2">
              {isSw ? 'Muhtasari wa Agizo' : 'Order Summary'} — {customerName}
            </h3>
            {selectedItems.map((item) => (
              <div
                key={item.rate.id}
                className="flex justify-between text-base tabular-nums"
              >
                <span>
                  {item.count} × {item.rate.label}
                </span>
                <span className="font-mono font-semibold">
                  {formatKes(item.lineTotalMinor)}
                </span>
              </div>
            ))}
            <div className="border-t border-slate-200 pt-2.5 space-y-1 tabular-nums">
              <div className="flex justify-between font-bold text-[20px]">
                <span>{isSw ? 'Jumla:' : 'Total:'}</span>
                <span className="font-mono">{formatKes(totalMinor)}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  {isSw ? 'Analipa sasa:' : 'Paying now:'}{' '}
                  {paidNowMinor > 0 ? `(${paymentMethod})` : ''}
                </span>
                <span className="font-mono font-semibold">
                  {formatKes(paidNowMinor)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-[22px] text-[#007469]">
                <span>{isSw ? 'Salio akichukua:' : 'Balance on pick up:'}</span>
                <span className="font-mono">{formatKes(balanceLeftMinor)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Big Bottom Back / Next / Save Bar */}
      <div className="mt-8 pt-4 border-t border-slate-200 flex items-center gap-3">
        {step > 1 && (
          <button
            type="button"
            onClick={() => setStep((step - 1) as 1 | 2 | 3)}
            className="min-h-[56px] px-6 py-3 rounded-xl border-2 border-[#163449] text-[#163449] font-bold text-[18px] flex items-center justify-center gap-2 hover:bg-slate-50"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>{isSw ? 'Rudi' : 'Back'}</span>
          </button>
        )}

        {step === 1 && (
          <button
            type="button"
            onClick={handleGoToStep2}
            className="flex-1 min-h-[56px] px-6 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] flex items-center justify-center gap-2 hover:opacity-95"
          >
            <span>{isSw ? 'Endelea: Chagua Nguo' : 'Next: Tap Clothes'}</span>
            <ArrowRight className="w-6 h-6" />
          </button>
        )}

        {step === 2 && (
          <button
            type="button"
            onClick={handleGoToStep3}
            className="flex-1 min-h-[56px] px-6 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] flex items-center justify-center gap-2 hover:opacity-95"
          >
            <span>
              {isSw ? 'Endelea: Malipo' : 'Next: Payment'} ({formatKes(totalMinor)})
            </span>
            <ArrowRight className="w-6 h-6" />
          </button>
        )}

        {step === 3 && (
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="flex-1 min-h-[58px] px-6 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50"
          >
            <CheckCircle2 className="w-6 h-6" />
            <span>
              {isSaving
                ? isSw
                  ? 'Inahifadhi...'
                  : 'Saving...'
                : isSw
                ? 'Hifadhi Agizo'
                : 'Save Order'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
