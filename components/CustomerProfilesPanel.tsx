'use client';

import React, { useState, useMemo } from 'react';
import {
  Search,
  UserPlus,
  Phone,
  PlusCircle,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Edit3,
  ShoppingBag,
} from 'lucide-react';
import {
  formatKes,
  formatNairobiDateTime,
  normalizeKenyanPhone,
  type Language,
} from '../src/lib/laundry-utils.ts';
import type { CustomerSummary } from './OrderIntakeWizard.tsx';

interface CustomerProfilesPanelProps {
  lang: Language;
  customers: CustomerSummary[];
  onStartOrderForCustomer: (customer: CustomerSummary) => void;
  onOpenOrderDetail: (orderId: string) => void;
  onSaveCustomer: (payload: {
    id?: string;
    name: string;
    phone: string;
    whatsappAllowed: boolean;
  }) => Promise<void>;
}

export default function CustomerProfilesPanel({
  lang,
  customers,
  onStartOrderForCustomer,
  onOpenOrderDetail,
  onSaveCustomer,
}: CustomerProfilesPanelProps) {
  const isSw = lang === 'sw';
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);

  // Add / Edit Customer Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formWhatsapp, setFormWhatsapp] = useState(true);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phoneNormalized.toLowerCase().includes(q) ||
        c.phoneNormalized.replace('+254', '0').includes(q)
      );
    });
    // Sort returning customers with unpaid balances first, then by most recent visits
    return list.sort((a, b) => {
      if (b.totalUnpaidMinor !== a.totalUnpaidMinor) {
        return b.totalUnpaidMinor - a.totalUnpaidMinor;
      }
      return b.orders.length - a.orders.length;
    });
  }, [customers, search]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const openNewForm = () => {
    setEditingId(undefined);
    setFormName('');
    setFormPhone('');
    setFormWhatsapp(true);
    setFormError('');
    setShowForm(true);
  };

  const openEditForm = (cust: CustomerSummary) => {
    setEditingId(cust.id);
    setFormName(cust.name);
    setFormPhone(cust.phoneNormalized);
    setFormWhatsapp(cust.whatsappAllowed);
    setFormError('');
    setShowForm(true);
  };

  const handleSubmitForm = async () => {
    setFormError('');
    if (!formName.trim()) {
      setFormError(isSw ? 'Weka jina la mteja.' : 'Please type the customer name.');
      return;
    }
    const norm = normalizeKenyanPhone(formPhone);
    if (!norm || norm.length < 10) {
      setFormError(
        isSw
          ? 'Weka nambari sahihi ya simu (mfano 0712 345 678).'
          : 'Please type a valid phone number (e.g. 0712 345 678).'
      );
      return;
    }

    setSaving(true);
    try {
      await onSaveCustomer({
        id: editingId,
        name: formName.trim(),
        phone: norm,
        whatsappAllowed: formWhatsapp,
      });
      setShowForm(false);
    } catch (err: any) {
      setFormError(err.message || 'Could not save customer.');
    } finally {
      setSaving(false);
    }
  };

  // DETAIL VIEW: ONE CUSTOMER PROFILE
  if (selectedCustomer) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <button
          type="button"
          onClick={() => setSelectedCustomerId(null)}
          className="min-h-[48px] px-4 py-2 rounded-xl border-2 border-[#163449] text-[#163449] font-bold text-base flex items-center gap-2 hover:bg-slate-50"
        >
          <ArrowLeft className="w-5 h-5" />
          <span>{isSw ? 'Rudi kwa wateja wote' : 'Back to all customers'}</span>
        </button>

        {/* Customer Profile Card */}
        <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#007469]">
                {isSw ? 'Wasifu wa Mteja' : 'Customer Profile'}
              </p>
              <h2 className="text-[28px] font-bold text-[#163449] leading-tight mt-0.5">
                {selectedCustomer.name}
              </h2>
              <p className="text-[18px] font-mono text-slate-700 mt-1 flex items-center gap-2">
                <Phone className="w-5 h-5 text-[#007469]" />
                <span>{selectedCustomer.phoneNormalized}</span>
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => openEditForm(selectedCustomer)}
                className="min-h-[52px] px-4 py-2.5 rounded-xl border-2 border-slate-300 text-[#163449] font-semibold text-base flex items-center gap-2 hover:bg-slate-50"
              >
                <Edit3 className="w-5 h-5" />
                <span>{isSw ? 'Hariri' : 'Edit info'}</span>
              </button>
              <button
                type="button"
                onClick={() => onStartOrderForCustomer(selectedCustomer)}
                className="min-h-[52px] px-5 py-2.5 rounded-xl bg-[#007469] text-white font-bold text-[18px] flex items-center gap-2 hover:opacity-95"
              >
                <PlusCircle className="w-5 h-5" />
                <span>
                  {isSw ? 'Chukua Nguo Mpya' : 'New Order for Customer'}
                </span>
              </button>
            </div>
          </div>

          {/* 3 Simple Summary Numbers */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-sm font-semibold text-slate-600">
                {isSw ? 'Jumla ya Maagizo' : 'Total Visits'}
              </p>
              <p className="text-[26px] font-bold font-mono tabular-nums text-[#163449]">
                {selectedCustomer.orders.length}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-sm font-semibold text-slate-600">
                {isSw ? 'Jumla Alizolipa' : 'Total Paid'}
              </p>
              <p className="text-[26px] font-bold font-mono tabular-nums text-[#007469]">
                {formatKes(selectedCustomer.lifetimeNetPaidMinor)}
              </p>
            </div>

            <div
              className={`p-4 rounded-xl border-2 ${
                selectedCustomer.totalUnpaidMinor > 0
                  ? 'bg-amber-50 border-amber-500'
                  : 'bg-teal-50/60 border-[#007469]/40'
              }`}
            >
              <p className="text-sm font-semibold text-[#163449]">
                {isSw ? 'Salio Linalodaiwa' : 'Balance Left to Pay'}
              </p>
              <p
                className={`text-[26px] font-bold font-mono tabular-nums ${
                  selectedCustomer.totalUnpaidMinor > 0
                    ? 'text-red-700'
                    : 'text-[#007469]'
                }`}
              >
                {formatKes(selectedCustomer.totalUnpaidMinor)}
              </p>
            </div>
          </div>
        </div>

        {/* Edit Form inline if toggled */}
        {showForm && (
          <div className="bg-white border-2 border-[#007469] rounded-2xl p-5 space-y-4">
            <h3 className="text-[20px] font-bold text-[#163449]">
              {isSw ? 'Badilisha maelezo ya mteja' : 'Update customer details'}
            </h3>
            {formError && (
              <p className="p-3 rounded-xl bg-red-50 text-red-800 font-semibold text-base">
                {formError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-base font-bold text-[#163449] mb-1">
                  {isSw ? 'Jina la Mteja' : 'Customer Name'}
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 text-[18px]"
                />
              </div>
              <div>
                <label className="block text-base font-bold text-[#163449] mb-1">
                  {isSw ? 'Nambari ya Simu' : 'Phone Number'}
                </label>
                <input
                  type="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 font-mono text-[18px]"
                />
              </div>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={handleSubmitForm}
                className="min-h-[52px] px-6 py-2.5 rounded-xl bg-[#007469] text-white font-bold text-[18px]"
              >
                {saving ? 'Saving...' : isSw ? 'Hifadhi' : 'Save Changes'}
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[52px] px-5 py-2.5 rounded-xl border-2 border-slate-300 text-[#163449] font-semibold text-base"
              >
                {isSw ? 'Ghairi' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {/* Order History List */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-[22px] font-bold text-[#163449] flex items-center gap-2">
            <ShoppingBag className="w-6 h-6 text-[#007469]" />
            <span>
              {isSw
                ? `Maagizo ya ${selectedCustomer.name} (${selectedCustomer.orders.length})`
                : `Orders for ${selectedCustomer.name} (${selectedCustomer.orders.length})`}
            </span>
          </h3>

          {selectedCustomer.orders.length === 0 ? (
            <p className="text-[18px] text-slate-600">
              {isSw
                ? 'Huyu mteja hana agizo lolote bado.'
                : 'No laundry orders recorded for this customer yet.'}
            </p>
          ) : (
            <div className="space-y-3">
              {selectedCustomer.orders.map((ord) => {
                const hasBalance = (ord.balanceMinor || 0) > 0;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => onOpenOrderDetail(ord.id)}
                    className="w-full p-4 rounded-xl border-2 border-slate-200 hover:border-[#007469] text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                  >
                    <div className="space-y-1">
                      <p className="text-[20px] font-bold text-[#163449]">
                        <span className="font-mono">{ord.ticketNo}</span> ·{' '}
                        {ord.status}
                      </p>
                      <p className="text-base text-slate-700">
                        {ord.lines
                          .map((l) => `${Math.round(l.quantity)} × ${l.label}`)
                          .join(', ')}
                      </p>
                      <p className="text-sm text-slate-500">
                        {formatNairobiDateTime(ord.createdAt)}
                      </p>
                    </div>
                    <div className="sm:text-right shrink-0">
                      <p className="text-[18px] font-bold font-mono tabular-nums text-[#163449]">
                        Total: {formatKes(ord.totalMinor || 0)}
                      </p>
                      <p
                        className={`text-[18px] font-bold font-mono tabular-nums ${
                          hasBalance ? 'text-red-700' : 'text-[#007469]'
                        }`}
                      >
                        {hasBalance
                          ? `Balance: ${formatKes(ord.balanceMinor || 0)}`
                          : 'Paid in full'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // DIRECTORY VIEW: ALL CUSTOMERS
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[24px] font-bold text-[#163449]">
              {isSw ? 'Wateja Wetu' : 'Customer Profiles'} ({customers.length})
            </h2>
            <p className="text-[17px] text-slate-600">
              {isSw
                ? 'Kila mteja ana wasifu wake. Bofya jina kuona historia na salio lake.'
                : 'Every returning customer has their own profile with past visits and balance.'}
            </p>
          </div>
          <button
            type="button"
            onClick={openNewForm}
            className="min-h-[54px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[18px] flex items-center justify-center gap-2 shrink-0 hover:opacity-95"
          >
            <UserPlus className="w-5 h-5" />
            <span>{isSw ? 'Ongeza Mteja Mpya' : 'Add New Customer'}</span>
          </button>
        </div>

        {/* Search Customers */}
        <div className="relative">
          <Search className="w-6 h-6 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isSw
                ? 'Tafuta mteja kwa jina au nambari ya simu...'
                : 'Search customer by name or phone number...'
            }
            className="w-full min-h-[54px] pl-12 pr-4 py-3 rounded-xl border-2 border-slate-300 text-[18px] text-[#163449] focus:outline-none focus:border-[#007469]"
          />
        </div>
      </div>

      {/* Add New Customer Form */}
      {showForm && (
        <div className="bg-white border-2 border-[#007469] rounded-2xl p-6 space-y-4 max-w-2xl">
          <h3 className="text-[22px] font-bold text-[#163449]">
            {isSw ? 'Fungua Wasifu wa Mteja Mpya' : 'Create New Customer Profile'}
          </h3>
          {formError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-300 text-red-900 font-semibold text-base flex items-center gap-2"
            >
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-base font-bold text-[#163449] mb-1">
                {isSw ? 'Jina Kamili' : 'Full Name'}
              </label>
              <input
                type="text"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Mary Wanjiru"
                className="w-full min-h-[54px] px-4 py-2.5 rounded-xl border-2 border-slate-300 text-[18px]"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-[#163449] mb-1">
                {isSw ? 'Nambari ya Simu' : 'Phone Number'}
              </label>
              <input
                type="tel"
                inputMode="tel"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="e.g. 0712 345 678"
                className="w-full min-h-[54px] px-4 py-2.5 rounded-xl border-2 border-slate-300 font-mono text-[18px]"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={handleSubmitForm}
              className="min-h-[54px] px-6 py-3 rounded-xl bg-[#007469] text-white font-bold text-[18px]"
            >
              {saving ? 'Saving...' : isSw ? 'Hifadhi Mteja' : 'Save Customer'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[54px] px-5 py-3 rounded-xl border-2 border-slate-300 text-[#163449] font-semibold text-[18px]"
            >
              {isSw ? 'Ghairi' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* Customer Cards Grid */}
      {filteredCustomers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-[18px] text-slate-600">
          {isSw
            ? 'Hakuna mteja anayelingana na utafutaji wako.'
            : 'No customers match your search.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCustomers.map((cust) => {
            const owes = cust.totalUnpaidMinor > 0;
            return (
              <div
                key={cust.id}
                className="bg-white border-2 border-slate-200 hover:border-[#007469] rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[22px] font-bold text-[#163449]">
                      {cust.name}
                    </h3>
                    <p className="text-base font-mono text-slate-600 mt-0.5">
                      {cust.phoneNormalized} · {cust.orders.length}{' '}
                      {cust.orders.length === 1 ? 'visit' : 'visits'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {owes ? (
                      <p className="text-[18px] font-bold font-mono tabular-nums text-red-700">
                        {formatKes(cust.totalUnpaidMinor)} left
                      </p>
                    ) : (
                      <p className="text-base font-bold text-[#007469] flex items-center gap-1">
                        <CheckCircle2 className="w-5 h-5" />
                        <span>All paid</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex gap-2.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => onStartOrderForCustomer(cust)}
                    className="flex-1 min-h-[50px] px-4 py-2 rounded-xl bg-[#007469] text-white font-bold text-base flex items-center justify-center gap-1.5"
                  >
                    <PlusCircle className="w-5 h-5" />
                    <span>{isSw ? 'Agizo Jipya' : 'New Order'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId(cust.id)}
                    className="flex-1 min-h-[50px] px-4 py-2 rounded-xl border-2 border-[#163449] text-[#163449] font-bold text-base hover:bg-slate-50"
                  >
                    {isSw ? 'Fungua Wasifu' : 'View Profile'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
