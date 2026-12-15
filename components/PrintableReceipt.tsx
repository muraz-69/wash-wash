'use client';

import React from 'react';
import { formatKes, formatNairobiDateTime } from '../src/lib/laundry-utils.ts';
import {
  formatMpesaInstruction,
  type ShopSettingsData,
} from '../src/lib/shop-utils.ts';

interface PrintableReceiptProps {
  shopSettings: ShopSettingsData;
  ticketNo: string;
  customerName: string;
  customerPhone?: string | null;
  readyAt: string;
  lines: Array<{
    label: string;
    quantity: number;
    lineTotalMinor: number;
  }>;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
}

export default function PrintableReceipt({
  shopSettings,
  ticketNo,
  customerName,
  customerPhone,
  readyAt,
  lines,
  totalMinor,
  paidMinor,
  balanceMinor,
}: PrintableReceiptProps) {
  const mpesaInstruction = formatMpesaInstruction(shopSettings, ticketNo);

  return (
    <div className="hidden print:block bg-white text-black p-4 max-w-[320px] mx-auto font-mono text-sm leading-snug">
      <div className="text-center border-b border-dashed border-black pb-3 mb-3">
        <p className="text-lg font-bold uppercase tracking-wide">
          {shopSettings.shopName || 'Laundry Desk'}
        </p>
        {shopSettings.location && <p>{shopSettings.location}</p>}
        {shopSettings.phone && <p>Tel: {shopSettings.phone}</p>}
      </div>

      <div className="border-b border-dashed border-black pb-2 mb-2 space-y-1">
        <div className="flex justify-between font-bold text-base">
          <span>TICKET:</span>
          <span>{ticketNo}</span>
        </div>
        <div className="flex justify-between">
          <span>Customer:</span>
          <span>{customerName}</span>
        </div>
        {customerPhone && (
          <div className="flex justify-between">
            <span>Phone:</span>
            <span>{customerPhone}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span>Ready:</span>
          <span>{formatNairobiDateTime(readyAt)}</span>
        </div>
      </div>

      <div className="border-b border-dashed border-black pb-2 mb-2 space-y-1">
        {lines.map((l, idx) => (
          <div key={idx} className="flex justify-between">
            <span>
              {Math.round(l.quantity)} x {l.label}
            </span>
            <span>{formatKes(l.lineTotalMinor)}</span>
          </div>
        ))}
      </div>

      <div className="space-y-1 border-b border-dashed border-black pb-2 mb-3">
        <div className="flex justify-between font-bold">
          <span>TOTAL:</span>
          <span>{formatKes(totalMinor)}</span>
        </div>
        <div className="flex justify-between">
          <span>PAID:</span>
          <span>{formatKes(paidMinor)}</span>
        </div>
        <div className="flex justify-between font-bold text-base">
          <span>BALANCE:</span>
          <span>{formatKes(balanceMinor)}</span>
        </div>
      </div>

      {mpesaInstruction && (
        <div className="text-center border border-black p-2 mb-3">
          <p className="font-bold">PAY VIA M-PESA</p>
          <p>{mpesaInstruction}</p>
        </div>
      )}

      <p className="text-center text-xs">
        Thank you for choosing {shopSettings.shopName || 'us'}!
      </p>
    </div>
  );
}
