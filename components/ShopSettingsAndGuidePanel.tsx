'use client';

import React, { useState } from 'react';
import {
  Plus,
  Save,
  Tag,
  CheckCircle2,
  AlertTriangle,
  Store,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';
import { formatKes, kesToMinor, type Language } from '../src/lib/laundry-utils.ts';
import {
  formatMpesaInstruction,
  type ShopSettingsData,
} from '../src/lib/shop-utils.ts';
import type { ShopRate } from './OrderIntakeWizard.tsx';

interface ShopSettingsAndGuidePanelProps {
  isOwner: boolean;
  lang: Language;
  rates: ShopRate[];
  shopSettings: ShopSettingsData;
  authHeaders: () => Record<string, string>;
  onSaveRate: (payload: {
    id?: string;
    label: string;
    unit: 'piece';
    priceMinor: number;
    active: boolean;
  }) => Promise<void>;
  onSaveShopSettings: (settings: ShopSettingsData) => Promise<void>;
}

export default function ShopSettingsAndGuidePanel({
  isOwner,
  lang,
  rates,
  shopSettings,
  authHeaders,
  onSaveRate,
  onSaveShopSettings,
}: ShopSettingsAndGuidePanelProps) {
  const isSw = lang === 'sw';

  // Section 1: Shop Branding & M-Pesa
  const [shopName, setShopName] = useState(shopSettings.shopName || 'Laundry Desk');
  const [location, setLocation] = useState(shopSettings.location || '');
  const [phone, setPhone] = useState(shopSettings.phone || '');
  const [mpesaType, setMpesaType] = useState<'till' | 'paybill' | 'send_money'>(
    shopSettings.mpesaType || 'till'
  );
  const [mpesaNumber, setMpesaNumber] = useState(shopSettings.mpesaNumber || '');
  const [mpesaAccount, setMpesaAccount] = useState(shopSettings.mpesaAccount || '');

  // Section 2: Clothing Prices (with Hide / Show)
  const [newLabel, setNewLabel] = useState('');
  const [newPriceKes, setNewPriceKes] = useState('');
  const [editingPrices, setEditingPrices] = useState<Record<string, string>>({});

  // Section 3: Change PINs
  const [pinRoleToChange, setPinRoleToChange] = useState<'staff' | 'owner'>('staff');
  const [newPinValue, setNewPinValue] = useState('');

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isOwner) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center max-w-xl mx-auto">
        <p className="text-[18px] font-bold text-[#163449]">
          Only the Owner can open Shop Settings &amp; Prices.
        </p>
      </div>
    );
  }

  const pieceRates = rates.filter((r) => r.unit !== 'kg');
  const activePieceRates = pieceRates.filter((r) => r.active);
  const hiddenPieceRates = pieceRates.filter((r) => !r.active);

  const mpesaPreview = formatMpesaInstruction(
    {
      id: 'default',
      shopName,
      location,
      phone,
      mpesaType,
      mpesaNumber,
      mpesaAccount,
    },
    'L-0045'
  );

  const handleSaveBranding = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!shopName.trim()) {
      setErrorMsg('Please enter your shop name.');
      return;
    }
    setBusy(true);
    try {
      await onSaveShopSettings({
        id: 'default',
        shopName: shopName.trim(),
        location: location.trim(),
        phone: phone.trim(),
        mpesaType,
        mpesaNumber: mpesaNumber.trim(),
        mpesaAccount: mpesaAccount.trim(),
      });
      setStatusMsg('Shop details & M-Pesa payment info saved!');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save shop details.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddRate = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const minor = kesToMinor(newPriceKes);
    if (!newLabel.trim() || minor <= 0) {
      setErrorMsg(
        isSw
          ? 'Andika jina la nguo na bei (zaidi ya KES 0).'
          : 'Enter the item name (e.g. Sweater) and price in KES.'
      );
      return;
    }
    setBusy(true);
    try {
      await onSaveRate({
        label: newLabel.trim(),
        unit: 'piece',
        priceMinor: minor,
        active: true,
      });
      setNewLabel('');
      setNewPriceKes('');
      setStatusMsg(`Added ${newLabel.trim()} at ${formatKes(minor)}.`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not add item.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateRate = async (rate: ShopRate, nextActive?: boolean) => {
    setErrorMsg('');
    setStatusMsg('');
    const rawStr = editingPrices[rate.id] ?? String(rate.priceMinor / 100);
    const minor = kesToMinor(rawStr);
    if (minor < 0) {
      setErrorMsg('Price cannot be negative.');
      return;
    }
    const activeVal = nextActive !== undefined ? nextActive : rate.active;
    setBusy(true);
    try {
      await onSaveRate({
        id: rate.id,
        label: rate.label,
        unit: 'piece',
        priceMinor: minor,
        active: activeVal,
      });
      if (nextActive === false) {
        setStatusMsg(`${rate.label} hidden from new orders.`);
      } else if (nextActive === true) {
        setStatusMsg(`${rate.label} is visible again for new orders.`);
      } else {
        setStatusMsg(`Saved ${rate.label} at ${formatKes(minor)}.`);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not update item.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePin = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!/^\d{4,6}$/.test(newPinValue)) {
      setErrorMsg('New PIN must be 4 to 6 numbers (e.g. 4820).');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/pin-auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({
          action: 'change_pins',
          targetRole: pinRoleToChange,
          newPin: newPinValue,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update PIN.');
      setNewPinValue('');
      setStatusMsg(data.message || 'PIN updated successfully!');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not update PIN.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 text-[18px] font-bold flex items-center gap-2.5"
        >
          <AlertTriangle className="w-6 h-6 text-red-700 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="p-4 rounded-xl bg-teal-50 border-2 border-[#007469] text-[#163449] text-[18px] font-bold flex items-center gap-2.5">
          <CheckCircle2 className="w-6 h-6 text-[#007469] shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. SHOP BRANDING & M-PESA TILL / PAYBILL */}
      <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Store className="w-6 h-6 text-[#007469]" />
          <div>
            <h2 className="text-[24px] font-bold text-[#163449]">
              {isSw
                ? 'Jina la Duka na M-Pesa (Kwenye Risiti na WhatsApp)'
                : 'Shop Name & M-Pesa Details'}
            </h2>
            <p className="text-base text-slate-600">
              Printed automatically on customer paper receipts and WhatsApp messages.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-sm font-bold text-[#163449] mb-1">
              Shop Name
            </label>
            <input
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="e.g. Mama Wanjiku Fresh Laundry"
              className="w-full min-h-[50px] px-4 py-2 rounded-xl border-2 border-slate-300 text-[18px] text-[#163449]"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-[#163449] mb-1">
              Shop Location / Area
            </label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Kilimani, Next to Quickmart"
              className="w-full min-h-[50px] px-4 py-2 rounded-xl border border-slate-300 text-base text-[#163449]"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-[#163449] mb-1">
              Shop Phone Number
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 0712 345 678"
              className="w-full min-h-[50px] px-4 py-2 rounded-xl border border-slate-300 font-mono text-base text-[#163449]"
            />
          </div>
        </div>

        {/* M-Pesa Payment Configuration */}
        <div className="pt-4 border-t border-slate-200 space-y-4">
          <p className="text-base font-bold text-[#163449]">
            How customers pay you via M-Pesa:
          </p>
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                ['till', 'Buy Goods Till'],
                ['paybill', 'Paybill'],
                ['send_money', 'Send Money'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setMpesaType(val)}
                className={`min-h-[48px] px-3 py-2 rounded-xl border-2 font-bold text-sm sm:text-base ${
                  mpesaType === val
                    ? 'border-[#007469] bg-[#007469] text-white'
                    : 'border-slate-300 bg-white text-[#163449]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-bold text-[#163449] mb-1">
                {mpesaType === 'till'
                  ? 'Till Number'
                  : mpesaType === 'paybill'
                  ? 'Paybill Business Number'
                  : 'M-Pesa Phone Number'}
              </label>
              <input
                type="text"
                value={mpesaNumber}
                onChange={(e) => setMpesaNumber(e.target.value)}
                placeholder={
                  mpesaType === 'till'
                    ? 'e.g. 543210'
                    : mpesaType === 'paybill'
                    ? 'e.g. 247247'
                    : 'e.g. 0712 345 678'
                }
                className="w-full min-h-[50px] px-4 py-2 rounded-xl border-2 border-slate-300 font-mono text-[18px] text-[#163449]"
              />
            </div>

            {mpesaType === 'paybill' && (
              <div>
                <label className="block text-sm font-bold text-[#163449] mb-1">
                  Account Number / Name (optional)
                </label>
                <input
                  type="text"
                  value={mpesaAccount}
                  onChange={(e) => setMpesaAccount(e.target.value)}
                  placeholder="Leave blank to use Ticket No"
                  className="w-full min-h-[50px] px-4 py-2 rounded-xl border border-slate-300 text-base text-[#163449]"
                />
              </div>
            )}
          </div>

          {mpesaPreview && (
            <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 text-sm text-[#163449]">
              <span className="font-bold">Receipt &amp; WhatsApp preview: </span>
              <span className="font-mono">{mpesaPreview}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleSaveBranding}
          className="w-full sm:w-auto min-h-[52px] px-6 py-2.5 rounded-xl bg-[#007469] text-white font-bold text-[18px] flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50"
        >
          <Save className="w-5 h-5" />
          <span>{busy ? 'Saving...' : 'Save Shop Details'}</span>
        </button>
      </div>

      {/* 2. CLOTHING PRICES WITH HIDE / SHOW TOGGLE */}
      <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Tag className="w-6 h-6 text-[#007469]" />
          <div>
            <h2 className="text-[24px] font-bold text-[#163449]">
              {isSw ? 'Bei za Kila Nguo' : 'Clothing Prices'}
            </h2>
            <p className="text-base text-slate-600">
              Change prices, hide items you don&apos;t wash, or add new items. Past
              receipts keep their original price.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {activePieceRates.map((r) => (
            <div
              key={r.id}
              className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div>
                <p className="text-[20px] font-bold text-[#163449]">{r.label}</p>
                <p className="text-sm text-slate-600 font-mono">
                  Current: {formatKes(r.priceMinor)} each
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-slate-600">KES</span>
                <input
                  type="number"
                  inputMode="numeric"
                  value={editingPrices[r.id] ?? String(r.priceMinor / 100)}
                  onChange={(e) =>
                    setEditingPrices((prev) => ({
                      ...prev,
                      [r.id]: e.target.value,
                    }))
                  }
                  className="w-24 min-h-[48px] px-3 py-1.5 rounded-xl border-2 border-slate-300 font-mono text-[18px] font-bold text-[#163449]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUpdateRate(r)}
                  className="min-h-[48px] px-4 py-2 rounded-xl bg-[#007469] text-white font-bold text-base flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUpdateRate(r, false)}
                  className="min-h-[48px] px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm flex items-center gap-1.5 hover:bg-slate-50"
                  title="Hide from New Order screen"
                >
                  <EyeOff className="w-4 h-4" />
                  <span>Hide</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Hidden Items Section */}
        {hiddenPieceRates.length > 0 && (
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <p className="text-sm font-bold text-slate-500">
              Hidden Items (Not shown on New Order screen):
            </p>
            <div className="space-y-2">
              {hiddenPieceRates.map((r) => (
                <div
                  key={r.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-base font-bold text-slate-600 line-through">
                      {r.label}
                    </p>
                    <p className="text-xs font-mono text-slate-500">
                      {formatKes(r.priceMinor)} each
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleUpdateRate(r, true)}
                    className="min-h-[44px] px-4 py-1.5 rounded-xl border-2 border-[#007469] text-[#007469] bg-white font-bold text-sm flex items-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Show Again</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Add New Clothing Item */}
        <div className="pt-5 border-t border-slate-200 space-y-3">
          <h3 className="text-[19px] font-bold text-[#163449]">
            {isSw ? 'Ongeza Aina Mpya ya Nguo' : 'Add New Clothing Item'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Item name (e.g. Curtain)"
              className="sm:col-span-2 min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 text-[18px]"
            />
            <input
              type="number"
              inputMode="numeric"
              value={newPriceKes}
              onChange={(e) => setNewPriceKes(e.target.value)}
              placeholder="Price (KES)"
              className="min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 font-mono text-[18px]"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleAddRate}
            className="min-h-[52px] px-6 py-2.5 rounded-xl bg-[#163449] text-white font-bold text-[18px] flex items-center gap-2"
          >
            <Plus className="w-5 h-5" />
            <span>{isSw ? 'Ongeza Nguo' : 'Add Clothing Item'}</span>
          </button>
        </div>
      </div>

      {/* 3. SHOP PIN SECURITY */}
      <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Lock className="w-6 h-6 text-[#163449]" />
          <div>
            <h2 className="text-[22px] font-bold text-[#163449]">
              Change Shop PINs
            </h2>
            <p className="text-base text-slate-600">
              Update the Staff PIN anytime (for example when staff changes) or update
              your private Owner PIN.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 max-w-sm">
          <button
            type="button"
            onClick={() => setPinRoleToChange('staff')}
            className={`min-h-[48px] rounded-xl border-2 font-bold text-base ${
              pinRoleToChange === 'staff'
                ? 'border-[#007469] bg-[#007469] text-white'
                : 'border-slate-300 text-[#163449]'
            }`}
          >
            Change Staff PIN
          </button>
          <button
            type="button"
            onClick={() => setPinRoleToChange('owner')}
            className={`min-h-[48px] rounded-xl border-2 font-bold text-base ${
              pinRoleToChange === 'owner'
                ? 'border-[#163449] bg-[#163449] text-white'
                : 'border-slate-300 text-[#163449]'
            }`}
          >
            Change Owner PIN
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={newPinValue}
            onChange={(e) => setNewPinValue(e.target.value.replace(/\D/g, ''))}
            placeholder={
              pinRoleToChange === 'owner'
                ? 'New Owner PIN (4–6 digits)'
                : 'New Staff PIN (4–6 digits)'
            }
            className="flex-1 min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 font-mono text-[20px] tracking-widest"
          />
          <button
            type="button"
            disabled={busy || newPinValue.length < 4}
            onClick={handleChangePin}
            className="min-h-[52px] px-6 py-2.5 rounded-xl bg-[#163449] text-white font-bold text-base disabled:opacity-40"
          >
            Update PIN
          </button>
        </div>
      </div>
    </div>
  );
}
