import { formatKes, formatNairobiDateTime, type Language } from './laundry-utils.ts';

export interface ShopSettingsData {
  id: string;
  shopName: string;
  location: string;
  phone: string;
  mpesaType: 'till' | 'paybill' | 'send_money';
  mpesaNumber: string;
  mpesaAccount: string;
}

export const DEFAULT_SHOP_SETTINGS: ShopSettingsData = {
  id: 'default',
  shopName: 'Laundry Desk',
  location: '',
  phone: '',
  mpesaType: 'till',
  mpesaNumber: '',
  mpesaAccount: '',
};

/**
 * Formats M-Pesa payment details cleanly for receipts and WhatsApp messages.
 */
export function formatMpesaInstruction(
  shop: ShopSettingsData,
  ticketNo?: string
): string {
  const num = (shop.mpesaNumber || '').trim();
  if (!num) return '';

  if (shop.mpesaType === 'paybill') {
    const acc = (shop.mpesaAccount || '').trim() || ticketNo || 'Your Name';
    return `M-Pesa Paybill: ${num} | Account: ${acc}`;
  }
  if (shop.mpesaType === 'send_money') {
    return `M-Pesa Send Money: ${num}`;
  }
  return `M-Pesa Buy Goods Till: ${num}`;
}

/**
 * Builds a clean, branded WhatsApp message for customer notifications.
 */
export function buildCustomerWhatsAppText(
  params: {
    customerName: string;
    ticketNo: string;
    readyAt: string;
    balanceMinor: number;
    status?: string;
  },
  shop: ShopSettingsData,
  lang: Language = 'en'
): string {
  const firstName = (params.customerName || 'Customer').split(' ')[0];
  const shopName = (shop.shopName || 'Laundry Desk').trim();
  const mpesaLine =
    params.balanceMinor > 0
      ? formatMpesaInstruction(shop, params.ticketNo)
      : '';
  const phoneLine = shop.phone ? ` Call/WhatsApp: ${shop.phone}` : '';

  if (lang === 'sw') {
    const statusText =
      params.status === 'Ready'
        ? `nguo zako (${params.ticketNo}) ziko TAYARI kuchukuliwa`
        : `nguo zako (${params.ticketNo}) zimepokelewa na zitakuwa tayari ${formatNairobiDateTime(
            params.readyAt
          )}`;
    const balText =
      params.balanceMinor > 0
        ? ` Salio: ${formatKes(params.balanceMinor)}.${
            mpesaLine ? ` Lipa kupitia ${mpesaLine}.` : ''
          }`
        : ' Imelipwa yote (Salio: KES 0).';
    return `Habari ${firstName}, hapa ni ${shopName}. ${statusText}.${balText}${phoneLine} Asante!`;
  }

  const statusText =
    params.status === 'Ready'
      ? `your laundry (${params.ticketNo}) is READY for pick up`
      : `your laundry (${params.ticketNo}) has been received and will be ready on ${formatNairobiDateTime(
          params.readyAt
        )}`;
  const balText =
    params.balanceMinor > 0
      ? ` Balance: ${formatKes(params.balanceMinor)}.${
          mpesaLine ? ` Pay via ${mpesaLine}.` : ''
        }`
      : ' Paid in full (Balance: KES 0).';

  return `Hi ${firstName}, from ${shopName}: ${statusText}.${balText}${phoneLine} Thank you!`;
}

/**
 * Returns today's date string in Nairobi time (UTC+3) as YYYY-MM-DD.
 */
export function getNairobiTodayDateStr(now: Date = new Date()): string {
  const nairobiMs = now.getTime() + 3 * 3600 * 1000;
  const d = new Date(nairobiMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Converts a Nairobi YYYY-MM-DD business date into exact UTC start (00:00 EAT) and end (next day 00:00 EAT).
 */
export function getNairobiDayRange(dateStr: string): { start: Date; end: Date } {
  const parts = dateStr.split('-').map((n) => parseInt(n, 10));
  const y = parts[0] || 2026;
  const m = (parts[1] || 1) - 1;
  const d = parts[2] || 1;
  const startUtcMs = Date.UTC(y, m, d, 0, 0, 0) - 3 * 3600 * 1000;
  const endUtcMs = startUtcMs + 24 * 3600 * 1000;
  return {
    start: new Date(startUtcMs),
    end: new Date(endUtcMs),
  };
}
