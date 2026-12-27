import { useState, useCallback, useEffect } from 'react';
import { Loader2, X, ArrowRight } from 'lucide-react';
import AppShell from '../components/AppShell';
import { useUsage } from '../hooks/useUsage';
import { useFetch } from '../hooks/useFetch';

// --- Plan display constants (client-side copy only — server enforces limits) ---

const TIER_DISPLAY = [
  { tier: 'free' as const, name: 'Free', price: '$0 /mo', matchRuns: '1 match run / month', stores: 'Up to 3 stores', upgradeTo: 'pro' as const },
  { tier: 'pro' as const, name: 'Pro', price: '$10 /mo AUD', matchRuns: '10 match runs / month', stores: 'Up to 10 stores', upgradeTo: 'enterprise' as const },
  { tier: 'enterprise' as const, name: 'Enterprise', price: '$100 /mo AUD', matchRuns: 'Unlimited match runs', stores: 'Unlimited stores', upgradeTo: null },
] as const;

// --- Helper functions ---

function tierOrder(tier: string): number {
  if (tier === 'enterprise') return 2;
  if (tier === 'pro') return 1;
  return 0;
}

function storeLimit(tier: string): string {
  if (tier === 'enterprise') return '\u221E';
  if (tier === 'pro') return '10';
  return '3';
}

// Usage row color classes per UI-SPEC Interaction States
function usageColorClass(count: number, limit: number): string {
  if (limit === -1) return 'text-[var(--ink-muted)]'; // unlimited
  if (count >= limit) return 'text-[var(--color-critical-text)]'; // at cap — red
  if (count >= limit * 0.8) return 'text-[var(--color-warning-text)]'; // >=80% — amber
  return 'text-[var(--ink-muted)]'; // neutral
}

function storeColorClass(storeCount: number, tier: string): string {
  const max = tier === 'enterprise' ? Infinity : tier === 'pro' ? 10 : 3;
  if (max === Infinity) return 'text-[var(--ink-muted)]';
  if (storeCount >= max) return 'text-[var(--color-critical-text)]';
  if (storeCount >= max * 0.8) return 'text-[var(--color-warning-text)]';
  return 'text-[var(--ink-muted)]';
}

// --- BillingPage component ---

