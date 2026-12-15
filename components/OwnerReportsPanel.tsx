'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Plus,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  formatKes,
  formatNairobiDateOnly,
  formatNairobiDateTime,
  generateRequestKey,
  kesToMinor,
} from '../src/lib/laundry-utils.ts';
import {
  exportReportToExcel,
  exportReportToPdf,
  type OwnerReportPayload,
} from '../src/lib/report-export.ts';

interface OwnerReportsPanelProps {
  authHeaders: () => Record<string, string>;
  lastSyncIso: string;
  hasPendingOfflineItems: boolean;
  onOpenOrderDetail: (orderId: string) => void;
  onQueueOfflineExpense: (payload: Record<string, any>, summary: string) => Promise<void>;
  isOffline: boolean;
}

const EXPENSE_CATEGORIES = [
  'detergent',
  'water',
  'electricity',
  'rent',
  'wages',
  'Other',
] as const;

export default function OwnerReportsPanel({
  authHeaders,
  lastSyncIso,
  hasPendingOfflineItems,
  onOpenOrderDetail,
  onQueueOfflineExpense,
  isOffline,
}: OwnerReportsPanelProps) {
  const [period, setPeriod] = useState<
    'this_week' | 'last_week' | 'this_month' | 'last_month'
  >('this_week');
  const [report, setReport] = useState<OwnerReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [showWhoOwesCards, setShowWhoOwesCards] = useState(true);

  // Add Expense form state
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [expCategory, setExpCategory] =
    useState<(typeof EXPENSE_CATEGORIES)[number]>('detergent');
  const [expKes, setExpKes] = useState('');
  const [expDate, setExpDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [expNote, setExpNote] = useState('');
  const [previewExpense, setPreviewExpense] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);

  // Reverse Expense state
  const [reversingExpenseId, setReversingExpenseId] = useState<string | null>(
    null
  );
  const [revReason, setRevReason] = useState('');

  const fetchReport = useCallback(
    async (targetPeriod: typeof period) => {
      await Promise.resolve();
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetch(`/api/reports?period=${targetPeriod}`, {
          headers: authHeaders(),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load owner report.');
        }
        setReport(data.report);
      } catch (err: any) {
        setErrorMsg(err.message || 'Could not load report.');
      } finally {
        setLoading(false);
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        fetchReport(period);
      }
    });
    return () => {
      active = false;
    };
  }, [period, fetchReport]);

  const handleSaveExpense = async () => {
    setErrorMsg('');
    const amountMinor = kesToMinor(expKes);
    if (amountMinor <= 0) {
      setErrorMsg('Enter an expense amount greater than KES 0.');
      return;
    }

    const payload = {
      action: 'add_expense',
      period,
      category: expCategory,
      amountMinor,
      paidAt: new Date(expDate).toISOString(),
      note: expNote.trim() || undefined,
      requestKey: generateRequestKey('exp'),
    };

    setSavingExpense(true);
    try {
      if (isOffline) {
        await onQueueOfflineExpense(
          payload,
          `Expense: ${expCategory} (${formatKes(amountMinor)})`
        );
        setShowAddExpense(false);
        setPreviewExpense(false);
        setExpKes('');
        setExpNote('');
        return;
      }

      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save expense.');
      setReport(data.report);
      setShowAddExpense(false);
      setPreviewExpense(false);
      setExpKes('');
      setExpNote('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save expense.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleReverseExpense = async (expenseId: string) => {
    setErrorMsg('');
    if (!revReason.trim()) {
      setErrorMsg('Enter a reason for the expense reversal.');
      return;
    }
    setSavingExpense(true);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({
          action: 'reverse_expense',
          period,
          expenseId,
          reason: revReason.trim(),
          requestKey: generateRequestKey(`rev-exp-${expenseId}`),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reverse expense.');
      setReport(data.report);
      setReversingExpenseId(null);
      setRevReason('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Reversal failed.');
    } finally {
      setSavingExpense(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Period Selector & Export Controls (Page 6 & Page 7) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-[24px] font-bold text-[#163449]">
              Work, payments, expenses and profit
            </h2>
            {report && (
              <p className="text-[18px] text-[#163449] mt-1">
                <span className="font-semibold">{report.periodLabel}</span> ·{' '}
                <span className="font-semibold text-[#007469]">
                  {report.inProgress ? 'Period in progress' : 'Closed period'}
                </span>
              </p>
            )}
            <p className="text-sm text-slate-600 mt-1">
              Last sync (Nairobi time):{' '}
              <span className="font-mono font-semibold text-[#163449]">
                {formatNairobiDateTime(lastSyncIso)}
              </span>
              {hasPendingOfflineItems && (
                <span className="ml-2 text-amber-800 font-bold">
                  · Flag: Incomplete data (Offline queue waiting to sync)
                </span>
              )}
            </p>
          </div>

          {/* Export Buttons (Owner only) */}
          {report && (
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() =>
                  exportReportToPdf(report, lastSyncIso, hasPendingOfflineItems)
                }
                className="min-h-[52px] px-4 py-2.5 rounded-xl border-2 border-[#163449] text-[#163449] font-semibold text-base flex items-center gap-2 hover:bg-slate-50"
              >
                <FileText className="w-5 h-5" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportReportToExcel(report, lastSyncIso, hasPendingOfflineItems)
                }
                className="min-h-[52px] px-4 py-2.5 rounded-xl bg-[#007469] text-white font-semibold text-base flex items-center gap-2 hover:opacity-95"
              >
                <FileSpreadsheet className="w-5 h-5" />
                <span>Download Excel (.xlsx)</span>
              </button>
            </div>
          )}
        </div>

        {/* 4 Period Selector Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { key: 'this_week', label: 'This week' },
            { key: 'last_week', label: 'Last week' },
            { key: 'this_month', label: 'This month' },
            { key: 'last_month', label: 'Last month' },
          ].map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key as typeof period)}
              className={`min-h-[52px] px-4 py-2.5 rounded-xl font-semibold text-[18px] border-2 transition-colors ${
                period === p.key
                  ? 'border-[#007469] bg-[#007469] text-white'
                  : 'border-slate-300 text-[#163449] bg-white hover:bg-slate-50'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-300 text-red-900 text-[18px] font-medium flex items-center gap-2.5"
        >
          <AlertTriangle className="w-6 h-6 text-red-700 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading && !report && (
        <div className="p-8 rounded-2xl border border-slate-200 bg-white text-center text-[18px] text-[#163449]">
          Calculating owner report in Nairobi time...
        </div>
      )}

      {report && (
        <>
          {/* Section 1: Work Received & Money Received Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Work Received Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <h3 className="text-[22px] font-bold text-[#163449]">
                Work received (By intake date)
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-sm font-medium text-slate-600">
                    New orders received
                  </p>
                  <p className="text-[24px] font-bold font-mono tabular-nums text-[#163449]">
                    {report.workReceived.orderCount}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-sm font-medium text-slate-600">
                    Agreed charges
                  </p>
                  <p className="text-[24px] font-bold font-mono tabular-nums text-[#007469]">
                    {formatKes(report.workReceived.agreedChargesMinor)}
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-[18px] text-[#163449] pt-2 border-t border-slate-200">
                <div className="flex justify-between">
                  <span>Total clothes received:</span>
                  <span className="font-mono font-bold tabular-nums">
                    {report.workReceived.recordedPieces} pieces
                  </span>
                </div>
              </div>
            </div>

            {/* Money Received & Balances Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <h3 className="text-[22px] font-bold text-[#163449]">
                Money received & closing balances
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-sm font-medium text-slate-600">
                    Cash & M-Pesa received
                  </p>
                  <p className="text-[24px] font-bold font-mono tabular-nums text-[#007469]">
                    {formatKes(report.moneyReceived.totalNetMinor)}
                  </p>
                  <p className="text-xs font-mono text-slate-600 mt-1">
                    Cash: {formatKes(report.moneyReceived.cashMinor)} · M-Pesa:{' '}
                    {formatKes(report.moneyReceived.mpesaMinor)}
                  </p>
                </div>

                {/* Tappable Total Owed Card (Page 6: "Tap Total owed to see one card per customer, largest balance first") */}
                <button
                  type="button"
                  onClick={() => setShowWhoOwesCards(!showWhoOwesCards)}
                  className="p-4 rounded-xl bg-amber-50 border-2 border-amber-500 text-left hover:bg-amber-100/70 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-amber-900">
                      Total owed (Tap to view)
                    </p>
                    {showWhoOwesCards ? (
                      <ChevronUp className="w-5 h-5 text-amber-900" />
                    ) : (
                      <ChevronDown className="w-5 h-5 text-amber-900" />
                    )}
                  </div>
                  <p className="text-[24px] font-bold font-mono tabular-nums text-[#163449]">
                    {formatKes(report.moneyReceived.totalOwedAtPeriodEndMinor)}
                  </p>
                  <p className="text-xs text-amber-900 font-medium mt-1">
                    {report.whoOwesMoney.length} customer(s) with unpaid tickets
                  </p>
                </button>
              </div>

              <div className="space-y-2 text-[18px] text-[#163449] pt-2 border-t border-slate-200 tabular-nums">
                <div className="flex justify-between">
                  <span>Opening balance at period start:</span>
                  <span className="font-mono font-semibold">
                    {formatKes(report.openingBalanceMinor)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Paid on new work in period:</span>
                  <span className="font-mono font-semibold">
                    {formatKes(report.moneyReceived.paidOnNewOrdersMinor)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Paid on earlier orders:</span>
                  <span className="font-mono font-semibold">
                    {formatKes(report.moneyReceived.paidOnEarlierOrdersMinor)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-amber-900">
                  <span>Still unpaid on new work:</span>
                  <span className="font-mono">
                    {formatKes(report.moneyReceived.unpaidNewWorkMinor)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-[#163449]">
                  <span>Unpaid from earlier work:</span>
                  <span className="font-mono">
                    {formatKes(report.moneyReceived.earlierWorkUnpaidMinor)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Who Owes Money? (Stacked cards fitting 360px screen without horizontal scroll, largest balance first) */}
          {showWhoOwesCards && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[22px] font-bold text-[#163449]">
                  Who owes money? (Largest balance first)
                </h3>
                <span className="text-base font-mono font-bold text-[#163449]">
                  Total: {formatKes(report.moneyReceived.totalOwedAtPeriodEndMinor)}
                </span>
              </div>

              {report.whoOwesMoney.length === 0 ? (
                <p className="text-[18px] text-slate-600">
                  No customers have unpaid tickets at the end of this period.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {report.whoOwesMoney.map((cust) => (
                    <div
                      key={cust.customerId}
                      className="p-4 rounded-xl border border-slate-300 bg-slate-50/70 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[20px] font-bold text-[#163449]">
                            {cust.name}
                          </p>
                          <p className="text-base font-mono text-slate-600">
                            {cust.phone}
                          </p>
                        </div>
                        <p className="text-[20px] font-bold font-mono tabular-nums text-red-700">
                          {formatKes(cust.totalOwedMinor)}
                        </p>
                      </div>

                      <div className="space-y-2 border-t border-slate-200 pt-2.5">
                        {cust.unpaidTickets.map((t) => (
                          <button
                            key={t.orderId}
                            type="button"
                            onClick={() => onOpenOrderDetail(t.orderId)}
                            className="w-full min-h-[48px] px-3 py-2 rounded-lg bg-white border border-slate-200 hover:border-[#007469] flex items-center justify-between text-left transition-colors"
                          >
                            <div>
                              <span className="font-mono font-bold text-base text-[#163449]">
                                {t.ticketNo}
                              </span>
                              <span className="mx-1.5 text-slate-400">·</span>
                              <span className="text-sm text-slate-600">
                                {formatNairobiDateOnly(t.createdAt)} ({t.status})
                              </span>
                            </div>
                            <span className="font-mono font-bold text-base text-[#007469] tabular-nums">
                              {formatKes(t.balanceMinor)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Section 3: Expenses & Two Different Results (Estimated Operating Profit vs Net Cash - Page 7) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-[22px] font-bold text-[#163449]">
                  Expenses, operating profit and net cash
                </h3>
                <p className="text-base text-slate-600">
                  Deposits affect cash when received; work counts toward operating
                  profit only upon handover.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddExpense(!showAddExpense);
                  setPreviewExpense(false);
                }}
                className="min-h-[52px] px-5 py-2.5 rounded-xl bg-[#007469] text-white font-semibold text-[18px] flex items-center justify-center gap-2 shrink-0"
              >
                <Plus className="w-5 h-5" />
                <span>Add expense</span>
              </button>
            </div>

            {/* Two Different Results Comparison Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <p className="text-sm font-semibold text-slate-600">
                  RESULT 1: ESTIMATED OPERATING PROFIT
                </p>
                <p className="text-[26px] font-bold font-mono tabular-nums text-[#163449]">
                  {formatKes(report.profitAndExpenses.estimatedProfitMinor)}
                </p>
                <p className="text-base text-[#163449] tabular-nums">
                  Completed work handed over ({report.profitAndExpenses.completedHandoverCount}{' '}
                  bags):{' '}
                  <span className="font-mono font-semibold">
                    {formatKes(report.profitAndExpenses.completedWorkHandedOverMinor)}
                  </span>{' '}
                  minus Expenses:{' '}
                  <span className="font-mono font-semibold">
                    {formatKes(report.profitAndExpenses.netExpensesMinor)}
                  </span>
                </p>
              </div>

              <div className="p-5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <p className="text-sm font-semibold text-slate-600">
                  RESULT 2: NET CASH
                </p>
                <p className="text-[26px] font-bold font-mono tabular-nums text-[#007469]">
                  {formatKes(report.profitAndExpenses.netCashMinor)}
                </p>
                <p className="text-base text-[#163449] tabular-nums">
                  Net payments received:{' '}
                  <span className="font-mono font-semibold">
                    {formatKes(report.moneyReceived.totalNetMinor)}
                  </span>{' '}
                  minus Expenses paid:{' '}
                  <span className="font-mono font-semibold">
                    {formatKes(report.profitAndExpenses.netExpensesMinor)}
                  </span>
                </p>
              </div>
            </div>

            {/* Add Expense Drawer with Mandatory Preview Before Saving */}
            {showAddExpense && (
              <div className="p-5 rounded-2xl border-2 border-[#007469] bg-teal-50/30 space-y-4">
                <h4 className="text-[20px] font-bold text-[#163449]">
                  Record a shop expense
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setExpCategory(cat);
                        setPreviewExpense(false);
                      }}
                      className={`min-h-[48px] px-3 py-2 rounded-xl font-semibold text-base capitalize border-2 ${
                        expCategory === cat
                          ? 'border-[#007469] bg-[#007469] text-white'
                          : 'border-slate-300 bg-white text-[#163449]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-sm font-semibold text-[#163449] mb-1">
                      Amount (KES)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={expKes}
                      onChange={(e) => {
                        setExpKes(e.target.value);
                        setPreviewExpense(false);
                      }}
                      placeholder="e.g. 450"
                      className="w-full min-h-[52px] px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-[18px]"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[#163449] mb-1">
                      Paid date
                    </label>
                    <input
                      type="date"
                      value={expDate}
                      onChange={(e) => {
                        setExpDate(e.target.value);
                        setPreviewExpense(false);
                      }}
                      className="w-full min-h-[52px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-[18px]"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[#163449] mb-1">
                      Optional note
                    </label>
                    <input
                      type="text"
                      value={expNote}
                      onChange={(e) => {
                        setExpNote(e.target.value);
                        setPreviewExpense(false);
                      }}
                      placeholder="e.g. 5L detergent"
                      className="w-full min-h-[52px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-[18px]"
                    />
                  </div>
                </div>

                {!previewExpense ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (kesToMinor(expKes) <= 0) {
                        setErrorMsg('Enter an expense amount greater than KES 0.');
                        return;
                      }
                      setErrorMsg('');
                      setPreviewExpense(true);
                    }}
                    className="w-full min-h-[52px] px-5 py-2.5 rounded-xl bg-[#163449] text-white font-semibold text-[18px]"
                  >
                    Review expense details before saving
                  </button>
                ) : (
                  <div className="p-4 rounded-xl bg-white border border-[#163449] space-y-3">
                    <p className="text-[18px] font-bold text-[#163449]">
                      Confirm expense: {expCategory.toUpperCase()} ·{' '}
                      {formatKes(kesToMinor(expKes))} · Paid {expDate}
                      {expNote ? ` (${expNote})` : ''}
                    </p>
                    <button
                      type="button"
                      disabled={savingExpense}
                      onClick={handleSaveExpense}
                      className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[18px] flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      <span>
                        {savingExpense ? 'Saving expense...' : 'Confirm & save expense'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Expense Categories & Recorded List */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {EXPENSE_CATEGORIES.map((cat) => (
                <div
                  key={cat}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/70"
                >
                  <p className="text-sm font-medium capitalize text-slate-600">
                    {cat}
                  </p>
                  <p className="text-[18px] font-bold font-mono tabular-nums text-[#163449]">
                    {formatKes(
                      report.profitAndExpenses.expensesByCategory[cat] || 0
                    )}
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-2.5 pt-2">
              <h4 className="text-[18px] font-bold text-[#163449]">
                Expense log for period (Corrections require a reason and dated
                reversal)
              </h4>
              {report.profitAndExpenses.expensesList.length === 0 ? (
                <p className="text-base text-slate-600">
                  No expenses recorded in this period.
                </p>
              ) : (
                report.profitAndExpenses.expensesList.map((ex) => (
                  <div
                    key={ex.id}
                    className="p-4 rounded-xl border border-slate-200 bg-white space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[18px] font-bold font-mono tabular-nums text-[#163449]">
                          {ex.reversesId ? '-' : ''}
                          {formatKes(ex.amountMinor)}
                        </span>
                        <span className="mx-2 text-slate-400">·</span>
                        <span className="text-base font-bold capitalize text-[#163449]">
                          {ex.category}
                        </span>
                        {ex.note && (
                          <>
                            <span className="mx-2 text-slate-400">·</span>
                            <span className="text-base text-slate-700">
                              {ex.note}
                            </span>
                          </>
                        )}
                      </div>
                      {!ex.reversesId && !ex.isReversed && (
                        <button
                          type="button"
                          onClick={() =>
                            setReversingExpenseId(
                              reversingExpenseId === ex.id ? null : ex.id
                            )
                          }
                          className="min-h-[44px] px-3 py-1.5 rounded-lg border border-red-300 text-red-800 text-sm font-semibold flex items-center gap-1.5"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Reverse with reason</span>
                        </button>
                      )}
                    </div>
                    <p className="text-sm text-slate-500">
                      Saved by {ex.staffName} · Paid{' '}
                      {formatNairobiDateOnly(ex.paidAt)}
                      {ex.reason ? ` · Reversal reason: ${ex.reason}` : ''}
                    </p>

                    {reversingExpenseId === ex.id && (
                      <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={revReason}
                          onChange={(e) => setRevReason(e.target.value)}
                          placeholder="Reason for reversing this expense"
                          className="flex-1 min-h-[48px] px-3 py-2 rounded-lg border border-slate-300 text-base"
                        />
                        <button
                          type="button"
                          disabled={savingExpense}
                          onClick={() => handleReverseExpense(ex.id)}
                          className="min-h-[48px] px-4 py-2 rounded-lg bg-red-700 text-white font-semibold text-base"
                        >
                          Save dated reversal
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
