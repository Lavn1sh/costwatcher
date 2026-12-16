import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import { AppShell } from '@astryxdesign/core/AppShell';
import { SideNav, SideNavHeading, SideNavItem } from '@astryxdesign/core/SideNav';
import { VStack, HStack, Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Card } from '@astryxdesign/core/Card';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Divider } from '@astryxdesign/core/Divider';

import {
  MagnifyingGlassIcon,
  HomeIcon,
  BellIcon,
  Cog6ToothIcon,
  UsersIcon,
  UserGroupIcon,
  ShieldCheckIcon,
  BookOpenIcon,
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
  CurrencyDollarIcon,
  MoonIcon,
  SunIcon,
  ArrowRightOnRectangleIcon,
} from '@heroicons/react/24/outline';

import {
  ComposedChart, Line, Bar, XAxis, ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend,
} from 'recharts';

import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider, useToast } from './contexts/ToastContext';
import { EmptyState, ErrorBanner, Skeleton, SkeletonRows } from './components/ui';

const Login = lazy(() => import('./components/Login').then((m) => ({ default: m.Login })));
const Join = lazy(() => import('./components/Join').then((m) => ({ default: m.Join })));
const Teams = lazy(() => import('./components/Teams').then((m) => ({ default: m.Teams })));
const Settings = lazy(() => import('./components/Settings').then((m) => ({ default: m.Settings })));
const Users = lazy(() => import('./components/Users').then((m) => ({ default: m.Users })));
const Policies = lazy(() => import('./components/Policies').then((m) => ({ default: m.Policies })));

// --- COMPONENTS ---

function CustomCard({
  title,
  children,
  description,
  badgeValue,
  badgePositive,
}: {
  title: string;
  children: React.ReactNode;
  description?: string;
  badgeValue?: string;
  badgePositive?: boolean;
}) {
  return (
    <Card padding={5}>
      <VStack gap={3} height="fill">
        <HStack hAlign="between" vAlign="start">
          <Text type="supporting" weight="semibold" color="secondary">
            {title}
          </Text>
          {badgeValue && (
            <HStack gap={1} vAlign="center">
              <Icon
                icon={badgePositive ? ArrowTrendingUpIcon : ArrowTrendingDownIcon}
                size="sm"
                style={{ color: badgePositive ? 'var(--cw-accent-text)' : 'var(--cw-amber-text)' }}
              />
              <Text
                type="supporting"
                weight="semibold"
                style={{ color: badgePositive ? 'var(--cw-accent-text)' : 'var(--cw-amber-text)' }}
              >
                {badgeValue}
              </Text>
            </HStack>
          )}
        </HStack>
        <div style={{ flexGrow: 1 }}>{children}</div>
        {description && (
          <Text type="supporting" color="secondary" style={{ lineHeight: 1.4 }}>
            {description}
          </Text>
        )}
      </VStack>
    </Card>
  );
}

const TIME_RANGE_MAP: Record<string, string> = {
  'This Month': 'this_month',
  'Last Month': 'last_month',
  'Last 3 Months': 'last_3_months',
  'All Time': 'all_time',
};

const NAV_PATHS: Record<string, string> = {
  Dashboard: '/',
  Teams: '/teams',
  Alerts: '/alerts',
  Policies: '/policies',
  Users: '/users',
  Settings: '/settings',
};

function navFromPath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const entry = Object.entries(NAV_PATHS).find(([, path]) => path === clean);
  return entry ? entry[0] : 'Dashboard';
}

function formatAlertDetails(alert: any): string {
  if (alert.message) return alert.message;
  const details = alert.details;
  if (!details) return '';
  if (typeof details === 'string') return details;
  if (details.message) return details.message;
  if (alert.type === 'anomaly') {
    const cur = Number(details.current_cost || 0).toFixed(2);
    const mean = Number(details.historical_mean || 0).toFixed(2);
    return `Current ${details.interval || '15m'} spend ($${cur}) exceeded historical baseline ($${mean}) for ${details.provider_name || 'provider'}.`;
  }
  if (alert.type === 'budget_warning' || alert.type === 'budget_critical') {
    const spend = Number(details.current_spend || 0).toFixed(2);
    const budget = Number(details.budget_amount || 0).toFixed(2);
    return `Team spend is $${spend} of $${budget} (${details.usage_percentage}% used).`;
  }
  return JSON.stringify(details);
}

// --- DASHBOARD LAYOUT ---