export default function BillingPage() {
  const { usage, loading, refresh } = useUsage();
  const fetchApi = useFetch();
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null); // tier being checked out
  const [portalLoading, setPortalLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [checkoutConfirming, setCheckoutConfirming] = useState(false);
  const [checkoutError, setCheckoutError] = useState(false);
  const [upgradeError, setUpgradeError] = useState(false); // create-checkout or portal failure

  // Effect: On checkout=success, call the synchronous session confirm endpoint (BILLING-09)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('checkout') !== 'success') return;

    const sessionId = params.get('session_id');
    if (!sessionId) {
      setCheckoutError(true);
      return;
    }

    setCheckoutConfirming(true);
    let cancelled = false;

    const confirmCheckout = async () => {
      try {
        const res = await fetchApi(`/api/billing/checkout-session/${sessionId}`);
        if (cancelled) return;

        if (res.ok) {
          const data = (await res.json()) as { plan_tier: string };
          // Refresh usage to pick up the new plan_tier written by the endpoint
          await refresh();
          if (cancelled) return;

          setCheckoutConfirming(false);
          const tierName = data.plan_tier === 'enterprise' ? 'PharmIQ Enterprise' : 'PharmIQ Pro';
          setToastMessage(`You're now on ${tierName}`);
          setTimeout(() => setToastMessage(null), 3000);
          window.history.replaceState({}, '', '/billing');
        } else {
          if (cancelled) return;
          setCheckoutError(true);
          setCheckoutConfirming(false);
        }
      } catch {
        if (cancelled) return;
        setCheckoutError(true);
        setCheckoutConfirming(false);
      }
    };

    confirmCheckout();

    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // handleUpgrade — calls create-checkout with tier param (D-04, D-17)
  // Returns { url } for new subscribers (Checkout redirect) or { plan_tier } for in-place upgrades.
  const handleUpgrade = useCallback(async (tier: 'pro' | 'enterprise') => {
    setCheckoutLoading(tier);
    try {
      const res = await fetchApi('/api/billing/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier }),
      });
      if (res.ok) {
        const data = (await res.json()) as { url?: string; plan_tier?: string };
        if (data.url) {
          window.location.href = data.url;
        } else if (data.plan_tier) {
          // In-place upgrade (existing subscriber) — refresh usage and show toast
          await refresh();
          const tierName = data.plan_tier === 'enterprise' ? 'PharmIQ Enterprise' : 'PharmIQ Pro';
          setToastMessage(`You're now on ${tierName}`);
          setTimeout(() => setToastMessage(null), 3000);
        }
      } else {
        setUpgradeError(true);
      }
    } catch {
      setUpgradeError(true);
    } finally {
      setCheckoutLoading(null);
    }
  }, [fetchApi, refresh]);

  // handleManageSubscription — opens Stripe Customer Portal (D-05, D-06)
  const handleManageSubscription = useCallback(async () => {
    setPortalLoading(true);
    try {
      const res = await fetchApi('/api/billing/create-portal-session', { method: 'POST' });
      if (res.ok) {
        const { url } = (await res.json()) as { url: string };
        window.location.href = url;
      } else {
        setUpgradeError(true);
      }
    } catch {
      setUpgradeError(true);
    } finally {
      setPortalLoading(false);
    }
  }, [fetchApi]);

  return (
    <AppShell>
      {/* Toast notification (D-11) */}
      {toastMessage && (
        <div
          className="fixed top-4 right-4 z-50 rounded-lg bg-[var(--color-teal)] text-white px-5 py-4 flex items-center gap-3 shadow-lg max-w-sm"
          role="status"
          aria-live="polite"
        >
          <span className="text-sm font-medium">
            {toastMessage}
          </span>
          <button
            onClick={() => setToastMessage(null)}
            className="text-white/70 hover:text-white"
            aria-label="Dismiss notification"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Upgrade/portal error banner */}
      {upgradeError && (
        <div
          className="mb-4 rounded-md flex items-center justify-between gap-3 px-4 py-3"
          style={{ border: '1px solid rgba(220,38,38,0.35)', borderRadius: 6, background: 'var(--color-critical-bg)', }}
        >
          <p className="text-sm text-[var(--color-critical-text)]">Something went wrong. Please try again or refresh the page.</p>
          <button
            onClick={() => setUpgradeError(false)}
            className="text-[var(--color-critical-text)] hover:text-[var(--color-critical-text)]"
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Page header (D-01) */}
      <h1
        className="text-[28px] font-bold text-[var(--ink)] mb-6"
      >
        Billing
      </h1>

      {loading ? (
        <p className="text-sm text-[var(--ink-meta)]">
          Loading billing info...
        </p>
      ) : !usage ? (
        <p className="text-sm text-[var(--ink-meta)]">
          Could not load billing info. Refresh the page to try again.
        </p>
      ) : checkoutConfirming ? (
        /* Checkout confirming spinner state (D-10) */
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <Loader2
            className="animate-spin"
            size={24}
            style={{ color: 'var(--color-teal-text)' }}
            aria-label="Confirming upgrade"
          />
          <p className="text-sm text-[var(--ink-meta)]">
            Confirming your upgrade...
          </p>
        </div>
      ) : checkoutError ? (
        /* Session fetch failure state (D-12) */
        <div className="rounded-xl border-2 border-[var(--color-critical)] bg-[var(--surface-2)] p-6 max-w-md">
          <p className="text-sm text-[var(--ink)] mb-4">
            Upgrade confirmation failed — please refresh or contact support.
          </p>
          <button
            onClick={() => { setCheckoutError(false); window.location.reload(); }}
            className="bg-[var(--color-teal)] text-white text-sm font-semibold rounded-md px-4 min-h-[44px] hover:bg-[var(--color-teal-hover)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-teal)]"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Usage row (D-01) */}
          <div
            className="bg-[var(--surface-2)] rounded-lg px-4 py-3 mb-6"
          >
            <span className={`text-sm ${usageColorClass(usage.count, usage.limit)}`}>
              Match runs: {usage.count}/{usage.limit === -1 ? '\u221E' : usage.limit} this month
            </span>
            <span className="text-sm text-[var(--ink-muted)] mx-2">{'\u2022'}</span>
            <span className={`text-sm ${storeColorClass(usage.store_count, usage.plan_tier)}`}>
              Stores: {usage.store_count}/{storeLimit(usage.plan_tier)}
            </span>
          </div>

          {/* Pricing cards (D-02, D-03, D-04) */}
          <div className="flex gap-6 mb-8">
            {TIER_DISPLAY.map(tierInfo => {
              const isCurrent = usage.plan_tier === tierInfo.tier;
              const isHigherTier = tierOrder(tierInfo.tier) > tierOrder(usage.plan_tier);

              return (
                <div
                  key={tierInfo.tier}
                  className={`rounded-xl border-2 bg-[var(--surface-2)] p-6 flex flex-col gap-4 flex-1 ${
                    isCurrent ? 'border-[var(--color-teal)]' : 'border-[var(--hairline-strong)]'
                  }`}
                >
                  {/* Current plan badge (D-03) */}
                  {isCurrent && (
                    <span className="inline-flex items-center self-start rounded-full bg-[var(--color-teal)] text-white text-xs font-semibold px-3 py-1">
                      Current plan
                    </span>
                  )}

                  {/* Plan name */}
                  <h2
                    className="text-lg font-semibold text-[var(--ink)]"
                    style={{ lineHeight: '1.2' }}
                  >
                    {tierInfo.name}
                  </h2>

                  {/* Price */}
                  <p className="text-lg font-semibold text-[var(--ink)]" style={{ lineHeight: '1.2' }}>
                    {tierInfo.price.split(' ')[0]}
                    <span className="text-sm font-normal text-[var(--ink-muted)]">
                      {' '}{tierInfo.price.split(' ').slice(1).join(' ')}
                    </span>
                  </p>

                  {/* Limits */}
                  <div className="flex flex-col gap-1">
                    <p className="text-sm text-[var(--ink-muted)]">{tierInfo.matchRuns}</p>
                    <p className="text-sm text-[var(--ink-muted)]">{tierInfo.stores}</p>
                  </div>

                  {/* CTA button (D-04) */}
                  <div className="mt-auto">
                    {isCurrent ? null : isHigherTier && tierInfo.tier !== 'free' ? (
                      <button
                        onClick={() => handleUpgrade(tierInfo.tier as 'pro' | 'enterprise')}
                        disabled={checkoutLoading !== null}
                        className="w-full min-h-[44px] rounded-md text-sm font-semibold bg-[var(--color-teal)] text-white hover:bg-[var(--color-teal-hover)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-teal)] disabled:opacity-50"
                      >
                        {checkoutLoading === tierInfo.tier ? (
                          <Loader2 className="animate-spin mx-auto" size={16} />
                        ) : (
                          `Upgrade to ${tierInfo.name}`
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Manage subscription link (D-05) */}
          {usage.plan_tier !== 'free' && (
            <button
              onClick={handleManageSubscription}
              disabled={portalLoading}
              className="text-sm text-[var(--color-teal-text)] hover:underline flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-teal)] min-h-[44px]"
            >
              Manage subscription
              {portalLoading ? (
                <Loader2 className="animate-spin" size={14} />
              ) : (
                <ArrowRight size={14} />
              )}
            </button>
          )}
        </>
      )}
    </AppShell>
  );
}
