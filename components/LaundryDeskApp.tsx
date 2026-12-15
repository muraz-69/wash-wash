'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  PlusCircle,
  Search,
  AlertTriangle,
  CheckCircle2,
  Globe,
  Clock,
  Banknote,
  ShoppingBag,
  Users,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  formatKes,
  formatNairobiDateTime,
  generateRequestKey,
  getDeadlineCategory,
  type Language,
} from '../src/lib/laundry-utils.ts';
import {
  DEFAULT_SHOP_SETTINGS,
  type ShopSettingsData,
} from '../src/lib/shop-utils.ts';
import {
  enqueueOfflineOperation,
  listQueuedOperations,
  loadEncryptedCache,
  removeQueuedOperation,
  saveEncryptedCache,
  updateQueuedOperationStatus,
  type QueuedOperation,
} from '../src/lib/offline-queue.ts';
import type { HydratedOrder } from '../src/db/repository.ts';
import PinLockScreen, {
  type AuthenticatedSession,
} from './PinLockScreen.tsx';
import OrderIntakeWizard, {
  type CustomerSummary,
  type ShopRate,
} from './OrderIntakeWizard.tsx';
import OrderDetailModal from './OrderDetailModal.tsx';
import CustomerProfilesPanel from './CustomerProfilesPanel.tsx';
import DayClosingPanel from './DayClosingPanel.tsx';
import OwnerReportsPanel from './OwnerReportsPanel.tsx';
import ShopSettingsAndGuidePanel from './ShopSettingsAndGuidePanel.tsx';