function DashboardApp() {
  const { user, token, logout, refreshSession, isLoading } = useAuth();
  const toast = useToast();
  const [activeNav, setActiveNavState] = useState(() => navFromPath(window.location.pathname));
  const [timeRange, setTimeRange] = useState('This Month');
  const [mode, setMode] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('costwatcher_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.dataset.cwTheme = mode;
    localStorage.setItem('costwatcher_theme', mode);
  }, [mode]);

  const setActiveNav = (nav: string) => {
    setActiveNavState(nav);
    const nextPath = NAV_PATHS[nav] || '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ nav }, '', nextPath);
    }
  };

  useEffect(() => {
    const onPopState = () => setActiveNavState(navFromPath(window.location.pathname));
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setSearchQuery('');
        searchInputRef.current?.blur();
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchQuery('');
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  const [costTrendData, setCostTrendData] = useState<any[]>([]);
  const [alertsData, setAlertsData] = useState<any[]>([]);
  const [topUsersData, setTopUsersData] = useState<any[]>([]);
  const [providerSplitData, setProviderSplitData] = useState<any[]>([]);
  const [breakdownDimension, setBreakdownDimension] = useState<'team' | 'provider' | 'model' | 'project'>('team');
  const [tagsData, setTagsData] = useState<any[]>([]);
  const [budgetsData, setBudgetsData] = useState<any[]>([]);
  const [teamsList, setTeamsList] = useState<any[]>([]);
  const [selectedTeamFilter, setSelectedTeamFilter] = useState('');
  const [usageEvents, setUsageEvents] = useState<any[]>([]);
  const [usageTotal, setUsageTotal] = useState(0);
  const [usageOffset, setUsageOffset] = useState(0);
  const [liveFeedEnabled, setLiveFeedEnabled] = useState(false);
  const usagePageSize = 15;
  const [totalSpend, setTotalSpend] = useState(0);
  const [forecastedSpend, setForecastedSpend] = useState(0);
  const [cacheHitRate, setCacheHitRate] = useState(0);
  const [alertStatusFilter, setAlertStatusFilter] = useState<'all' | 'open' | 'acknowledged' | 'resolved'>('all');
  const [connectedChannels, setConnectedChannels] = useState<any[]>([]);
  const [notifyingAlertId, setNotifyingAlertId] = useState<string | null>(null);
  const [updatingAlertId, setUpdatingAlertId] = useState<string | null>(null);
  const [exportingType, setExportingType] = useState<'csv' | 'pdf' | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [usageLoading, setUsageLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [onboarding, setOnboarding] = useState<{
    hasProviderKey: boolean;
    hasApiKey: boolean;
    hasFirstRequest: boolean;
    hasBudgetOrChannel: boolean;
    completedCount: number;
    totalSteps: number;
  } | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  // Handle ?verify_email=<token> link automatically
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verify_email');
    if (!verifyToken) return;

    params.delete('verify_email');
    const cleanUrl = params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.pathname;
    window.history.replaceState({}, document.title, cleanUrl);

    fetch('/api/v1/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: verifyToken }),
    })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (ok) {
          toast.success(d.data?.message || 'Email verified successfully');
          refreshSession();
        } else {
          toast.error(d.error || 'Email verification link is invalid or expired');
        }
      })
      .catch(() => toast.error('Failed to verify email'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load 3-step onboarding checklist status for new organizations
  useEffect(() => {
    if (!token || !user?.orgId) return;
    const dismissed = localStorage.getItem(`cw_onboarding_dismissed_${user.orgId}`) === '1';
    setOnboardingDismissed(dismissed);
    if (dismissed) return;

    fetch('/api/v1/org/onboarding-status', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res?.data) setOnboarding(res.data);
      })
      .catch(() => {});
  }, [token, user?.orgId, activeNav]);

  // Fetch teams list & connected notification channels
  useEffect(() => {
    if (!token) return;
    if (user?.role === 'org_admin' || user?.role === 'org_owner') {
      fetch('/api/v1/teams', { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => r.json())
        .then((data) => {
          if (data.data) setTeamsList(data.data);
        })
        .catch(() => {});
    }
    fetch('/api/v1/policies/channels', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((data) => {
        if (data.data) setConnectedChannels(data.data);
      })
      .catch(() => {});
  }, [token, user?.role, activeNav]);

  // Reset pagination when filters change
  useEffect(() => {
    setUsageOffset(0);
  }, [timeRange, selectedTeamFilter]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setDashboardLoading(true);
    setDashboardError('');

    const rangeParam = TIME_RANGE_MAP[timeRange] || 'this_month';
    const qs = new URLSearchParams({ range: rangeParam });
    if (selectedTeamFilter) qs.set('team_id', selectedTeamFilter);
    const rangeQuery = `?${qs.toString()}`;
    const teamOnlyQuery = selectedTeamFilter ? `?team_id=${encodeURIComponent(selectedTeamFilter)}` : '';
    const breakdownQs = new URLSearchParams(qs);
    breakdownQs.set('dimension', breakdownDimension);

    const headers = { Authorization: `Bearer ${token}` };

    Promise.all([
      fetch(`/api/v1/dashboard/cost-over-time${rangeQuery}`, { headers }).then((r) => {
        if (!r.ok) throw new Error('Failed to load cost metrics');
        return r.json();
      }),
      fetch(`/api/v1/dashboard/forecast${teamOnlyQuery}`, { headers }).then((r) => r.json()),
      fetch(`/api/v1/dashboard/cost-breakdown?${breakdownQs.toString()}`, { headers }).then((r) => r.json()),
      fetch(`/api/v1/dashboard/budget-status${teamOnlyQuery}`, { headers }).then((r) => r.json()),
      fetch('/api/v1/alerts', { headers }).then((r) => r.json()),
      fetch(`/api/v1/dashboard/top-users${rangeQuery}`, { headers }).then((r) => r.json()),
      fetch(`/api/v1/dashboard/tags${rangeQuery}`, { headers }).then((r) => r.json()),
    ])
      .then(([costData, forecastData, breakdownData, budgetData, alertsRes, topUsersRes, tagsRes]) => {
        if (cancelled) return;

        let formatted: any[] = [];
        if (costData.data?.series) {
          formatted = costData.data.series.map((d: any) => ({
            name: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
            total: Number(d.total_cost),
          }));
        }
        if (rangeParam === 'this_month' && forecastData.data?.forecast) {
          const forecastPoints = forecastData.data.forecast.map((d: any) => ({
            name: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
            forecast: Number(d.forecasted_cost),
          }));
          formatted = [...formatted, ...forecastPoints];
        }
        setCostTrendData(formatted);
        setTotalSpend(formatted.reduce((sum: number, curr: any) => sum + (curr.total || 0), 0));
        setForecastedSpend(Number(forecastData.data?.projectedTotal || 0));

        if (costData.data?.series) {
          let reqs = 0;
          let hits = 0;
          costData.data.series.forEach((d: any) => {
            reqs += Number(d.request_count || 0);
            hits += Number(d.cache_hits || 0);
          });
          setCacheHitRate(reqs > 0 ? (hits / reqs) * 100 : 0);
        }

        if (breakdownData.data?.items) {
          const colors = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#64748b'];
          setProviderSplitData(
            breakdownData.data.items.map((item: any, i: number) => ({
              name: item.name,
              value: Number(item.total_cost),
              color: colors[i % colors.length],
            }))
          );
        } else {
          setProviderSplitData([]);
        }

        setBudgetsData(budgetData.data?.budgets || []);
        setAlertsData(alertsRes.data || []);
        setTopUsersData(topUsersRes.data?.users || []);
        setTagsData(tagsRes.data?.tags || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setDashboardError(err instanceof Error ? err.message : 'Unable to load dashboard data.');
      })
      .finally(() => {
        if (!cancelled) setDashboardLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, timeRange, selectedTeamFilter, breakdownDimension, refreshKey]);

  // Fetch paginated recent usage events
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setUsageLoading(true);
    const rangeParam = TIME_RANGE_MAP[timeRange] || 'this_month';
    const qs = new URLSearchParams({
      range: rangeParam,
      limit: String(usagePageSize),
      offset: String(usageOffset),
    });
    if (selectedTeamFilter) qs.set('team_id', selectedTeamFilter);

    fetch(`/api/v1/dashboard/usage-events?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data.data?.events) {
          setUsageEvents(data.data.events);
          setUsageTotal(data.meta?.total || 0);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setUsageLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, timeRange, selectedTeamFilter, usageOffset, refreshKey]);

  // Optional SSE live request feed
  useEffect(() => {
    if (!token || !liveFeedEnabled) return;
    const qs = new URLSearchParams({ token });
    if (selectedTeamFilter) qs.set('team_id', selectedTeamFilter);
    const es = new EventSource(`/api/v1/dashboard/stream?${qs.toString()}`);

    es.addEventListener('usage', (evt: MessageEvent) => {
      try {
        const incoming = JSON.parse(evt.data);
        const teamName = teamsList.find((t) => t.id === incoming.team_id)?.name || incoming.team_name || incoming.team_id;
        setUsageEvents((prev) => [{ ...incoming, team_name: teamName }, ...prev].slice(0, usagePageSize));
        setUsageTotal((t) => t + 1);
      } catch {
        // Ignore malformed SSE event
      }
    });

    es.onerror = () => {
      es.close();
      setLiveFeedEnabled(false);
    };

    return () => {
      es.close();
    };
  }, [token, liveFeedEnabled, selectedTeamFilter, teamsList]);

  const handleGenerateReport = async (type: 'csv' | 'pdf') => {
    setExportingType(type);
    try {
      const rangeParam = TIME_RANGE_MAP[timeRange] || 'this_month';
      const qs = new URLSearchParams({ range: rangeParam });
      if (selectedTeamFilter) qs.set('team_id', selectedTeamFilter);
      const query =
        type === 'csv'
          ? `?${qs.toString()}`
          : selectedTeamFilter
            ? `?team_id=${encodeURIComponent(selectedTeamFilter)}`
            : '';
      const res = await fetch(`/api/v1/dashboard/export/${type}${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `costwatcher-report-${new Date().toISOString().split('T')[0]}.${type}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Exported ${type.toUpperCase()} report`);
    } catch {
      toast.error(`Failed to generate ${type.toUpperCase()} report.`);
    } finally {
      setExportingType(null);
    }
  };

  const toggleMode = () => setMode((m) => (m === 'light' ? 'dark' : 'light'));

  if (isLoading) {
    return (
      <Theme theme={neutralTheme} mode={mode}>
        <div
          role="status"
          aria-live="polite"
          style={{
            minHeight: '100svh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'var(--cw-bg)',
            color: 'var(--cw-text)',
          }}
        >
          <VStack gap={3} hAlign="center">
            <div className="cw-logo-mark" style={{ width: 38, height: 38 }}>
              <CurrencyDollarIcon style={{ width: 22, height: 22 }} />
            </div>
            <Text type="supporting" color="secondary">
              Loading CostWatcher...
            </Text>
          </VStack>
        </div>
      </Theme>
    );
  }

  if (!user) {
    const urlParams = new URLSearchParams(window.location.search);
    const inviteToken = urlParams.get('invite');
    const resetToken = urlParams.get('reset');
    return (
      <Theme theme={neutralTheme} mode={mode}>
        <Suspense
          fallback={
            <div style={{ minHeight: '100svh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--cw-bg)' }}>
              <Text type="supporting" color="secondary">Loading...</Text>
            </div>
          }
        >
          {inviteToken ? (
            <Join token={inviteToken} mode={mode} onToggleMode={toggleMode} />
          ) : (
            <Login resetToken={resetToken} mode={mode} onToggleMode={toggleMode} />
          )}
        </Suspense>
      </Theme>
    );
  }

  const userInitials = (user.name || user.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  const openAlertsCount = alertsData.filter((a) => a.status === 'open').length;

  const handleNotifyAlert = async (alertId: string) => {
    setNotifyingAlertId(alertId);
    try {
      const res = await fetch(`/api/v1/alerts/${alertId}/notify`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to send alert notification');
        return;
      }
      toast.success(data.data?.message || 'Alert sent to connected channels');
    } catch {
      toast.error('Failed to send alert notification');
    } finally {
      setNotifyingAlertId(null);
    }
  };

  const handleUpdateAlertStatus = async (alertId: string, action: 'acknowledge' | 'resolve') => {
    setUpdatingAlertId(alertId);
    try {
      const res = await fetch(`/api/v1/alerts/${alertId}/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        toast.error(`Failed to ${action} alert`);
        return;
      }
      const nextStatus = action === 'acknowledge' ? 'acknowledged' : 'resolved';
      setAlertsData((prev) => prev.map((a) => (a.id === alertId ? { ...a, status: nextStatus } : a)));
      toast.success(action === 'acknowledge' ? 'Alert acknowledged' : 'Alert resolved');
    } catch {
      toast.error(`Failed to ${action} alert`);
    } finally {
      setUpdatingAlertId(null);
    }
  };

  const handleResendVerification = async () => {
    if (!token) return;
    setResendingVerification(true);
    try {
      const res = await fetch('/api/v1/auth/resend-verification', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to resend verification email');
        return;
      }
      toast.success(data.data?.message || 'Verification email sent');
    } catch {
      toast.error('Failed to resend verification email');
    } finally {
      setResendingVerification(false);
    }
  };

  const showTopExport = activeNav === 'Dashboard' || activeNav === 'Alerts';

  return (
    <Theme theme={neutralTheme} mode={mode}>
      <AppShell
        variant="wash"
        contentPadding={0}
        sideNav={
          <SideNav
            header={
              <SideNavHeading
                heading="CostWatcher"
                icon={
                  <div className="cw-logo-mark">
                    <CurrencyDollarIcon style={{ width: 18, height: 18 }} />
                  </div>
                }
              />
            }
            footer={
              <VStack gap={2}>
                <SideNavItem
                  label="API Docs"
                  icon={<Icon icon={BookOpenIcon} />}
                  onClick={() => window.open('/api/docs', '_blank', 'noopener,noreferrer')}
                />
                <SideNavItem
                  label={mode === 'light' ? 'Dark Mode' : 'Light Mode'}
                  icon={<Icon icon={mode === 'light' ? MoonIcon : SunIcon} />}
                  onClick={toggleMode}
                />
                <SideNavItem
                  label="Log out"
                  icon={<Icon icon={ArrowRightOnRectangleIcon} />}
                  onClick={logout}
                />
                <Divider />
                <HStack gap={3} vAlign="center" padding={2}>
                  <div className="cw-avatar" aria-hidden="true">
                    {userInitials}
                  </div>
                  <VStack gap={0} style={{ minWidth: 0 }}>
                    <Text type="body" weight="semibold" maxLines={1}>
                      {user.name}
                    </Text>
                    <Text type="supporting" color="secondary" style={{ textTransform: 'capitalize' }}>
                      {user.role.replace('_', ' ')}
                    </Text>
                  </VStack>
                </HStack>
              </VStack>
            }
          >
            <div ref={searchContainerRef} style={{ padding: '0 12px 16px 12px', position: 'relative' }}>
              <div className="cw-search-box">
                <Icon icon={MagnifyingGlassIcon} size="sm" color="secondary" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Jump to... (Ctrl+K)"
                  aria-label="Quick search"
                  style={{
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    color: 'var(--cw-text)',
                    fontSize: 13,
                    width: '100%',
                    boxShadow: 'none',
                    padding: 0,
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--cw-text-secondary)',
                      cursor: 'pointer',
                      fontSize: 15,
                      lineHeight: 1,
                      padding: '0 2px',
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              {searchQuery.trim().length > 0 &&
                (() => {
                  const q = searchQuery.trim().toLowerCase();
                  const availablePages = ['Dashboard', 'Teams', 'Alerts', 'Settings']
                    .concat(['org_admin', 'org_owner', 'team_lead'].includes(user.role) ? ['Policies'] : [])
                    .concat(['org_admin', 'org_owner'].includes(user.role) ? ['Users'] : []);
                  const matchedPages = availablePages.filter((p) => p.toLowerCase().includes(q));
                  const matchedTeams = teamsList.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 4);
                  const matchedAlerts = alertsData.filter((a) => (a.title || '').toLowerCase().includes(q)).slice(0, 3);
                  const hasResults = matchedPages.length + matchedTeams.length + matchedAlerts.length > 0;
                  return (
                    <div
                      role="listbox"
                      aria-label="Quick search results"
                      style={{
                        position: 'absolute',
                        left: 12,
                        right: 12,
                        top: 44,
                        zIndex: 60,
                        backgroundColor: 'var(--cw-surface)',
                        color: 'var(--cw-text)',
                        border: '1px solid var(--cw-border-strong)',
                        borderRadius: 8,
                        boxShadow: 'var(--cw-shadow)',
                        padding: 6,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                    >
                      {matchedPages.map((p) => (
                        <button
                          key={`page-${p}`}
                          type="button"
                          className="cw-search-item"
                          onClick={() => {
                            setActiveNav(p);
                            setSearchQuery('');
                          }}
                        >
                          Go to <strong>{p}</strong>
                        </button>
                      ))}
                      {matchedTeams.map((t) => (
                        <button
                          key={`team-${t.id}`}
                          type="button"
                          className="cw-search-item"
                          onClick={() => {
                            setSelectedTeamFilter(t.id);
                            setActiveNav('Dashboard');
                            setSearchQuery('');
                          }}
                        >
                          Filter team: <strong>{t.name}</strong>
                        </button>
                      ))}
                      {matchedAlerts.map((a) => (
                        <button
                          key={`alert-${a.id}`}
                          type="button"
                          className="cw-search-item"
                          onClick={() => {
                            setActiveNav('Alerts');
                            setSearchQuery('');
                          }}
                        >
                          Alert: <strong>{a.title}</strong>
                        </button>
                      ))}
                      {!hasResults && (
                        <div style={{ padding: '6px 10px', fontSize: 12.5, color: 'var(--cw-text-secondary)' }}>
                          No matches for "{searchQuery.trim()}"
                        </div>
                      )}
                    </div>
                  );
                })()}
            </div>

            <SideNavItem
              label="Dashboard"
              icon={<Icon icon={HomeIcon} />}
              isSelected={activeNav === 'Dashboard'}
              onClick={() => setActiveNav('Dashboard')}
            />
            <SideNavItem
              label="Teams"
              icon={<Icon icon={UserGroupIcon} />}
              isSelected={activeNav === 'Teams'}
              onClick={() => setActiveNav('Teams')}
            />
            <SideNavItem
              label={openAlertsCount > 0 ? `Alerts (${openAlertsCount})` : 'Alerts'}
              icon={<Icon icon={BellIcon} />}
              isSelected={activeNav === 'Alerts'}
              onClick={() => setActiveNav('Alerts')}
            />
            {(user.role === 'org_admin' || user.role === 'org_owner' || user.role === 'team_lead') && (
              <SideNavItem
                label="Policies"
                icon={<Icon icon={ShieldCheckIcon} />}
                isSelected={activeNav === 'Policies'}
                onClick={() => setActiveNav('Policies')}
              />
            )}
            <div style={{ flexGrow: 1 }} />
            {(user.role === 'org_admin' || user.role === 'org_owner') && (
              <SideNavItem
                label="Users"
                icon={<Icon icon={UsersIcon} />}
                isSelected={activeNav === 'Users'}
                onClick={() => setActiveNav('Users')}
              />
            )}
            <SideNavItem
              label="Settings"
              icon={<Icon icon={Cog6ToothIcon} />}
              isSelected={activeNav === 'Settings'}
              onClick={() => setActiveNav('Settings')}
            />
          </SideNav>
        }
      >
        <Layout>
          <LayoutContent padding={6}>
            <VStack gap={6} style={{ width: '100%' }}>
              {/* Header Area */}
              <VStack gap={4}>
                <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                  <Heading level={2}>{activeNav}</Heading>
                  {showTopExport && (
                    <HStack gap={2} vAlign="center">
                      <Button
                        label="Export CSV"
                        variant="secondary"
                        size="sm"
                        isLoading={exportingType === 'csv'}
                        isDisabled={exportingType !== null}
                        onClick={() => handleGenerateReport('csv')}
                      />
                      <Button
                        label="Export PDF"
                        variant="primary"
                        size="sm"
                        isLoading={exportingType === 'pdf'}
                        isDisabled={exportingType !== null}
                        onClick={() => handleGenerateReport('pdf')}
                      />
                    </HStack>
                  )}
                </HStack>

                {activeNav === 'Dashboard' && (
                  <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                    <HStack
                      gap={1}
                      vAlign="center"
                      style={{
                        backgroundColor: 'var(--cw-surface)',
                        padding: 4,
                        borderRadius: 8,
                        border: '1px solid var(--cw-border)',
                        flexWrap: 'wrap',
                      }}
                    >
                      {['This Month', 'Last Month', 'Last 3 Months', 'All Time'].map((tab) => (
                        <Button
                          key={tab}
                          size="sm"
                          label={tab}
                          variant={timeRange === tab ? 'secondary' : 'ghost'}
                          onClick={() => setTimeRange(tab)}
                        />
                      ))}
                    </HStack>
                    {(user.role === 'org_admin' || user.role === 'org_owner') && teamsList.length > 0 && (
                      <select
                        className="cw-select"
                        aria-label="Filter dashboard by team"
                        style={{ width: 220 }}
                        value={selectedTeamFilter}
                        onChange={(e) => setSelectedTeamFilter(e.target.value)}
                      >
                        <option value="">All Teams</option>
                        {teamsList.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </HStack>
                )}
              </VStack>

              {/* Email Verification Banner (when REQUIRE_EMAIL_VERIFICATION is active) */}
              {user.emailVerified === false && (
                <div className="cw-alert cw-alert--error" role="status">
                  <HStack hAlign="between" vAlign="center" gap={3} style={{ flexWrap: 'wrap' }}>
                    <Text type="body" style={{ color: 'var(--cw-red-text)' }}>
                      Please verify your email address ({user.email}) to unlock proxy API key creation and outbound alert delivery.
                    </Text>
                    <Button
                      variant="secondary"
                      size="sm"
                      label="Resend Verification Email"
                      isLoading={resendingVerification}
                      onClick={handleResendVerification}
                    />
                  </HStack>
                </div>
              )}

              {/* Dynamic Content based on Nav */}
              {activeNav === 'Dashboard' && (
                <VStack gap={6}>
                  {/* Dismissible 3-Step Guided Onboarding Checklist */}
                  {onboarding && !onboardingDismissed && onboarding.completedCount < onboarding.totalSteps && (
                    <Card padding={5}>
                      <VStack gap={4}>
                        <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 10 }}>
                          <HStack gap={2} vAlign="center">
                            <Heading level={4}>Getting Started</Heading>
                            <span className="cw-badge cw-badge--info">
                              {onboarding.completedCount} / {onboarding.totalSteps} complete
                            </span>
                          </HStack>
                          <Button
                            variant="ghost"
                            size="sm"
                            label="Dismiss"
                            onClick={() => {
                              localStorage.setItem(`cw_onboarding_dismissed_${user.orgId}`, '1');
                              setOnboardingDismissed(true);
                            }}
                          />
                        </HStack>
                        <div className="cw-kpi-grid">
                          <div className="cw-list-item">
                            <VStack gap={2}>
                              <HStack hAlign="between" vAlign="center">
                                <Text type="body" weight="semibold">1. Connect Provider Key</Text>
                                <span className={`cw-badge ${onboarding.hasProviderKey ? 'cw-badge--success' : 'cw-badge--neutral'}`}>
                                  {onboarding.hasProviderKey ? 'Done' : 'Pending'}
                                </span>
                              </HStack>
                              <Text type="supporting" color="secondary">
                                Add an OpenAI, Anthropic, Gemini, or custom API key under Settings.
                              </Text>
                              {!onboarding.hasProviderKey && (user.role === 'org_owner' || user.role === 'org_admin') && (
                                <div>
                                  <Button variant="secondary" size="sm" label="Open Settings" onClick={() => setActiveNav('Settings')} />
                                </div>
                              )}
                            </VStack>
                          </div>
                          <div className="cw-list-item">
                            <VStack gap={2}>
                              <HStack hAlign="between" vAlign="center">
                                <Text type="body" weight="semibold">2. Send First Proxy Call</Text>
                                <span className={`cw-badge ${onboarding.hasApiKey && onboarding.hasFirstRequest ? 'cw-badge--success' : 'cw-badge--neutral'}`}>
                                  {onboarding.hasApiKey && onboarding.hasFirstRequest ? 'Done' : 'Pending'}
                                </span>
                              </HStack>
                              <Text type="supporting" color="secondary">
                                Generate a team key and route a request through /proxy/&lt;provider&gt;.
                              </Text>
                              {!(onboarding.hasApiKey && onboarding.hasFirstRequest) && (
                                <div>
                                  <Button variant="secondary" size="sm" label="Open Teams & Quickstart" onClick={() => setActiveNav('Teams')} />
                                </div>
                              )}
                            </VStack>
                          </div>
                          <div className="cw-list-item">
                            <VStack gap={2}>
                              <HStack hAlign="between" vAlign="center">
                                <Text type="body" weight="semibold">3. Add Guardrails</Text>
                                <span className={`cw-badge ${onboarding.hasBudgetOrChannel ? 'cw-badge--success' : 'cw-badge--neutral'}`}>
                                  {onboarding.hasBudgetOrChannel ? 'Done' : 'Pending'}
                                </span>
                              </HStack>
                              <Text type="supporting" color="secondary">
                                Set a monthly team budget or connect Slack/Discord/Webhook alerts.
                              </Text>
                              {!onboarding.hasBudgetOrChannel && (
                                <div>
                                  <Button variant="secondary" size="sm" label="Configure Alerts" onClick={() => setActiveNav('Policies')} />
                                </div>
                              )}
                            </VStack>
                          </div>
                        </div>
                      </VStack>
                    </Card>
                  )}

                  {dashboardError && (
                    <ErrorBanner
                      message={dashboardError}
                      onRetry={() => setRefreshKey((k) => k + 1)}
                    />
                  )}

                  {/* 4 Executive KPI Cards */}
                  <div className="cw-kpi-grid">
                    <CustomCard title="Total Spend" description={`Incurred during ${timeRange.toLowerCase()}.`}>
                      {dashboardLoading ? (
                        <Skeleton width={130} height={34} />
                      ) : (
                        <Text type="display-2" hasTabularNumbers>
                          ${totalSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </Text>
                      )}
                    </CustomCard>

                    <CustomCard title="Forecasted Month-End" description="MTD spend + projected daily trend.">
                      {dashboardLoading ? (
                        <Skeleton width={130} height={34} />
                      ) : (
                        <Text type="display-2" hasTabularNumbers>
                          ${forecastedSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </Text>
                      )}
                    </CustomCard>

                    <CustomCard title="Cache Hit Rate" description="Requests served from cache at $0 cost.">
                      {dashboardLoading ? (
                        <Skeleton width={96} height={34} />
                      ) : (
                        <Text type="display-2" hasTabularNumbers>
                          {cacheHitRate.toFixed(1)}%
                        </Text>
                      )}
                    </CustomCard>

                    <CustomCard title="Active Alerts" description="Open anomalies, budgets & tips.">
                      {dashboardLoading ? (
                        <Skeleton width={110} height={34} />
                      ) : (
                        <HStack gap={3} vAlign="center">
                          <Text type="display-2" hasTabularNumbers>
                            {openAlertsCount}
                          </Text>
                          <span className={`cw-badge ${openAlertsCount > 0 ? 'cw-badge--danger' : 'cw-badge--success'}`}>
                            {openAlertsCount > 0 ? 'Needs review' : 'All clear'}
                          </span>
                        </HStack>
                      )}
                    </CustomCard>
                  </div>

                  {/* Spend Trend & Forecast Trajectory */}
                  <Card padding={6}>
                    <VStack gap={4}>
                      <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 10 }}>
                        <VStack gap={1}>
                          <Heading level={4}>Cost Trend & Month-End Forecast</Heading>
                          <Text type="supporting" color="secondary">
                            Daily actual spend (bars) with projected month-end trajectory (dashed line).
                          </Text>
                        </VStack>
                        <HStack gap={2} vAlign="center">
                          <span className="cw-badge cw-badge--success">Actual</span>
                          <span className="cw-badge cw-badge--info">Forecast</span>
                        </HStack>
                      </HStack>
                      {dashboardLoading ? (
                        <Skeleton height={220} radius={8} />
                      ) : costTrendData.length === 0 ? (
                        <EmptyState
                          title="No spend recorded in this period"
                          description="Route LLM traffic through /proxy/<provider> using a team API key to populate daily cost and forecast charts."
                          actionLabel="Get Team API Key"
                          onAction={() => setActiveNav('Teams')}
                        />
                      ) : (
                        <div style={{ height: 220, width: '100%' }}>
                          <ResponsiveContainer>
                            <ComposedChart data={costTrendData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                              <Tooltip
                                cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                                contentStyle={{
                                  borderRadius: 8,
                                  backgroundColor: 'var(--cw-tooltip-bg)',
                                  color: 'var(--cw-tooltip-text)',
                                  border: '1px solid var(--cw-tooltip-border)',
                                  boxShadow: 'var(--cw-shadow)',
                                }}
                                labelStyle={{ color: 'var(--cw-tooltip-text)', fontWeight: 600 }}
                                itemStyle={{ color: 'var(--cw-tooltip-text)' }}
                                formatter={(value: any) => `$${Number(value).toFixed(2)}`}
                              />
                              <XAxis
                                dataKey="name"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fontSize: 12, fill: 'var(--cw-text-secondary)' }}
                              />
                              <Bar dataKey="total" name="Actual Spend" fill="#10b981" radius={[4, 4, 0, 0]} />
                              <Line
                                type="monotone"
                                dataKey="forecast"
                                name="Forecast"
                                stroke="#3b82f6"
                                strokeWidth={2.5}
                                dot={false}
                                strokeDasharray="5 5"
                              />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </VStack>
                  </Card>

                  <div className="cw-two-col">
                    <Card padding={6} style={{ display: 'flex', flexDirection: 'column', minHeight: 320 }}>
                      <HStack hAlign="between" vAlign="center" style={{ marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
                        <Heading level={4}>
                          {breakdownDimension === 'team'
                            ? 'Team Breakdown'
                            : breakdownDimension === 'provider'
                              ? 'Provider Breakdown'
                              : breakdownDimension === 'model'
                                ? 'Model Breakdown'
                                : 'Project Breakdown'}
                        </Heading>
                        <HStack gap={1}>
                          {(['team', 'provider', 'model', 'project'] as const).map((dim) => (
                            <Button
                              key={dim}
                              size="sm"
                              variant={breakdownDimension === dim ? 'secondary' : 'ghost'}
                              label={
                                dim === 'team'
                                  ? 'Team'
                                  : dim === 'provider'
                                    ? 'Provider'
                                    : dim === 'model'
                                      ? 'Model'
                                      : 'Project'
                              }
                              onClick={() => setBreakdownDimension(dim)}
                            />
                          ))}
                        </HStack>
                      </HStack>
                      {dashboardLoading ? (
                        <Skeleton height={210} radius={8} />
                      ) : providerSplitData.length === 0 ? (
                        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <EmptyState
                            title="No breakdown data"
                            description={`No spend attributed by ${breakdownDimension} during ${timeRange.toLowerCase()}.`}
                          />
                        </div>
                      ) : (
                        <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 220 }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={providerSplitData}
                                dataKey="value"
                                nameKey="name"
                                cx="50%"
                                cy="50%"
                                innerRadius={58}
                                outerRadius={82}
                              >
                                {providerSplitData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color || '#64748b'} />
                                ))}
                              </Pie>
                              <Tooltip
                                contentStyle={{
                                  borderRadius: 8,
                                  backgroundColor: 'var(--cw-tooltip-bg)',
                                  color: 'var(--cw-tooltip-text)',
                                  border: '1px solid var(--cw-tooltip-border)',
                                }}
                                itemStyle={{ color: 'var(--cw-tooltip-text)' }}
                                formatter={(value: any) => `$${Number(value).toFixed(2)}`}
                              />
                              <Legend
                                verticalAlign="middle"
                                align="right"
                                layout="vertical"
                                formatter={(value, entry: any) => (
                                  <span style={{ color: 'var(--cw-text)', fontSize: 13 }}>
                                    {value}{' '}
                                    <span className="cw-num" style={{ marginLeft: 8, fontWeight: 600 }}>
                                      ${Number(entry.payload.value).toFixed(2)}
                                    </span>
                                  </span>
                                )}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                      <Text type="supporting" color="secondary" style={{ marginTop: 12 }}>
                        Distribution of costs grouped by {breakdownDimension}.
                      </Text>
                    </Card>

                    <Card padding={6} style={{ display: 'flex', flexDirection: 'column', minHeight: 320 }}>
                      <Heading level={4} style={{ marginBottom: 16 }}>
                        Top End Users
                      </Heading>
                      {dashboardLoading ? (
                        <SkeletonRows rows={4} height={42} />
                      ) : topUsersData.length === 0 ? (
                        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <EmptyState
                            title="No end-user attribution yet"
                            description="Pass the X-CostWatcher-User header on proxy requests to track per-user LLM spend."
                          />
                        </div>
                      ) : (
                        <VStack gap={3} style={{ flex: 1, overflowY: 'auto', maxHeight: 300, paddingRight: 4 }}>
                          {topUsersData.map((u) => (
                            <HStack
                              key={`${u.end_user_id}-${u.team_name}`}
                              hAlign="between"
                              vAlign="center"
                              style={{ borderBottom: '1px solid var(--cw-border)', paddingBottom: 10 }}
                            >
                              <VStack gap={0} style={{ minWidth: 0 }}>
                                <Text type="body" weight="semibold" maxLines={1}>
                                  {u.end_user_id}
                                </Text>
                                <Text type="supporting" color="secondary">
                                  {u.team_name} • {Number(u.requests || 0).toLocaleString()} reqs
                                </Text>
                              </VStack>
                              <Text type="body" weight="semibold" hasTabularNumbers>
                                ${Number(u.cost).toFixed(2)}
                              </Text>
                            </HStack>
                          ))}
                        </VStack>
                      )}
                      <Text type="supporting" color="secondary" style={{ marginTop: 12 }}>
                        Highest spending end-users tracked across teams.
                      </Text>
                    </Card>
                  </div>

                  {/* MONTHLY BUDGETS */}
                  <Card padding={6}>
                    <VStack gap={4}>
                      <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 8 }}>
                        <Heading level={4}>Monthly Budgets</Heading>
                        <Button variant="ghost" size="sm" label="Manage Budgets" onClick={() => setActiveNav('Teams')} />
                      </HStack>
                      {dashboardLoading ? (
                        <SkeletonRows rows={3} height={36} />
                      ) : budgetsData.length > 0 ? (
                        <VStack gap={4}>
                          {budgetsData.map((b: any) => {
                            const pct = Number(b.utilization_pct || 0);
                            const threshold = Number(b.alert_threshold_pct || 80);
                            const barColor =
                              pct >= 100
                                ? 'var(--cw-red)'
                                : pct >= threshold
                                  ? 'var(--cw-amber)'
                                  : 'var(--cw-accent)';
                            return (
                              <VStack key={b.team_id} gap={1}>
                                <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 8 }}>
                                  <HStack gap={2} vAlign="center">
                                    <Text type="body" weight="semibold">
                                      {b.team_name}
                                    </Text>
                                    <span className={`cw-badge ${b.enforcement_mode === 'block' ? 'cw-badge--warning' : 'cw-badge--neutral'}`}>
                                      {b.enforcement_mode === 'block' ? 'Hard Block' : 'Alert Only'}
                                    </span>
                                  </HStack>
                                  <Text type="supporting" color="secondary" hasTabularNumbers>
                                    ${Number(b.current_spend).toFixed(2)} / ${Number(b.budget_amount).toFixed(2)} ({pct.toFixed(1)}%) • Forecast: ${Number(b.forecasted_spend).toFixed(2)}
                                  </Text>
                                </HStack>
                                <div className="cw-progress-track">
                                  <div
                                    className="cw-progress-fill"
                                    style={{ width: `${Math.min(100, pct)}%`, backgroundColor: barColor }}
                                  />
                                </div>
                              </VStack>
                            );
                          })}
                        </VStack>
                      ) : (
                        <EmptyState
                          title="No monthly budgets configured"
                          description="Set monthly spend limits and alert or hard-block enforcement per team."
                          actionLabel="Configure Team Budgets"
                          onAction={() => setActiveNav('Teams')}
                        />
                      )}
                    </VStack>
                  </Card>

                  {/* TAGS DATA */}
                  <Card padding={6}>
                    <VStack gap={4}>
                      <Heading level={4}>Cost by Tag</Heading>
                      {dashboardLoading ? (
                        <SkeletonRows rows={3} height={36} />
                      ) : tagsData.length > 0 ? (
                        <div className="cw-table-wrap">
                          <table className="cw-table">
                            <thead>
                              <tr>
                                <th>Tag Key</th>
                                <th>Tag Value</th>
                                <th>Cost</th>
                                <th>Requests</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tagsData.map((t, i) => (
                                <tr key={`${t.tag_key}-${t.tag_value}-${i}`}>
                                  <td>
                                    <span className="cw-badge cw-badge--neutral">{t.tag_key}</span>
                                  </td>
                                  <td>{t.tag_value}</td>
                                  <td className="cw-num" style={{ fontWeight: 600 }}>
                                    ${Number(t.total_cost).toFixed(2)}
                                  </td>
                                  <td className="cw-num" style={{ color: 'var(--cw-text-secondary)' }}>
                                    {Number(t.request_count).toLocaleString()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <EmptyState
                          title="No tagged usage yet"
                          description="Send custom X-CostWatcher-Tag-* headers (such as X-CostWatcher-Tag-env: production) to break down spend by feature or environment."
                        />
                      )}
                    </VStack>
                  </Card>

                  {/* RECENT REQUESTS LOG */}
                  <Card padding={6}>
                    <VStack gap={4}>
                      <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 10 }}>
                        <HStack gap={3} vAlign="center" style={{ flexWrap: 'wrap' }}>
                          <Heading level={4}>Recent Requests</Heading>
                          <Button
                            size="sm"
                            variant={liveFeedEnabled ? 'primary' : 'secondary'}
                            label={liveFeedEnabled ? 'Live Feed Active' : 'Enable Live Feed'}
                            onClick={() => setLiveFeedEnabled((v) => !v)}
                          />
                          {liveFeedEnabled && <span className="cw-live-dot" title="Receiving live events" />}
                        </HStack>
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {usageTotal > 0
                            ? `Showing ${usageOffset + 1}–${Math.min(usageOffset + usageEvents.length, usageTotal)} of ${usageTotal.toLocaleString()}`
                            : '0 requests'}
                        </Text>
                      </HStack>
                      {usageLoading ? (
                        <SkeletonRows rows={5} height={38} />
                      ) : usageEvents.length > 0 ? (
                        <>
                          <div className="cw-table-wrap">
                            <table className="cw-table">
                              <thead>
                                <tr>
                                  <th>Time</th>
                                  <th>Team / Project</th>
                                  <th>Provider</th>
                                  <th>Model</th>
                                  <th>Tokens (In / Out)</th>
                                  <th>Latency</th>
                                  <th>Status</th>
                                  <th>Cost</th>
                                </tr>
                              </thead>
                              <tbody>
                                {usageEvents.map((ev: any) => (
                                  <tr key={ev.id}>
                                    <td style={{ whiteSpace: 'nowrap', color: 'var(--cw-text-secondary)', fontSize: 12.5 }}>
                                      {new Date(ev.created_at).toLocaleString()}
                                    </td>
                                    <td>
                                      {ev.team_name}
                                      {ev.project_name ? ` / ${ev.project_name}` : ''}
                                    </td>
                                    <td>{ev.provider_display_name || ev.provider_name}</td>
                                    <td style={{ fontWeight: 600 }}>{ev.model || 'unknown'}</td>
                                    <td className="cw-num" style={{ color: 'var(--cw-text-secondary)', fontSize: 12.5 }}>
                                      {Number(ev.input_units || 0).toLocaleString()} / {Number(ev.output_units || 0).toLocaleString()}
                                      {Number(ev.cached_input_units || 0) > 0
                                        ? ` (${Number(ev.cached_input_units).toLocaleString()} cached)`
                                        : ''}
                                    </td>
                                    <td className="cw-num" style={{ color: 'var(--cw-text-secondary)', fontSize: 12.5 }}>
                                      {ev.latency_ms} ms
                                    </td>
                                    <td>
                                      <span className={`cw-badge ${Number(ev.status_code) >= 400 ? 'cw-badge--danger' : 'cw-badge--success'}`}>
                                        {ev.status_code}
                                      </span>
                                    </td>
                                    <td className="cw-num" style={{ fontWeight: 600 }}>
                                      ${Number(ev.total_cost || 0).toFixed(4)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {(usageOffset > 0 || usageOffset + usagePageSize < usageTotal) && (
                            <HStack hAlign="end" gap={2}>
                              <Button
                                variant="secondary"
                                size="sm"
                                label="Previous"
                                isDisabled={usageOffset === 0}
                                onClick={() => setUsageOffset(Math.max(0, usageOffset - usagePageSize))}
                              />
                              <Button
                                variant="secondary"
                                size="sm"
                                label="Next"
                                isDisabled={usageOffset + usagePageSize >= usageTotal}
                                onClick={() => setUsageOffset(usageOffset + usagePageSize)}
                              />
                            </HStack>
                          )}
                        </>
                      ) : (
                        <EmptyState
                          title="No proxied requests in this period"
                          description="Point your OpenAI, Anthropic, Gemini, or Groq SDK at /proxy/<provider> to inspect live latency, token counts, and costs."
                          actionLabel="View Quickstart in Teams"
                          onAction={() => setActiveNav('Teams')}
                        />
                      )}
                    </VStack>
                  </Card>
                </VStack>
              )}

              {activeNav === 'Alerts' && (
                <VStack gap={5} style={{ maxWidth: 940 }}>
                  {/* Connected Notification Channels Banner */}
                  <Card padding={5}>
                    <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                      <VStack gap={1}>
                        <HStack gap={2} vAlign="center">
                          <Text type="body" weight="semibold">
                            Direct Alert Delivery
                          </Text>
                          <span className={`cw-badge ${connectedChannels.length > 0 ? 'cw-badge--success' : 'cw-badge--neutral'}`}>
                            {connectedChannels.length} channel{connectedChannels.length === 1 ? '' : 's'} connected
                          </span>
                        </HStack>
                        <Text type="supporting" color="secondary">
                          {connectedChannels.length > 0
                            ? `Routing automatically to: ${connectedChannels.map((c) => `${c.name} (${c.type})`).join(', ')}`
                            : 'Connect Slack, Discord, Webhook, or Email under Policies to receive real-time alerts automatically.'}
                        </Text>
                      </VStack>
                      {['org_owner', 'org_admin', 'team_lead'].includes(user.role) && (
                        <Button
                          variant="secondary"
                          size="sm"
                          label="Configure Slack / Channels"
                          onClick={() => setActiveNav('Policies')}
                        />
                      )}
                    </HStack>
                  </Card>

                  {/* Status Filter Pills */}
                  <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
                    {(['all', 'open', 'acknowledged', 'resolved'] as const).map((statusTab) => {
                      const count =
                        statusTab === 'all'
                          ? alertsData.length
                          : alertsData.filter((a) => a.status === statusTab).length;
                      return (
                        <Button
                          key={statusTab}
                          size="sm"
                          variant={alertStatusFilter === statusTab ? 'primary' : 'secondary'}
                          label={`${statusTab.charAt(0).toUpperCase() + statusTab.slice(1)} (${count})`}
                          onClick={() => setAlertStatusFilter(statusTab)}
                        />
                      );
                    })}
                  </HStack>

                  {dashboardLoading ? (
                    <SkeletonRows rows={3} height={116} />
                  ) : (
                    (() => {
                      const filteredAlerts = alertsData.filter(
                        (a) => alertStatusFilter === 'all' || a.status === alertStatusFilter
                      );
                      if (filteredAlerts.length === 0) {
                        return (
                          <Card padding={6}>
                            <EmptyState
                              title={alertStatusFilter === 'all' ? 'No alerts recorded' : `No ${alertStatusFilter} alerts`}
                              description={
                                alertStatusFilter === 'all'
                                  ? 'Anomaly detections, budget warnings, and optimization recommendations will appear here.'
                                  : 'Switch filters to view alerts in other statuses.'
                              }
                              actionLabel={alertStatusFilter !== 'all' ? 'Show all alerts' : undefined}
                              onAction={alertStatusFilter !== 'all' ? () => setAlertStatusFilter('all') : undefined}
                            />
                          </Card>
                        );
                      }
                      return filteredAlerts.map((alert: any) => {
                        const isCritical = alert.severity === 'critical' || alert.severity === 'high';
                        const isTip = alert.type === 'recommendation';
                        const badgeClass = isCritical
                          ? 'cw-badge--danger'
                          : isTip
                            ? 'cw-badge--info'
                            : 'cw-badge--warning';

                        return (
                          <Card key={alert.id} padding={5}>
                            <VStack gap={3}>
                              <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 8 }}>
                                <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
                                  <span className={`cw-badge ${badgeClass}`}>
                                    {isTip ? 'TIP' : (alert.severity || 'INFO').toUpperCase()}
                                  </span>
                                  {alert.team_name && (
                                    <span className="cw-badge cw-badge--neutral">{alert.team_name}</span>
                                  )}
                                  <Heading level={4}>{alert.title}</Heading>
                                </HStack>
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  {new Date(alert.created_at).toLocaleString()}
                                </Text>
                              </HStack>
                              <Text type="body">{formatAlertDetails(alert)}</Text>
                              <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
                                <span
                                  className={`cw-badge ${
                                    alert.status === 'resolved'
                                      ? 'cw-badge--success'
                                      : alert.status === 'acknowledged'
                                        ? 'cw-badge--info'
                                        : 'cw-badge--neutral'
                                  }`}
                                >
                                  {alert.status.toUpperCase()}
                                </span>
                                {['org_owner', 'org_admin', 'team_lead'].includes(user.role) && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    isLoading={notifyingAlertId === alert.id}
                                    label="Send to Slack / Channels"
                                    onClick={() => handleNotifyAlert(alert.id)}
                                  />
                                )}
                                {['org_owner', 'org_admin', 'team_lead'].includes(user.role) && alert.status === 'open' && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    isLoading={updatingAlertId === alert.id}
                                    label="Acknowledge"
                                    onClick={() => handleUpdateAlertStatus(alert.id, 'acknowledge')}
                                  />
                                )}
                                {['org_owner', 'org_admin', 'team_lead'].includes(user.role) &&
                                  (alert.status === 'open' || alert.status === 'acknowledged') && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      isLoading={updatingAlertId === alert.id}
                                      label="Resolve"
                                      onClick={() => handleUpdateAlertStatus(alert.id, 'resolve')}
                                    />
                                  )}
                              </HStack>
                            </VStack>
                          </Card>
                        );
                      });
                    })()
                  )}
                </VStack>
              )}

              <Suspense fallback={<Card padding={6}><SkeletonRows rows={5} height={48} /></Card>}>
                {activeNav === 'Teams' && <Teams />}
                {activeNav === 'Users' && <Users />}
                {activeNav === 'Settings' && <Settings />}
                {activeNav === 'Policies' && <Policies />}
              </Suspense>
            </VStack>
          </LayoutContent>
        </Layout>
      </AppShell>
    </Theme>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <DashboardApp />
      </AuthProvider>
    </ToastProvider>
  );
}
