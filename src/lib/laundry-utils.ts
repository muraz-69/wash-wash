export type Language = 'en' | 'sw';
export type StaffRole = 'owner' | 'counter' | 'wash';
export type OrderStatus =
  | 'Received'
  | 'Washing'
  | 'Ready'
  | 'Out for delivery'
  | 'Handed over';

export function generateRequestKey(prefix: string): string {
  const ts = new Date().getTime();
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${ts}-${rand}`;
}

/**
 * Normalizes Kenyan phone numbers to +254XXXXXXXXX format.
 */
export function normalizeKenyanPhone(raw: string): string {
  const digitsAndPlus = raw.replace(/[\s\-()]/g, '');
  if (!digitsAndPlus) return '';

  if (digitsAndPlus.startsWith('+254') && digitsAndPlus.length >= 12) {
    return digitsAndPlus;
  }
  if (digitsAndPlus.startsWith('254') && digitsAndPlus.length >= 11) {
    return '+' + digitsAndPlus;
  }
  if (digitsAndPlus.startsWith('07') || digitsAndPlus.startsWith('01')) {
    return '+254' + digitsAndPlus.slice(1);
  }
  if (
    (digitsAndPlus.startsWith('7') || digitsAndPlus.startsWith('1')) &&
    digitsAndPlus.length === 9
  ) {
    return '+254' + digitsAndPlus;
  }
  return digitsAndPlus.startsWith('+') ? digitsAndPlus : '+' + digitsAndPlus;
}

/**
 * Multiply billed quantity by saved rate (in minor cents) and round to nearest cent, half up.
 */
export function calculateLineTotalMinor(
  quantity: number | string,
  rateMinor: number,
  included: boolean
): number {
  if (included) return 0;
  const qty = typeof quantity === 'string' ? parseFloat(quantity) : quantity;
  if (isNaN(qty) || qty <= 0 || rateMinor < 0) return 0;
  const exact = qty * rateMinor;
  return Math.floor(exact + 0.5);
}

/**
 * Formats minor cents (KES * 100) into human-readable KES string.
 * Shows whole KES when cents are .00, or 2 decimals when fractional cents exist.
 */
export function formatKes(amountMinor: number): string {
  const sign = amountMinor < 0 ? '-' : '';
  const abs = Math.abs(amountMinor);
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  if (cents === 0) {
    return `${sign}KES ${whole.toLocaleString('en-KE')}`;
  }
  return `${sign}KES ${(abs / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Converts a user-entered KES string/number into integer minor units (cents), half up.
 */
export function kesToMinor(kesValue: string | number): number {
  const num = typeof kesValue === 'string' ? parseFloat(kesValue) : kesValue;
  if (isNaN(num)) return 0;
  return Math.floor(num * 100 + 0.5);
}

/**
 * Format a timestamp in Africa/Nairobi time.
 */
export function formatNairobiDateTime(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatNairobiDateOnly(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/**
 * Returns Nairobi date parts (YYYY-MM-DD and day of week 1=Mon..7=Sun) for period calculations.
 */
export function getNairobiPeriodRange(
  period: 'this_week' | 'last_week' | 'this_month' | 'last_month',
  now: Date = new Date()
): {
  start: Date;
  end: Date;
  label: string;
  inProgress: boolean;
} {
  // Get current year, month, day in Africa/Nairobi (+03:00)
  const nairobiMs = now.getTime() + 3 * 3600 * 1000;
  const nairobiDate = new Date(nairobiMs);
  const year = nairobiDate.getUTCFullYear();
  const month = nairobiDate.getUTCMonth();
  const day = nairobiDate.getUTCDate();
  const dow = nairobiDate.getUTCDay(); // 0=Sun, 1=Mon...
  const isoDow = dow === 0 ? 7 : dow; // 1=Mon..7=Sun

  // Helper to construct a Date from Nairobi midnight (00:00:00 EAT = -3h UTC)
  const makeNairobiMidnight = (y: number, m: number, d: number) =>
    new Date(Date.UTC(y, m, d, 0, 0, 0) - 3 * 3600 * 1000);

  if (period === 'this_week') {
    const start = makeNairobiMidnight(year, month, day - (isoDow - 1));
    const end = makeNairobiMidnight(year, month, day - (isoDow - 1) + 7);
    return {
      start,
      end,
      label: `${formatNairobiDateOnly(start)} – ${formatNairobiDateOnly(new Date(end.getTime() - 1000))}`,
      inProgress: true,
    };
  }

  if (period === 'last_week') {
    const start = makeNairobiMidnight(year, month, day - (isoDow - 1) - 7);
    const end = makeNairobiMidnight(year, month, day - (isoDow - 1));
    return {
      start,
      end,
      label: `${formatNairobiDateOnly(start)} – ${formatNairobiDateOnly(new Date(end.getTime() - 1000))}`,
      inProgress: false,
    };
  }

  if (period === 'this_month') {
    const start = makeNairobiMidnight(year, month, 1);
    const end = makeNairobiMidnight(year, month + 1, 1);
    return {
      start,
      end,
      label: `${formatNairobiDateOnly(start)} – ${formatNairobiDateOnly(new Date(end.getTime() - 1000))}`,
      inProgress: true,
    };
  }

  // last_month
  const start = makeNairobiMidnight(year, month - 1, 1);
  const end = makeNairobiMidnight(year, month, 1);
  return {
    start,
    end,
    label: `${formatNairobiDateOnly(start)} – ${formatNairobiDateOnly(new Date(end.getTime() - 1000))}`,
    inProgress: false,
  };
}

/**
 * Checks if an order is due today or overdue in Nairobi time.
 */
export function getDeadlineCategory(
  readyAt: string | Date,
  status: string,
  now: Date = new Date()
): { isOverdue: boolean; isDueToday: boolean } {
  if (status === 'Handed over') {
    return { isOverdue: false, isDueToday: false };
  }
  const readyDate = typeof readyAt === 'string' ? new Date(readyAt) : readyAt;
  const isOverdue = readyDate.getTime() < now.getTime();

  const nairobiNow = new Date(now.getTime() + 3 * 3600 * 1000);
  const nairobiReady = new Date(readyDate.getTime() + 3 * 3600 * 1000);

  const sameNairobiDay =
    nairobiNow.getUTCFullYear() === nairobiReady.getUTCFullYear() &&
    nairobiNow.getUTCMonth() === nairobiReady.getUTCMonth() &&
    nairobiNow.getUTCDate() === nairobiReady.getUTCDate();

  return {
    isOverdue,
    isDueToday: sameNairobiDay && !isOverdue,
  };
}

/**
 * Calculates days waiting in Ready for shop collection orders.
 * Page 8: "For shop collections still waiting after a proposed 3 days, show an Uncollected badge and days waiting in Ready. Clear it at collection. Exclude deliveries."
 */
export function getUncollectedDays(
  status: string,
  returnMode: string,
  readyAtActual: string | Date | null | undefined,
  now: Date = new Date()
): number | null {
  if (status !== 'Ready' || returnMode !== 'collect_at_shop' || !readyAtActual) {
    return null;
  }
  const actual = typeof readyAtActual === 'string' ? new Date(readyAtActual) : readyAtActual;
  const diffDays = Math.floor((now.getTime() - actual.getTime()) / (1000 * 3600 * 24));
  return diffDays >= 3 ? diffDays : null;
}

export const TRANSLATIONS: Record<
  Language,
  Record<string, string>
> = {
  en: {
    appName: 'Laundry Desk',
    newOrder: 'New order',
    findOrder: 'Find order',
    searchPlaceholder: 'Phone, customer name or bag number (e.g. L-0042)',
    dueToday: 'Due today',
    overdue: 'Overdue',
    inProgress: 'In progress',
    ready: 'Ready',
    allOrders: 'All active',
    handedOver: 'Handed over',
    balance: 'Balance',
    unpaid: 'Unpaid',
    partPaid: 'Part paid',
    paid: 'Paid',
    recordPayment: 'Record payment',
    confirmCollection: 'Confirm collection',
    confirmHandover: 'Confirm handover',
    startWashing: 'Check warnings & start wash',
    markReady: 'Mark Ready',
    outForDelivery: 'Send out for delivery',
    deliveryFailed: 'Delivery failed',
    requestCredit: 'Request owner credit',
    creditApproved: 'Owner credit approved',
    creditPending: 'Credit approval pending',
    creditDeclined: 'Credit declined',
    collectAtShop: 'Collect at shop',
    delivery: 'Delivery',
    dropOff: 'Drop-off at shop',
    shopPickup: 'Shop pickup',
    step1Title: '1. Who is the customer?',
    step2Title: '2. What is in the bag?',
    step3Title: '3. Anything to watch for?',
    step4Title: '4. When is it due and how much?',
    stepOf4: 'of 4',
    next: 'Next',
    back: 'Back',
    saveOrder: 'Save order',
    uncollectedAlert: 'Uncollected',
    daysInReady: 'days in Ready',
    ownerMenu: 'Owner reports & tools',
    counterView: 'Counter desk',
    washView: 'Wash station',
    ratesAndSettings: 'Shop prices & staff',
    lockScreen: 'Lock screen',
    offlineSaved: 'Saved on this phone. Waiting to sync.',
    synced: 'Synced',
    pendingSync: 'Pending sync',
    needsReview: 'Needs review',
    nothingNoticed: 'Nothing noticed (No issues)',
    customerHistory: 'Customer history',
    viewBalance: 'View balance',
    continueNewOrder: 'Continue with new order',
  },
  sw: {
    appName: 'Dawati la Dobi',
    newOrder: 'Agizo jipya',
    findOrder: 'Tafuta agizo',
    searchPlaceholder: 'Nambari ya simu, jina au nambari ya mfuko (L-0042)',
    dueToday: 'Inahitajika leo',
    overdue: 'Imechelewa',
    inProgress: 'Inaendelea',
    ready: 'Tayari',
    allOrders: 'Maagizo yote',
    handedOver: 'Imekabidhiwa',
    balance: 'Salio',
    unpaid: 'Haijalipwa',
    partPaid: 'Imelipwa kiasi',
    paid: 'Imelipwa yote',
    recordPayment: 'Rekodi malipo',
    confirmCollection: 'Thibitisha kuchukuliwa',
    confirmHandover: 'Thibitisha makabidhiano',
    startWashing: 'Kagua tahadhari na uanze kufua',
    markReady: 'Weka Tayari',
    outForDelivery: 'Tuma kwa usafirishaji',
    deliveryFailed: 'Usafirishaji umeshindikana',
    requestCredit: 'Omba mkopo kwa mmiliki',
    creditApproved: 'Mkopo umeidhinishwa',
    creditPending: 'Inasubiri idhini ya mkopo',
    creditDeclined: 'Mkopo umekataliwa',
    collectAtShop: 'Kuchukua dukani',
    delivery: 'Kupelekewa (Delivery)',
    dropOff: 'Kuleta dukani',
    shopPickup: 'Kuchukuliwa na duka',
    step1Title: '1. Mteja ni nani?',
    step2Title: '2. Nini kiko ndani ya mfuko?',
    step3Title: '3. Kuna tahadhari yoyote?',
    step4Title: '4. Inaisha lini na ni kiasi gani?',
    stepOf4: 'kati ya 4',
    next: 'Endelea',
    back: 'Rudi nyuma',
    saveOrder: 'Hifadhi agizo',
    uncollectedAlert: 'Haijachukuliwa',
    daysInReady: 'siku ikiwa Tayari',
    ownerMenu: 'Ripoti za mmiliki na gharama',
    counterView: 'Dawati la mapokezi',
    washView: 'Kituo cha kufua',
    ratesAndSettings: 'Bei za duka na wafanyakazi',
    lockScreen: 'Funga skrini',
    offlineSaved: 'Imehifadhiwa kwenye simu hii. Inasubiri kusawazishwa.',
    synced: 'Imesawazishwa',
    pendingSync: 'Inasubiri mtandao',
    needsReview: 'Inahitaji ukaguzi',
    nothingNoticed: 'Hakuna tatizo lililoonekana',
    customerHistory: 'Historia ya mteja',
    viewBalance: 'Angalia salio',
    continueNewOrder: 'Endelea na agizo jipya',
  },
};
