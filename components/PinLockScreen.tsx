'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  ShieldCheck,
  User,
  Delete,
  AlertTriangle,
  CheckCircle2,
  X,
} from 'lucide-react';

export interface AuthenticatedSession {
  token: string;
  role: 'staff' | 'owner';
  displayName: string;
  preferredLang: 'en' | 'sw';
}

interface PinLockScreenProps {
  shopName: string;
  pinsConfigured: boolean;
  isModal?: boolean;
  initialRole?: 'staff' | 'owner';
  onAuthenticated: (session: AuthenticatedSession) => void;
  onCancel?: () => void;
}

export default function PinLockScreen({
  shopName,
  pinsConfigured,
  isModal = false,
  initialRole = 'staff',
  onAuthenticated,
  onCancel,
}: PinLockScreenProps) {
  // First-time setup state
  const [ownerPin, setOwnerPin] = useState('');
  const [confirmOwnerPin, setConfirmOwnerPin] = useState('');
  const [staffPin, setStaffPin] = useState('');
  const [confirmStaffPin, setConfirmStaffPin] = useState('');

  // Login keypad state
  const [selectedRole, setSelectedRole] = useState<'staff' | 'owner'>(initialRole);
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const handleLogin = useCallback(
    async (pinToUse: string) => {
      setErrorMsg('');
      if (pinToUse.length < 4) {
        setErrorMsg('Enter your 4-digit PIN.');
        return;
      }
      setBusy(true);
      try {
        const res = await fetch('/api/pin-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'login',
            role: selectedRole,
            pin: pinToUse,
          }),
        });
        const text = await res.text();
        let data: any = {};
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          throw new Error(
            'The shop server is restarting. Please wait a second and tap again.'
          );
        }
        if (!res.ok) {
          setPin('');
          throw new Error(data.error || 'Wrong PIN.');
        }
        onAuthenticated({
          token: data.token,
          role: data.user.role === 'owner' ? 'owner' : 'staff',
          displayName: data.user.displayName,
          preferredLang: data.user.preferredLang === 'sw' ? 'sw' : 'en',
        });
      } catch (err: any) {
        setErrorMsg(err.message || 'Could not unlock.');
      } finally {
        setBusy(false);
      }
    },
    [selectedRole, onAuthenticated]
  );

  // Support physical keyboard digits & Enter on desktop computers
  useEffect(() => {
    if (!pinsConfigured) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (busy) return;
      if (/^\d$/.test(e.key)) {
        setPin((prev) => (prev.length < 6 ? prev + e.key : prev));
        setErrorMsg('');
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter' && pin.length >= 4) {
        handleLogin(pin);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pinsConfigured, busy, pin, handleLogin]);

  const handleSetupPins = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!/^\d{4,6}$/.test(ownerPin) || !/^\d{4,6}$/.test(staffPin)) {
      setErrorMsg('Each PIN must be 4 to 6 numbers (e.g. 2580).');
      return;
    }
    if (ownerPin !== confirmOwnerPin) {
      setErrorMsg('Owner PIN entries do not match.');
      return;
    }
    if (staffPin !== confirmStaffPin) {
      setErrorMsg('Staff PIN entries do not match.');
      return;
    }
    if (ownerPin === staffPin) {
      setErrorMsg('Owner PIN and Staff PIN must be different numbers.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/pin-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'setup_pins',
          ownerPin,
          staffPin,
        }),
      });
      const text = await res.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(
          'The shop server is restarting. Please wait a second and tap Save PINs again.'
        );
      }
      if (!res.ok) {
        throw new Error(data.error || 'Could not save PINs.');
      }
      onAuthenticated({
        token: data.token,
        role: 'owner',
        displayName: data.user.displayName,
        preferredLang: data.user.preferredLang === 'sw' ? 'sw' : 'en',
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save PINs.');
    } finally {
      setBusy(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (busy) return;
    setErrorMsg('');
    setPin((prev) => (prev.length < 6 ? prev + digit : prev));
  };

  const containerClass = isModal
    ? 'fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto'
    : 'min-h-screen bg-[#F7FAFA] flex items-center justify-center p-4';

  // FIRST-TIME PIN SETUP FLOW
  if (!pinsConfigured) {
    return (
      <div className={containerClass}>
        <div className="bg-white w-full max-w-lg rounded-2xl border-2 border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 border-2 border-[#007469] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-8 h-8 text-[#007469]" />
            </div>
            <h1 className="text-[26px] font-bold text-[#163449]">
              Set Your Shop PINs
            </h1>
            <p className="text-base text-slate-600">
              Welcome to <span className="font-bold text-[#163449]">{shopName}</span>.
              Choose two 4-digit PINs so Staff can run the counter while Owner reports
              and prices stay locked.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 text-base font-bold flex items-center gap-2.5"
            >
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSetupPins} className="space-y-5">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <p className="text-[18px] font-bold text-[#163449]">
                1. Owner PIN (Private — Reports, Prices, Cancel Orders)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">
                    Owner PIN (4–6 digits)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={ownerPin}
                    onChange={(e) =>
                      setOwnerPin(e.target.value.replace(/\D/g, ''))
                    }
                    placeholder="e.g. 2580"
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white font-mono text-[22px] tracking-widest"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">
                    Confirm Owner PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={confirmOwnerPin}
                    onChange={(e) =>
                      setConfirmOwnerPin(e.target.value.replace(/\D/g, ''))
                    }
                    placeholder="Repeat PIN"
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white font-mono text-[22px] tracking-widest"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <p className="text-[18px] font-bold text-[#163449]">
                2. Staff PIN (Give to Counter Attendants)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">
                    Staff PIN (4–6 digits)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={staffPin}
                    onChange={(e) =>
                      setStaffPin(e.target.value.replace(/\D/g, ''))
                    }
                    placeholder="e.g. 1122"
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white font-mono text-[22px] tracking-widest"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">
                    Confirm Staff PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={confirmStaffPin}
                    onChange={(e) =>
                      setConfirmStaffPin(e.target.value.replace(/\D/g, ''))
                    }
                    placeholder="Repeat PIN"
                    className="w-full min-h-[52px] px-4 py-2 rounded-xl border-2 border-slate-300 bg-white font-mono text-[22px] tracking-widest"
                    required
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[58px] px-6 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50"
            >
              <CheckCircle2 className="w-6 h-6" />
              <span>{busy ? 'Saving PINs...' : 'Save PINs & Open Shop'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // REGULAR M-PESA STYLE PIN UNLOCK SCREEN
  return (
    <div className={containerClass}>
      <div className="bg-white w-full max-w-md rounded-2xl border-2 border-slate-200 p-6 space-y-5 relative">
        {isModal && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="absolute right-4 top-4 min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 flex items-center justify-center text-[#163449] hover:bg-slate-50"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        <div className="text-center space-y-1.5 pt-1">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 border-2 border-[#007469] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-[#007469]" />
          </div>
          <h1 className="text-[24px] font-bold text-[#163449]">{shopName}</h1>
          <p className="text-base text-slate-600">
            Choose who is using the desk and enter your PIN
          </p>
        </div>

        {/* 2-User Role Switch */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedRole('staff');
              setPin('');
              setErrorMsg('');
            }}
            className={`min-h-[54px] rounded-xl border-2 font-bold text-[18px] flex items-center justify-center gap-2 transition-colors ${
              selectedRole === 'staff'
                ? 'border-[#007469] bg-[#007469] text-white'
                : 'border-slate-300 bg-white text-[#163449]'
            }`}
          >
            <User className="w-5 h-5" />
            <span>Staff</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedRole('owner');
              setPin('');
              setErrorMsg('');
            }}
            className={`min-h-[54px] rounded-xl border-2 font-bold text-[18px] flex items-center justify-center gap-2 transition-colors ${
              selectedRole === 'owner'
                ? 'border-[#163449] bg-[#163449] text-white'
                : 'border-slate-300 bg-white text-[#163449]'
            }`}
          >
            <ShieldCheck className="w-5 h-5" />
            <span>Owner</span>
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 text-base font-bold flex items-center gap-2"
          >
            <AlertTriangle className="w-5 h-5 text-red-700 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Masked PIN Dots */}
        <div className="py-3 px-4 rounded-xl bg-slate-50 border-2 border-slate-200 flex items-center justify-center gap-4 min-h-[60px]">
          {[0, 1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={`w-4 h-4 rounded-full transition-colors ${
                idx < pin.length ? 'bg-[#007469]' : 'bg-slate-300'
              }`}
            />
          ))}
          {pin.length > 4 &&
            Array.from({ length: pin.length - 4 }).map((_, i) => (
              <span
                key={`extra-${i}`}
                className="w-4 h-4 rounded-full bg-[#007469]"
              />
            ))}
        </div>

        {/* Big Touch-Friendly Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={busy}
              onClick={() => handleDigit(d)}
              className="min-h-[58px] rounded-xl border-2 border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-[24px] font-bold font-mono text-[#163449]"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPin('');
              setErrorMsg('');
            }}
            className="min-h-[58px] rounded-xl border-2 border-slate-200 bg-slate-50 hover:bg-slate-100 text-base font-bold text-slate-700"
          >
            Clear
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleDigit('0')}
            className="min-h-[58px] rounded-xl border-2 border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-[24px] font-bold font-mono text-[#163449]"
          >
            0
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setPin((prev) => prev.slice(0, -1))}
            className="min-h-[58px] rounded-xl border-2 border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-[#163449]"
            aria-label="Backspace"
          >
            <Delete className="w-6 h-6" />
          </button>
        </div>

        <button
          type="button"
          disabled={busy || pin.length < 4}
          onClick={() => handleLogin(pin)}
          className="w-full min-h-[58px] px-5 py-3 rounded-xl bg-[#007469] text-white font-bold text-[20px] hover:opacity-95 disabled:opacity-40"
        >
          {busy
            ? 'Checking PIN...'
            : selectedRole === 'owner'
            ? 'Unlock as Owner'
            : 'Unlock as Staff'}
        </button>
      </div>
    </div>
  );
}