export default function LaundryDeskApp() {
  // Server-verified PIN session kept strictly in React memory (never localStorage)
  const [authStatusLoaded, setAuthStatusLoaded] = useState(false);
  const [pinsConfigured, setPinsConfigured] = useState(true);
  const [session, setSession] = useState<AuthenticatedSession | null>(null);
  const [showSwitchModal, setShowSwitchModal] = useState(false);

  const isOwner = session?.role === 'owner';

  const [lang, setLang] = useState<Language>('en');
  const isSw = lang === 'sw';

  // Data from PostgreSQL
  const [shopSettings, setShopSettings] = useState<ShopSettingsData>(
    DEFAULT_SHOP_SETTINGS
  );
  const [orders, setOrders] = useState<HydratedOrder[]>([]);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [rates, setRates] = useState<ShopRate[]>([]);
  const [lastSyncIso, setLastSyncIso] = useState<string>(() =>
    new Date().toISOString()
  );

  // Navigation: Staff sees Desk, Customers, Close Day; Owner also sees Reports, Settings
  const [activeTab, setActiveTab] = useState<
    'desk' | 'intake' | 'customers' | 'close_day' | 'reports' | 'settings'
  >('desk');
  const [intakeInitialCustomer, setIntakeInitialCustomer] =
    useState<CustomerSummary | null>(null);

  const [queueFilter, setQueueFilter] = useState<
    'all_active' | 'washing' | 'ready' | 'picked_up'
  >('all_active');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  // Silent offline resilience
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedOperation[]>([]);
  const [bannerMessage, setBannerMessage] = useState<string>('');
  const [errorBanner, setErrorBanner] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [advancingOrderId, setAdvancingOrderId] = useState<string | null>(null);

  // 1. Check whether shop PINs have been set up yet
  useEffect(() => {
    let active = true;
    fetch('/api/pin-auth')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setPinsConfigured(Boolean(data.pinsConfigured));
        if (data.shopName) {
          setShopSettings((prev) => ({ ...prev, shopName: data.shopName }));
        }
      })
      .catch(() => {
        if (active) setPinsConfigured(true);
      })
      .finally(() => {
        if (active) setAuthStatusLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const sessionToken = session?.token || '';

  const getAuthHeaders = useCallback((): Record<string, string> => {
    if (!sessionToken) return {};
    return {
      Authorization: `Bearer ${sessionToken}`,
    };
  }, [sessionToken]);

  const handleAuthExpired = useCallback(() => {
    setSession(null);
    setShowSwitchModal(false);
    setErrorBanner('Session locked. Please enter your PIN.');
  }, []);

  const refreshQueueList = useCallback(async () => {
    const q = await listQueuedOperations();
    setOfflineQueue(q);
  }, []);

  const loadBootstrapData = useCallback(async () => {
    if (!sessionToken) return;
    await Promise.resolve();
    setErrorBanner('');
    try {
      const res = await fetch('/api/bootstrap', {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        handleAuthExpired();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load shop records.');
      }

      setOrders(data.orders || []);
      setCustomers(data.customers || []);
      setRates(data.rates || []);
      if (data.shopSettings) {
        setShopSettings(data.shopSettings);
      }
      const syncTime = data.serverTimeIso || new Date().toISOString();
      setLastSyncIso(syncTime);

      await saveEncryptedCache('bootstrap_snapshot', {
        orders: data.orders,
        customers: data.customers,
        rates: data.rates,
        shopSettings: data.shopSettings,
      });
    } catch (err: any) {
      const cached = await loadEncryptedCache<{
        orders: HydratedOrder[];
        customers: CustomerSummary[];
        rates: ShopRate[];
        shopSettings?: ShopSettingsData;
      }>('bootstrap_snapshot');
      if (cached) {
        setOrders(cached.value.orders || []);
        setCustomers(cached.value.customers || []);
        setRates(cached.value.rates || []);
        if (cached.value.shopSettings) {
          setShopSettings(cached.value.shopSettings);
        }
        setLastSyncIso(cached.savedAtIso);
        setIsOffline(true);
      } else {
        setErrorBanner(err.message || 'Could not load shop data.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [sessionToken, getAuthHeaders, handleAuthExpired]);

  useEffect(() => {
    if (!sessionToken) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        setIsLoading(true);
        loadBootstrapData();
        refreshQueueList();
      }
    });
    return () => {
      active = false;
    };
  }, [sessionToken, loadBootstrapData, refreshQueueList]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const replayOfflineQueue = useCallback(async () => {
    if (!sessionToken) return;
    const list = await listQueuedOperations();
    const pending = list.filter((op) => op.status === 'Pending');
    if (pending.length === 0) return;

    let syncedCount = 0;
    for (const op of pending) {
      try {
        const res = await fetch(op.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify(op.payload),
        });
        if (res.status === 401) {
          handleAuthExpired();
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          await updateQueuedOperationStatus(
            op.operationId,
            'Needs review',
            data.error || 'Conflict during sync'
          );
        } else {
          await removeQueuedOperation(op.operationId);
          syncedCount += 1;
        }
      } catch {
        break;
      }
    }
    await refreshQueueList();
    if (syncedCount > 0) {
      setBannerMessage(`Synced ${syncedCount} saved offline record(s).`);
      await loadBootstrapData();
    }
  }, [sessionToken, getAuthHeaders, handleAuthExpired, loadBootstrapData, refreshQueueList]);

  useEffect(() => {
    if (!isOffline && sessionToken) {
      Promise.resolve().then(() => {
        replayOfflineQueue();
      });
    }
  }, [isOffline, sessionToken, replayOfflineQueue]);

  const handleAuthenticated = (nextSession: AuthenticatedSession) => {
    setPinsConfigured(true);
    setSession(nextSession);
    setLang(nextSession.preferredLang);
    setShowSwitchModal(false);
    setErrorBanner('');
    if (
      nextSession.role === 'staff' &&
      (activeTab === 'reports' || activeTab === 'settings')
    ) {
      setActiveTab('desk');
    }
  };

  const handleToggleLanguage = async () => {
    const nextLang: Language = lang === 'en' ? 'sw' : 'en';
    setLang(nextLang);
    try {
      await fetch('/api/rates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ action: 'set_language', lang: nextLang }),
      });
    } catch {
      // Ignore if offline
    }
  };

  const openNewOrder = (preselectedCustomer?: CustomerSummary | null) => {
    setIntakeInitialCustomer(preselectedCustomer || null);
    setActiveTab('intake');
  };

  const handleCreateOrder = async (payload: Record<string, any>) => {
    setBannerMessage('');
    setErrorBanner('');

    if (isOffline) {
      const deviceTicket = `L-OFF-${String(orders.length + 43).padStart(4, '0')}`;
      await enqueueOfflineOperation({
        operationId: payload.requestKey,
        deviceTicket,
        endpoint: '/api/orders',
        payload,
        summary: `New order for ${payload.customerName}`,
      });
      await refreshQueueList();
      setBannerMessage('Saved on this device. Will sync when internet returns.');
      return { queuedOffline: true, offlineTicket: deviceTicket };
    }

    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save order.');
    await loadBootstrapData();
    return { savedOrder: data.order as HydratedOrder };
  };

  const handleRecordPayment = async (payload: {
    orderId: string;
    amountMinor: number;
    method: 'Cash' | 'M-Pesa';
    reference?: string;
    requestKey: string;
  }) => {
    const body = { action: 'record_payment', ...payload };
    if (isOffline) {
      const targetOrder = orders.find((o) => o.id === payload.orderId);
      await enqueueOfflineOperation({
        operationId: payload.requestKey,
        deviceTicket: targetOrder?.ticketNo || payload.orderId,
        endpoint: '/api/orders',
        payload: body,
        version: targetOrder?.version,
        summary: `Payment ${formatKes(payload.amountMinor)} (${payload.method})`,
      });
      await refreshQueueList();
      setBannerMessage('Payment saved on device. Will sync automatically.');
      return;
    }

    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not record payment.');
    await loadBootstrapData();
  };

  const handleReversePayment = async (payload: {
    orderId: string;
    paymentId: string;
    reason: string;
    requestKey: string;
  }) => {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({ action: 'reverse_payment', ...payload }),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not reverse payment.');
    await loadBootstrapData();
  };

  const handleAdvanceStatus = async (payload: {
    orderId: string;
    newStatus: 'Received' | 'Washing' | 'Ready' | 'Handed over';
    expectedVersion: number;
    reason?: string;
  }) => {
    const body = { action: 'advance_status', ...payload };
    if (isOffline && payload.newStatus !== 'Handed over') {
      const targetOrder = orders.find((o) => o.id === payload.orderId);
      await enqueueOfflineOperation({
        operationId: generateRequestKey(`status-${payload.orderId}`),
        deviceTicket: targetOrder?.ticketNo || payload.orderId,
        endpoint: '/api/orders',
        payload: body,
        version: payload.expectedVersion,
        summary: `Status -> ${payload.newStatus}`,
      });
      await refreshQueueList();
      setBannerMessage('Status saved on device.');
      return;
    }

    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) {
      await loadBootstrapData();
      throw new Error(data.error || 'Status update failed.');
    }
    await loadBootstrapData();
  };

  const handleCancelOrder = async (payload: {
    orderId: string;
    reason: string;
    expectedVersion: number;
  }) => {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({ action: 'cancel_order', ...payload }),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not cancel order.');
    await loadBootstrapData();
  };

  const handleOwnerCreditApprove = async (orderId: string) => {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({
        action: 'credit_request',
        orderId,
        creditAction: 'approve',
      }),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not approve credit.');
    await loadBootstrapData();
  };

  const handleSaveCustomerProfile = async (payload: {
    id?: string;
    name: string;
    phone: string;
    whatsappAllowed: boolean;
  }) => {
    const res = await fetch('/api/customers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({
        action: payload.id ? 'update_customer' : 'create_customer',
        ...payload,
      }),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save customer.');
    setBannerMessage(
      payload.id
        ? `Updated ${payload.name}'s profile.`
        : `Created profile for ${payload.name}.`
    );
    await loadBootstrapData();
  };

  const handleSaveShopSettings = async (nextSettings: ShopSettingsData) => {
    const res = await fetch('/api/shop-settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(nextSettings),
    });
    if (res.status === 401) {
      handleAuthExpired();
      throw new Error('Session expired. Enter your PIN again.');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save shop details.');
    setShopSettings(data.shopSettings);
  };

  // Simple 4 queue counts (excluding Cancelled orders from active shop work)
  const counts = useMemo(() => {
    let active = 0;
    let washing = 0;
    let ready = 0;
    let pickedUp = 0;

    for (const o of orders) {
      if (o.status === 'Cancelled') continue;
      if (o.status === 'Handed over') {
        pickedUp += 1;
      } else {
        active += 1;
        if (o.status === 'Received' || o.status === 'Washing') washing += 1;
        if (o.status === 'Ready' || o.status === 'Out for delivery') ready += 1;
      }
    }
    return { active, washing, ready, pickedUp };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders
      .filter((o) => {
        if (q) {
          const matchesTicket = o.ticketNo.toLowerCase().includes(q);
          const matchesName = o.customerName.toLowerCase().includes(q);
          const matchesPhone =
            (o.customerPhone || '').toLowerCase().includes(q) ||
            (o.customerPhone || '').replace('+254', '0').includes(q);
          if (!matchesTicket && !matchesName && !matchesPhone) return false;
          return true;
        }

        if (o.status === 'Cancelled') return false;
        if (queueFilter === 'picked_up') return o.status === 'Handed over';
        if (o.status === 'Handed over') return false;
        if (queueFilter === 'washing') {
          return o.status === 'Received' || o.status === 'Washing';
        }
        if (queueFilter === 'ready') {
          return o.status === 'Ready' || o.status === 'Out for delivery';
        }
        return true;
      })
      .sort(
        (a, b) => new Date(a.readyAt).getTime() - new Date(b.readyAt).getTime()
      );
  }, [orders, queueFilter, searchQuery]);

  const selectedOrderObj = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  // Show loading or PIN Lock Screen before accessing the shop
  if (!authStatusLoaded) {
    return (
      <div className="min-h-screen bg-[#F7FAFA] flex items-center justify-center text-[#163449] text-lg font-bold">
        Opening shop...
      </div>
    );
  }

  if (!session) {
    return (
      <PinLockScreen
        shopName={shopSettings.shopName || 'Laundry Desk'}
        pinsConfigured={pinsConfigured}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#163449] flex flex-col">
      {/* TOP BAR CONTRACT: Clean 1-row, 3-zone header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-6 print:hidden">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('desk')}
          className="text-[21px] font-bold tracking-tight text-[#163449] whitespace-nowrap shrink-0 truncate max-w-[200px] sm:max-w-[260px]"
        >
          {shopSettings.shopName || (isSw ? 'Dawati la Dobi' : 'Laundry Desk')}
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-[17px] font-semibold text-slate-600">
          <button
            type="button"
            onClick={() => setActiveTab('desk')}
            className={`hover:text-[#163449] transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'desk'
                ? 'text-[#007469] underline underline-offset-8 decoration-2'
                : ''
            }`}
          >
            {isSw ? 'Dawati' : 'Desk'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('customers')}
            className={`hover:text-[#163449] transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'customers'
                ? 'text-[#007469] underline underline-offset-8 decoration-2'
                : ''
            }`}
          >
            {isSw ? 'Wateja' : 'Customers'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('close_day')}
            className={`hover:text-[#163449] transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'close_day'
                ? 'text-[#007469] underline underline-offset-8 decoration-2'
                : ''
            }`}
          >
            {isSw ? 'Funga Siku' : 'Close Day'}
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className={`hover:text-[#163449] transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'reports'
                  ? 'text-[#007469] underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              {isSw ? 'Ripoti' : 'Reports'}
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`hover:text-[#163449] transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'text-[#007469] underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              {isSw ? 'Mipangilio & Bei' : 'Settings'}
            </button>
          )}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => openNewOrder(null)}
            className="min-h-[48px] px-4 py-2 rounded-xl bg-[#007469] text-white font-bold text-base hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
          >
            + {isSw ? 'Agizo Jipya' : 'New Order'}
          </button>
        </div>
      </header>

      {/* ACTIVE USER BAR (PIN-Protected Role Switch & Lock + Language) */}
      <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-2.5 print:hidden">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-bold text-[#163449] flex items-center gap-1.5">
              {isOwner ? (
                <ShieldCheck className="w-4 h-4 text-[#007469]" />
              ) : (
                <User className="w-4 h-4 text-[#007469]" />
              )}
              <span>
                {isOwner
                  ? isSw
                    ? 'Mmiliki (Owner)'
                    : 'Signed in: Owner'
                  : isSw
                  ? 'Mfanyakazi (Staff)'
                  : 'Signed in: Staff'}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setShowSwitchModal(true)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-[#163449] hover:bg-slate-100 whitespace-nowrap"
            >
              {isOwner ? 'Switch to Staff' : 'Owner Login (PIN)'}
            </button>

            <button
              type="button"
              onClick={() => setSession(null)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleLanguage}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-[#163449] flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-slate-50"
          >
            <Globe className="w-4 h-4 text-[#007469]" />
            <span>{lang === 'en' ? 'Kiswahili' : 'English'}</span>
          </button>
        </div>

        {/* Mobile Quick Nav */}
        <div className="flex md:hidden items-center gap-2 overflow-x-auto pt-2.5 mt-2.5 border-t border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('desk')}
            className={`min-h-[44px] px-4 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 ${
              activeTab === 'desk'
                ? 'bg-[#007469] text-white'
                : 'bg-white border border-slate-300 text-[#163449]'
            }`}
          >
            {isSw ? 'Dawati' : 'Desk'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('customers')}
            className={`min-h-[44px] px-4 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 ${
              activeTab === 'customers'
                ? 'bg-[#007469] text-white'
                : 'bg-white border border-slate-300 text-[#163449]'
            }`}
          >
            {isSw ? 'Wateja' : 'Customers'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('close_day')}
            className={`min-h-[44px] px-4 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 ${
              activeTab === 'close_day'
                ? 'bg-[#007469] text-white'
                : 'bg-white border border-slate-300 text-[#163449]'
            }`}
          >
            {isSw ? 'Funga Siku' : 'Close Day'}
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className={`min-h-[44px] px-4 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 ${
                activeTab === 'reports'
                  ? 'bg-[#007469] text-white'
                  : 'bg-white border border-slate-300 text-[#163449]'
              }`}
            >
              {isSw ? 'Ripoti' : 'Reports'}
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`min-h-[44px] px-4 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'bg-[#007469] text-white'
                  : 'bg-white border border-slate-300 text-[#163449]'
              }`}
            >
              {isSw ? 'Mipangilio & Bei' : 'Settings'}
            </button>
          )}
        </div>
      </div>

      {/* MAIN CONTENT (hidden during receipt print when Order Detail modal is printing) */}
      <main
        className={`flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 ${
          selectedOrderObj ? 'print:hidden' : ''
        }`}
      >
        {bannerMessage && (
          <div className="p-4 rounded-xl bg-teal-50 border-2 border-[#007469] text-[#163449] text-[18px] font-bold flex items-center justify-between gap-3 print:hidden">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-6 h-6 text-[#007469] shrink-0" />
              <span>{bannerMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerMessage('')}
              className="text-sm font-semibold underline shrink-0"
            >
              OK
            </button>
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 border-2 border-red-400 text-red-900 text-[18px] font-semibold flex items-center justify-between gap-3 print:hidden"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-6 h-6 text-red-700 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner('')}
              className="text-sm font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: COUNTER DESK */}
        {activeTab === 'desk' && (
          <div className="space-y-6">
            {/* Two Big Everyday Starting Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => openNewOrder(null)}
                className="min-h-[66px] px-6 py-4 rounded-2xl bg-[#007469] text-white font-bold text-[22px] flex items-center justify-center gap-3 hover:opacity-95 transition-opacity"
              >
                <PlusCircle className="w-7 h-7" />
                <span>{isSw ? 'Chukua Nguo (Agizo Jipya)' : 'New Order'}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('customers')}
                className="min-h-[66px] px-6 py-4 rounded-2xl border-2 border-[#163449] bg-white text-[#163449] font-bold text-[22px] flex items-center justify-center gap-3 hover:bg-slate-50 transition-colors"
              >
                <Users className="w-7 h-7 text-[#007469]" />
                <span>
                  {isSw ? 'Wasifu wa Wateja' : 'Customer Profiles'} (
                  {customers.length})
                </span>
              </button>
            </div>

            {/* Search & 4 Simple Filter Buttons */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="relative">
                <Search className="w-6 h-6 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isSw
                      ? 'Tafuta jina la mteja, simu au nambari (mfano L-0042)...'
                      : 'Search by customer name, phone or bag number (e.g. L-0042)...'
                  }
                  className="w-full min-h-[54px] pl-12 pr-4 py-3 rounded-xl border-2 border-slate-300 text-[18px] text-[#163449] focus:outline-none focus:border-[#007469]"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setQueueFilter('all_active')}
                  className={`min-h-[58px] p-3 rounded-xl border-2 text-left transition-colors ${
                    queueFilter === 'all_active'
                      ? 'border-[#163449] bg-[#163449] text-white'
                      : 'border-slate-300 bg-white text-[#163449]'
                  }`}
                >
                  <p className="text-sm font-semibold">
                    {isSw ? 'Zote Dukani' : 'In Shop Now'}
                  </p>
                  <p className="text-[22px] font-bold font-mono tabular-nums">
                    {counts.active}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setQueueFilter('washing')}
                  className={`min-h-[58px] p-3 rounded-xl border-2 text-left transition-colors ${
                    queueFilter === 'washing'
                      ? 'border-[#007469] bg-[#007469] text-white'
                      : 'border-slate-300 bg-white text-[#163449]'
                  }`}
                >
                  <p className="text-sm font-semibold">
                    {isSw ? 'Zinafuliwa' : 'Washing'}
                  </p>
                  <p className="text-[22px] font-bold font-mono tabular-nums">
                    {counts.washing}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setQueueFilter('ready')}
                  className={`min-h-[58px] p-3 rounded-xl border-2 text-left transition-colors ${
                    queueFilter === 'ready'
                      ? 'border-[#007469] bg-[#007469] text-white'
                      : 'border-slate-300 bg-white text-[#163449]'
                  }`}
                >
                  <p className="text-sm font-semibold">
                    {isSw ? 'Tayari Kuchukua' : 'Ready for Pick Up'}
                  </p>
                  <p className="text-[22px] font-bold font-mono tabular-nums">
                    {counts.ready}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setQueueFilter('picked_up')}
                  className={`min-h-[58px] p-3 rounded-xl border-2 text-left transition-colors ${
                    queueFilter === 'picked_up'
                      ? 'border-[#163449] bg-[#163449] text-white'
                      : 'border-slate-300 bg-white text-[#163449]'
                  }`}
                >
                  <p className="text-sm font-semibold">
                    {isSw ? 'Zimechukuliwa' : 'Picked Up'}
                  </p>
                  <p className="text-[22px] font-bold font-mono tabular-nums">
                    {counts.pickedUp}
                  </p>
                </button>
              </div>
            </div>

            {/* Clean Order Cards */}
            {isLoading ? (
              <div className="p-8 rounded-2xl border border-slate-200 bg-white text-center text-[18px]">
                Loading orders...
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="p-8 rounded-2xl border border-slate-200 bg-white text-center text-[18px] text-slate-600">
                {isSw
                  ? 'Hakuna nguo kwenye orodha hii.'
                  : 'No orders in this list right now.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredOrders.map((order) => {
                  const isCancelled = order.status === 'Cancelled';
                  const dl = getDeadlineCategory(order.readyAt, order.status);
                  const balance = isCancelled ? 0 : order.balanceMinor || 0;
                  const isBusy = advancingOrderId === order.id;

                  return (
                    <div
                      key={order.id}
                      className={`bg-white border-2 rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                        isCancelled
                          ? 'border-red-200 bg-red-50/30'
                          : 'border-slate-200 hover:border-[#007469]/60'
                      }`}
                    >
                      <div className="space-y-2.5">
                        {/* Customer & Ticket */}
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-[22px] font-bold text-[#163449] leading-snug">
                              <span className="font-mono">{order.ticketNo}</span> ·{' '}
                              {order.customerName}
                            </h3>
                            <p className="text-base text-slate-600 flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span
                                className={`font-bold ${
                                  isCancelled ? 'text-red-700' : 'text-[#163449]'
                                }`}
                              >
                                {isCancelled
                                  ? 'Cancelled'
                                  : order.status === 'Handed over'
                                  ? 'Picked Up'
                                  : order.status}
                              </span>
                              <span>·</span>
                              <span>
                                Ready {formatNairobiDateTime(order.readyAt)}
                              </span>
                              {!isCancelled && dl.isOverdue && (
                                <span className="text-red-700 font-bold flex items-center gap-1 ml-1">
                                  <Clock className="w-4 h-4" />
                                  <span>Overdue</span>
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        {/* Itemized Clothes List */}
                        <p className="text-[17px] text-[#163449]">
                          {order.lines
                            .map((l) => `${Math.round(l.quantity)} × ${l.label}`)
                            .join(', ')}
                        </p>

                        {/* Clear Balance Line */}
                        {!isCancelled ? (
                          <p className="text-[19px] font-bold font-mono tabular-nums">
                            {balance > 0 ? (
                              <span className="text-red-700">
                                Balance: {formatKes(balance)}
                              </span>
                            ) : (
                              <span className="text-[#007469]">
                                Paid in full (KES 0 balance)
                              </span>
                            )}
                          </p>
                        ) : (
                          order.cancelledReason && (
                            <p className="text-sm font-semibold text-red-700">
                              Reason: {order.cancelledReason}
                            </p>
                          )
                        )}

                        {/* Care note if present */}
                        {order.careNotes.length > 0 && (
                          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-base text-[#163449] flex items-start gap-2">
                            <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
                            <span>
                              {order.careNotes
                                .map((n) => `${n.item}: ${n.detail}`)
                                .join('; ')}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* 1 Clear Main Action Button */}
                      <div className="pt-2 border-t border-slate-100 flex gap-2.5">
                        {order.status === 'Received' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setErrorBanner('');
                              setBannerMessage('');
                              setAdvancingOrderId(order.id);
                              try {
                                await handleAdvanceStatus({
                                  orderId: order.id,
                                  newStatus: 'Washing',
                                  expectedVersion: order.version,
                                });
                                setBannerMessage(
                                  `Order ${order.ticketNo} moved to Washing.`
                                );
                              } catch (err: unknown) {
                                setErrorBanner(
                                  err instanceof Error
                                    ? err.message
                                    : 'Could not update status.'
                                );
                              } finally {
                                setAdvancingOrderId(null);
                              }
                            }}
                            className="flex-1 min-h-[54px] px-4 py-2.5 rounded-xl bg-[#007469] text-white font-bold text-[18px] disabled:opacity-60"
                          >
                            {isBusy
                              ? 'Updating...'
                              : isSw
                              ? 'Anza Kufua'
                              : 'Start Washing'}
                          </button>
                        )}

                        {order.status === 'Washing' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setErrorBanner('');
                              setBannerMessage('');
                              setAdvancingOrderId(order.id);
                              try {
                                await handleAdvanceStatus({
                                  orderId: order.id,
                                  newStatus: 'Ready',
                                  expectedVersion: order.version,
                                });
                                setBannerMessage(
                                  `Order ${order.ticketNo} is Ready for Pick Up.`
                                );
                              } catch (err: unknown) {
                                setErrorBanner(
                                  err instanceof Error
                                    ? err.message
                                    : 'Could not update status.'
                                );
                              } finally {
                                setAdvancingOrderId(null);
                              }
                            }}
                            className="flex-1 min-h-[54px] px-4 py-2.5 rounded-xl bg-[#007469] text-white font-bold text-[18px] disabled:opacity-60"
                          >
                            {isBusy
                              ? 'Updating...'
                              : isSw
                              ? 'Weka Tayari'
                              : 'Mark Ready'}
                          </button>
                        )}

                        {(order.status === 'Ready' ||
                          order.status === 'Out for delivery') && (
                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(order.id)}
                            className="flex-1 min-h-[54px] px-4 py-2.5 rounded-xl bg-[#007469] text-white font-bold text-[18px] flex items-center justify-center gap-2"
                          >
                            {balance > 0 ? (
                              <>
                                <Banknote className="w-5 h-5" />
                                <span>
                                  {isSw
                                    ? `Chukua & Lipa (${formatKes(balance)})`
                                    : `Pick Up & Pay (${formatKes(balance)})`}
                                </span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-5 h-5" />
                                <span>
                                  {isSw ? 'Thibitisha Kuchukuliwa' : 'Pick Up (Paid)'}
                                </span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setSelectedOrderId(order.id)}
                          className="min-h-[54px] px-4 py-2.5 rounded-xl border-2 border-[#163449] text-[#163449] font-bold text-base flex items-center justify-center gap-1.5 hover:bg-slate-50"
                        >
                          <ShoppingBag className="w-5 h-5" />
                          <span>{isSw ? 'Fungua' : 'Details'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SIMPLE 3-STEP ITEMIZED NEW ORDER */}
        {activeTab === 'intake' && (
          <OrderIntakeWizard
            lang={lang}
            rates={rates}
            customers={customers}
            shopSettings={shopSettings}
            initialCustomer={intakeInitialCustomer}
            onSaveOrder={handleCreateOrder}
            onPayOldTicket={async (orderId, amountMinor, method, reference) => {
              await handleRecordPayment({
                orderId,
                amountMinor,
                method,
                reference,
                requestKey: generateRequestKey(`oldpay-${orderId}`),
              });
            }}
            onCancel={() => {
              setIntakeInitialCustomer(null);
              setActiveTab('desk');
            }}
          />
        )}

        {/* TAB 3: CUSTOMER PROFILES DIRECTORY */}
        {activeTab === 'customers' && (
          <CustomerProfilesPanel
            lang={lang}
            customers={customers}
            onStartOrderForCustomer={(cust) => openNewOrder(cust)}
            onOpenOrderDetail={(orderId) => setSelectedOrderId(orderId)}
            onSaveCustomer={handleSaveCustomerProfile}
          />
        )}

        {/* TAB 4: END-OF-DAY CASH & M-PESA CLOSE */}
        {activeTab === 'close_day' && (
          <DayClosingPanel
            isOwner={isOwner}
            lang={lang}
            authHeaders={getAuthHeaders}
            onAuthExpired={handleAuthExpired}
          />
        )}

        {/* TAB 5: OWNER REPORTS */}
        {activeTab === 'reports' && isOwner && (
          <OwnerReportsPanel
            authHeaders={getAuthHeaders}
            lastSyncIso={lastSyncIso}
            hasPendingOfflineItems={
              offlineQueue.some((op) => op.status === 'Pending') || isOffline
            }
            onOpenOrderDetail={(orderId) => setSelectedOrderId(orderId)}
            isOffline={isOffline}
            onQueueOfflineExpense={async (payload, summary) => {
              await enqueueOfflineOperation({
                operationId: payload.requestKey,
                deviceTicket: 'EXPENSE',
                endpoint: '/api/reports',
                payload,
                summary,
              });
              await refreshQueueList();
              setBannerMessage('Expense saved on device.');
            }}
          />
        )}

        {/* TAB 6: OWNER SHOP SETTINGS, PRICES & PIN SECURITY */}
        {activeTab === 'settings' && isOwner && (
          <ShopSettingsAndGuidePanel
            isOwner={isOwner}
            lang={lang}
            rates={rates}
            shopSettings={shopSettings}
            authHeaders={getAuthHeaders}
            onSaveShopSettings={handleSaveShopSettings}
            onSaveRate={async (payload) => {
              const res = await fetch('/api/rates', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...getAuthHeaders(),
                },
                body: JSON.stringify({ action: 'save_rate', ...payload }),
              });
              if (res.status === 401) {
                handleAuthExpired();
                throw new Error('Session expired. Enter your PIN again.');
              }
              const data = await res.json();
              if (!res.ok) throw new Error(data.error || 'Could not save price.');
              setRates(data.rates);
            }}
          />
        )}
      </main>

      {/* Pick Up & Order Detail Modal */}
      {selectedOrderObj && (
        <OrderDetailModal
          order={selectedOrderObj}
          isOwner={isOwner}
          lang={lang}
          shopSettings={shopSettings}
          onClose={() => setSelectedOrderId(null)}
          onRecordPayment={handleRecordPayment}
          onReversePayment={handleReversePayment}
          onAdvanceStatus={handleAdvanceStatus}
          onCancelOrder={handleCancelOrder}
          onCreditApprove={handleOwnerCreditApprove}
        />
      )}

      {/* Switch User (Staff <-> Owner) PIN Modal */}
      {showSwitchModal && (
        <PinLockScreen
          shopName={shopSettings.shopName || 'Laundry Desk'}
          pinsConfigured={pinsConfigured}
          isModal
          initialRole={isOwner ? 'staff' : 'owner'}
          onAuthenticated={handleAuthenticated}
          onCancel={() => setShowSwitchModal(false)}
        />
      )}
    </div>
  );
}
