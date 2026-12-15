'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Banknote,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Calendar,
} from 'lucide-react';
import {
  formatKes,
  formatNairobiDateTime,
  kesToMinor,
  type Language,
} from '../src/lib/laundry-utils.ts';

interface TodaySummary {
  businessDate: string;
  expectedCashMinor: number;
  expectedMpesaMinor: number;
  cashExpensesMinor: number;
  netExpectedCashInDrawerMinor: number;
  cashPaymentCount: number;
  mpesaPaymentCount: number;
}

interface DayClosingRecord {
  id: string;
  businessDate: string;
  expectedCashMinor: number;
  expectedMpesaMinor: number;
  cashExpensesMinor: number;
  countedCashMinor: number;
  varianceMinor: number;
  staffNote: string | null;
  submittedByName: string;
  submittedAt: string;
  verifiedByName: string | null;
  verifiedAt: string | null;
  ownerNote: string | null;
  status: 'submitted' | 'verified';
}

interface DayClosingPanelProps {
  isOwner: boolean;
  lang: Language;
  authHeaders: () => Record<string, string>;
  onAuthExpired: () => void;
}

export default function DayClosingPanel({
  isOwner,
  lang,
  authHeaders,
  onAuthExpired,
}: DayClosingPanelProps) {
  const isSw = lang === 'sw';
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [todayClosing, setTodayClosing] = useState<DayClosingRecord | null>(null);
  const [history, setHistory] = useState<DayClosingRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [countedCashKes, setCountedCashKes] = useState('');
  const [staffNote, setStaffNote] = useState('');
  const [ownerNote, setOwnerNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadDayClosing = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/day-closing', {
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAuthExpired();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load daily close.');
      }
      setSummary(data.todaySummary);
      setTodayClosing(data.todayClosing);
      setHistory(data.history || []);
      if (data.todayClosing) {
        setCountedCashKes(String(data.todayClosing.countedCashMinor / 100));
        setStaffNote(data.todayClosing.staffNote || '');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not load daily close.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onAuthExpired]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadDayClosing();
    });
    return () => {
      active = false;
    };
  }, [loadDayClosing]);

  const handleSubmitCount = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (countedCashKes.trim() === '') {
      setErrorMsg(
        isSw
          ? 'Andika pesa taslimu uliyohesabu kwenye droo.'
          : 'Enter the physical cash you counted in the drawer.'
      );
      return;
    }
    const countedMinor = kesToMinor(countedCashKes);
    if (countedMinor < 0) {
      setErrorMsg('Counted cash cannot be negative.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/day-closing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({
          action: 'submit_closing',
          countedCashMinor: countedMinor,
          staffNote: staffNote.trim() || undefined,
        }),
      });
      if (res.status === 401) {
        onAuthExpired();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save cash count.');
      setSummary(data.todaySummary);
      setTodayClosing(data.todayClosing);
      setHistory(data.history || []);
      setSuccessMsg(
        isOwner
          ? 'Today’s cash handover saved and verified.'
          : 'Today’s cash count submitted! Owner can now verify it.'
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save cash count.');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerVerify = async (closingId: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const res = await fetch('/api/day-closing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({
          action: 'verify_closing',
          closingId,
          ownerNote: ownerNote.trim() || undefined,
        }),
      });
      if (res.status === 401) {
        onAuthExpired();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not verify handover.');
      setSummary(data.todaySummary);
      setTodayClosing(data.todayClosing);
      setHistory(data.history || []);
      setOwnerNote('');
      setSuccessMsg('Daily cash handover verified by Owner!');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not verify handover.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-600 text-lg">
        Loading today&apos;s cash &amp; M-Pesa totals...
      </div>
    );
  }

  const expectedDrawerMinor = summary?.netExpectedCashInDrawerMinor || 0;
  const typedCountMinor =
    countedCashKes.trim() === '' ? null : kesToMinor(countedCashKes);
  const liveVarianceMinor =
    typedCountMinor !== null ? typedCountMinor - expectedDrawerMinor : null;
  const totalTodayMinor =
    (summary?.expectedCashMinor || 0) + (summary?.expectedMpesaMinor || 0);

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[26px] font-bold text-[#163449]">
            {isSw ? 'Funga Siku (Hesabu ya Pesa)' : 'Close Day — Cash & M-Pesa Handover'}
          </h2>
          <p className="text-base text-slate-600 flex items-center gap-1.5 mt-0.5">
            <Calendar className="w-4 h-4 text-[#007469]" />
            <span>Business Date (Nairobi): {summary?.businessDate}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={loadDayClosing}
          className="min-h-[46px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white text-[#163449] font-bold text-base hover:bg-slate-50"
        >
          Refresh Totals
        </button>
      </div>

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

      {/* 3 Big Expected Totals Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 space-y-1">
          <p className="text-sm font-bold text-slate-600 flex items-center gap-1.5">
            <Banknote className="w-4 h-4 text-[#007469]" />
            <span>Expected Cash in Drawer</span>
          </p>
          <p className="text-[28px] font-bold font-mono text-[#163449] tabular-nums">
            {formatKes(expectedDrawerMinor)}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            Cash collected: {formatKes(summary?.expectedCashMinor || 0)}
            {(summary?.cashExpensesMinor || 0) > 0
              ? ` − Expenses: ${formatKes(summary?.cashExpensesMinor || 0)}`
              : ''}
          </p>
        </div>

        <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 space-y-1">
          <p className="text-sm font-bold text-slate-600 flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-[#007469]" />
            <span>M-Pesa Received Today</span>
          </p>
          <p className="text-[28px] font-bold font-mono text-[#007469] tabular-nums">
            {formatKes(summary?.expectedMpesaMinor || 0)}
          </p>
          <p className="text-xs text-slate-500">
            {summary?.mpesaPaymentCount || 0} M-Pesa payment
            {summary?.mpesaPaymentCount === 1 ? '' : 's'} today
          </p>
        </div>

        <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 space-y-1">
          <p className="text-sm font-bold text-slate-600">
            Total Collected Today
          </p>
          <p className="text-[28px] font-bold font-mono text-[#163449] tabular-nums">
            {formatKes(totalTodayMinor)}
          </p>
          <p className="text-xs text-slate-500">Cash + M-Pesa combined</p>
        </div>
      </div>

      {/* Staff Cash Count & Handover Form */}
      <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-[22px] font-bold text-[#163449]">
              {isSw
                ? 'Hatua ya 1: Hesabu Pesa Taslimu Kwenye Droo'
                : 'Step 1: Count Physical Cash in Drawer'}
            </h3>
            <p className="text-base text-slate-600">
              Count all notes and coins in the cash box and enter the exact total below.
            </p>
          </div>
          {todayClosing && (
            <span
              className={`text-sm font-bold ${
                todayClosing.status === 'verified'
                  ? 'text-[#007469]'
                  : 'text-amber-700'
              }`}
            >
              {todayClosing.status === 'verified'
                ? 'Verified by Owner'
                : 'Submitted — Waiting Owner Check'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-base font-bold text-[#163449] mb-1.5">
              Cash Counted in Drawer (KES)
            </label>
            <input
              type="number"
              inputMode="decimal"
              disabled={!isOwner && todayClosing?.status === 'verified'}
              value={countedCashKes}
              onChange={(e) => setCountedCashKes(e.target.value)}
              placeholder={String(expectedDrawerMinor / 100)}
              className="w-full min-h-[56px] px-4 py-2 rounded-xl border-2 border-slate-300 font-mono text-[24px] font-bold text-[#163449] disabled:bg-slate-100"
            />
          </div>

          <div>
            <label className="block text-base font-bold text-[#163449] mb-1.5">
              Short Note (Optional)
            </label>
            <input
              type="text"
              disabled={!isOwner && todayClosing?.status === 'verified'}
              value={staffNote}
              onChange={(e) => setStaffNote(e.target.value)}
              placeholder="e.g. All cash handed to Owner"
              className="w-full min-h-[56px] px-4 py-2 rounded-xl border-2 border-slate-300 text-[18px] text-[#163449] disabled:bg-slate-100"
            />
          </div>
        </div>

        {/* Live Cash Match / Short / Extra Indicator */}
        {liveVarianceMinor !== null && (
          <div
            className={`p-4 rounded-xl border-2 flex flex-wrap items-center justify-between gap-2 ${
              liveVarianceMinor === 0
                ? 'bg-teal-50 border-[#007469] text-[#163449]'
                : liveVarianceMinor < 0
                ? 'bg-red-50 border-red-400 text-red-900'
                : 'bg-amber-50 border-amber-400 text-[#163449]'
            }`}
          >
            <span className="text-[18px] font-bold">
              {liveVarianceMinor === 0
                ? 'Cash matches expected drawer total!'
                : liveVarianceMinor < 0
                ? `Cash is SHORT by ${formatKes(Math.abs(liveVarianceMinor))}`
                : `Cash has EXTRA ${formatKes(liveVarianceMinor)}`}
            </span>
            <span className="font-mono font-bold text-base tabular-nums">
              Expected {formatKes(expectedDrawerMinor)} · Counted{' '}
              {formatKes(typedCountMinor || 0)}
            </span>
          </div>
        )}

        {(!todayClosing || todayClosing.status !== 'verified' || isOwner) && (
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmitCount}
            className="w-full min-h-[56px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] hover:opacity-95 disabled:opacity-50"
          >
            {busy
              ? 'Saving...'
              : todayClosing
              ? 'Update Today’s Cash Count'
              : 'Save & Submit Today’s Cash Count'}
          </button>
        )}
      </div>

      {/* Step 2: Owner Sign-Off Box (shown to Owner when Staff submitted today) */}
      {isOwner && todayClosing && todayClosing.status === 'submitted' && (
        <div className="bg-amber-50 border-2 border-amber-500 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-[#163449]" />
            <h3 className="text-[22px] font-bold text-[#163449]">
              Owner Verification Needed
            </h3>
          </div>
          <p className="text-base text-[#163449]">
            <span className="font-bold">{todayClosing.submittedByName}</span>{' '}
            counted{' '}
            <span className="font-mono font-bold">
              {formatKes(todayClosing.countedCashMinor)}
            </span>{' '}
            cash (Expected:{' '}
            <span className="font-mono font-bold">
              {formatKes(
                Math.max(
                  0,
                  todayClosing.expectedCashMinor - todayClosing.cashExpensesMinor
                )
              )}
            </span>
            ). Confirm after checking your physical cash &amp; M-Pesa statement.
          </p>
          <input
            type="text"
            value={ownerNote}
            onChange={(e) => setOwnerNote(e.target.value)}
            placeholder="Owner note (optional, e.g. Received cash & checked M-Pesa)"
            className="w-full min-h-[50px] px-4 py-2 rounded-xl border border-amber-400 bg-white text-base"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => handleOwnerVerify(todayClosing.id)}
            className="w-full min-h-[56px] px-5 py-3 rounded-xl bg-[#163449] text-white font-bold text-[20px] flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-6 h-6" />
            <span>{busy ? 'Verifying...' : 'Owner: Verify & Approve Handover'}</span>
          </button>
        </div>
      )}

      {/* Recent Closing History */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <h3 className="text-[20px] font-bold text-[#163449]">
          Recent Day Closings (Last 14 Days)
        </h3>
        {history.length === 0 ? (
          <p className="text-base text-slate-600">
            No daily closings saved yet. Submit today&apos;s cash count above at closing
            time.
          </p>
        ) : (
          <div className="space-y-3">
            {history.map((h) => {
              const netExp = Math.max(0, h.expectedCashMinor - h.cashExpensesMinor);
              return (
                <div
                  key={h.id}
                  className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[18px] font-bold font-mono text-[#163449]">
                        {h.businessDate}
                      </span>
                      <span
                        className={`text-sm font-bold ${
                          h.status === 'verified'
                            ? 'text-[#007469]'
                            : 'text-amber-700'
                        }`}
                      >
                        ·{' '}
                        {h.status === 'verified'
                          ? `Verified (${h.verifiedByName || 'Owner'})`
                          : 'Waiting Owner'}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 font-mono tabular-nums">
                      Expected Cash: {formatKes(netExp)} · Counted:{' '}
                      {formatKes(h.countedCashMinor)} · M-Pesa:{' '}
                      {formatKes(h.expectedMpesaMinor)}
                    </p>
                    {(h.staffNote || h.ownerNote) && (
                      <p className="text-sm text-slate-600">
                        {h.staffNote ? `Staff: ${h.staffNote}` : ''}
                        {h.staffNote && h.ownerNote ? ' · ' : ''}
                        {h.ownerNote ? `Owner: ${h.ownerNote}` : ''}
                      </p>
                    )}
                    <p className="text-xs text-slate-400">
                      Submitted by {h.submittedByName} at{' '}
                      {formatNairobiDateTime(h.submittedAt)}
                    </p>
                  </div>

                  <div className="sm:text-right space-y-2">
                    <p
                      className={`text-base font-bold font-mono tabular-nums ${
                        h.varianceMinor === 0
                          ? 'text-[#007469]'
                          : h.varianceMinor < 0
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {h.varianceMinor === 0
                        ? 'Exact Match'
                        : h.varianceMinor < 0
                        ? `Short ${formatKes(Math.abs(h.varianceMinor))}`
                        : `Extra +${formatKes(h.varianceMinor)}`}
                    </p>
                    {isOwner && h.status === 'submitted' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleOwnerVerify(h.id)}
                        className="min-h-[42px] px-4 py-1.5 rounded-lg bg-[#163449] text-white font-bold text-sm"
                      >
                        Verify
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
