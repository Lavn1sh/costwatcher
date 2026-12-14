import { useState, useEffect, useRef } from 'react';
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
  ShieldCheckIcon,
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
  CurrencyDollarIcon,
  MoonIcon,
  SunIcon,
  ArrowRightOnRectangleIcon
} from '@heroicons/react/24/outline';

import {
  ComposedChart, Line, Bar, XAxis, ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend
} from 'recharts';

import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider, useToast } from './contexts/ToastContext';
import { Login } from './components/Login';
import { Join } from './components/Join';
import { Teams } from './components/Teams';
import { Settings } from './components/Settings';
import { Users } from './components/Users';
import { Policies } from './components/Policies';

// --- COMPONENTS ---

function CustomCard({ title, children, description, badgeValue, badgePositive }: any) {
  return (
    <Card padding={5}>
      <VStack gap={4} height="fill">
        <HStack hAlign="between" vAlign="start">
          <Text type="body" weight="semibold">{title}</Text>
          {badgeValue && (
            <HStack gap={1} vAlign="center">
              <Icon 
                icon={badgePositive ? ArrowTrendingUpIcon : ArrowTrendingDownIcon} 
                size="sm" 
                style={{ color: badgePositive ? 'var(--color-data-categorical-green, #10b981)' : 'var(--color-data-categorical-orange, #f59e0b)' }} 
              />
              <Text type="supporting" weight="semibold" style={{ color: badgePositive ? 'var(--color-data-categorical-green, #10b981)' : 'var(--color-data-categorical-orange, #f59e0b)' }}>
                {badgeValue}
              </Text>
            </HStack>
          )}
        </HStack>
        <div style={{ flexGrow: 1 }}>
          {children}
        </div>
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
  const { user, token, logout, isLoading } = useAuth();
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
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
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

  // Fetch teams list & connected notification channels
  useEffect(() => {
    if (!token) return;
    if (user?.role === 'org_admin' || user?.role === 'org_owner') {
      fetch('/api/v1/teams', { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json())
        .then(data => {
          if (data.data) setTeamsList(data.data);
        })
        .catch(console.error);
    }
    fetch('/api/v1/policies/channels', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(data => {
        if (data.data) setConnectedChannels(data.data);
      })
      .catch(console.error);
  }, [token, user?.role]);

  // Reset pagination when filters change
  useEffect(() => {
    setUsageOffset(0);
  }, [timeRange, selectedTeamFilter]);

  useEffect(() => {
    if (!token) return;

    const rangeParam = TIME_RANGE_MAP[timeRange] || 'this_month';
    const qs = new URLSearchParams({ range: rangeParam });
    if (selectedTeamFilter) qs.set('team_id', selectedTeamFilter);
    const rangeQuery = `?${qs.toString()}`;

    const teamOnlyQuery = selectedTeamFilter ? `?team_id=${encodeURIComponent(selectedTeamFilter)}` : '';

    Promise.all([
      fetch(`/api/v1/dashboard/cost-over-time${rangeQuery}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()),
      fetch(`/api/v1/dashboard/forecast${teamOnlyQuery}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json())
    ])
      .then(([costData, forecastData]) => {
        let formatted: any[] = [];
        if (costData.data && costData.data.series) {
          formatted = costData.data.series.map((d: any) => ({
            name: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
            total: Number(d.total_cost)
          }));
        }
        if (rangeParam === 'this_month' && forecastData.data && forecastData.data.forecast) {
          const forecastPoints = forecastData.data.forecast.map((d: any) => ({
            name: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
            forecast: Number(d.forecasted_cost)
          }));
          formatted = [...formatted, ...forecastPoints];
        }
        setCostTrendData(formatted);
        const total = formatted.reduce((sum: number, curr: any) => sum + (curr.total || 0), 0);
        setTotalSpend(total);
        setForecastedSpend(Number(forecastData.data?.projectedTotal || 0));

        if (costData.data && costData.data.series) {
          let reqs = 0;
          let hits = 0;
          costData.data.series.forEach((d: any) => {
            reqs += Number(d.request_count || 0);
            hits += Number(d.cache_hits || 0);
          });
          setCacheHitRate(reqs > 0 ? (hits / reqs) * 100 : 0);
        }
      })
      .catch(console.error);

    // Fetch Cost Breakdown (team / provider / model)
    const breakdownQs = new URLSearchParams(qs);
    breakdownQs.set('dimension', breakdownDimension);
    fetch(`/api/v1/dashboard/cost-breakdown?${breakdownQs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data?.items) {
          const colors = [
            'var(--color-data-categorical-green, #10b981)',
            'var(--color-data-categorical-blue, #3b82f6)',
            'var(--color-data-categorical-orange, #f59e0b)',
            'var(--color-data-categorical-purple, #8b5cf6)',
            'var(--color-data-categorical-slate, #64748b)',
          ];
          const formatted = data.data.items.map((item: any, i: number) => ({
            name: item.name,
            value: Number(item.total_cost),
            color: colors[i % colors.length]
          }));
          setProviderSplitData(formatted);
        }
      })
      .catch(console.error);

    // Fetch Monthly Budgets
    fetch(`/api/v1/dashboard/budget-status${teamOnlyQuery}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data?.budgets) {
          setBudgetsData(data.data.budgets);
        }
      })
      .catch(console.error);

    // Fetch Alerts
    fetch('/api/v1/alerts', {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data) {
          setAlertsData(data.data);
        }
      })
      .catch(console.error);

    // Fetch Top Users
    fetch(`/api/v1/dashboard/top-users${rangeQuery}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data && data.data.users) {
          setTopUsersData(data.data.users);
        }
      })
      .catch(console.error);

    // Fetch Tags
    fetch(`/api/v1/dashboard/tags${rangeQuery}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data && data.data.tags) {
          setTagsData(data.data.tags);
        }
      })
      .catch(console.error);
  }, [token, timeRange, selectedTeamFilter, breakdownDimension]);

  // Fetch paginated recent usage events
  useEffect(() => {
    if (!token) return;
    const rangeParam = TIME_RANGE_MAP[timeRange] || 'this_month';
    const qs = new URLSearchParams({
      range: rangeParam,
      limit: String(usagePageSize),
      offset: String(usageOffset),
    });
    if (selectedTeamFilter) qs.set('team_id', selectedTeamFilter);

    fetch(`/api/v1/dashboard/usage-events?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data?.events) {
          setUsageEvents(data.data.events);
          setUsageTotal(data.meta?.total || 0);
        }
      })
      .catch(console.error);
  }, [token, timeRange, selectedTeamFilter, usageOffset]);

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
    try {
      const rangeParam = TIME_RANGE_MAP[timeRange] || 'this_month';
      const qs = new URLSearchParams({ range: rangeParam });
      if (selectedTeamFilter) qs.set('team_id', selectedTeamFilter);
      const query = type === 'csv'
        ? `?${qs.toString()}`
        : selectedTeamFilter
          ? `?team_id=${encodeURIComponent(selectedTeamFilter)}`
          : '';
      const res = await fetch(`/api/v1/dashboard/export/${type}${query}`, {
        headers: { Authorization: `Bearer ${token}` }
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
    } catch (err) {
      console.error(err);
      toast.error(`Failed to generate ${type.toUpperCase()} report.`);
    }
  };

  if (isLoading) {
    return (
      <Theme theme={neutralTheme} mode={mode}>
        <div style={{ minHeight: '100svh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--cw-bg)', color: 'var(--cw-text)' }}>
          <Text type="body">Loading CostWatcher...</Text>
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
        {inviteToken ? <Join token={inviteToken} /> : <Login resetToken={resetToken} />}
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
                icon={<Icon icon={ShieldCheckIcon} />} 
                onClick={() => window.open('/api/docs', '_blank', 'noopener,noreferrer')} 
              />
              <SideNavItem 
                label={mode === 'light' ? 'Dark Mode' : 'Light Mode'} 
                icon={<Icon icon={mode === 'light' ? MoonIcon : SunIcon} />} 
                onClick={() => setMode(m => m === 'light' ? 'dark' : 'light')} 
              />
              <SideNavItem 
                label="Log out" 
                icon={<Icon icon={ArrowRightOnRectangleIcon} />} 
                onClick={logout} 
              />
              <Divider />
              <HStack gap={3} vAlign="center" padding={2}>
                <div className="cw-avatar">{userInitials}</div>
                <VStack gap={0}>
                  <Text type="body" weight="semibold">{user.name}</Text>
                  <Text type="supporting" color="secondary">{user.role.replace('_', ' ')}</Text>
                </VStack>
              </HStack>
            </VStack>
          }
        >
          <div style={{ padding: '0 12px 16px 12px', position: 'relative' }}>
            <HStack gap={2} vAlign="center" style={{ padding: '6px 10px', border: '1px solid var(--cw-border)', borderRadius: 8, backgroundColor: 'var(--cw-surface)' }}>
              <Icon icon={MagnifyingGlassIcon} size="sm" color="secondary" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search... (Ctrl+K)"
                aria-label="Quick search"
                style={{
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: 'var(--cw-text)',
                  fontSize: 13,
                  width: '100%',
                  boxShadow: 'none',
                }}
              />
            </HStack>
            {searchQuery.trim().length > 0 && (() => {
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
                  style={{
                    position: 'absolute',
                    left: 12,
                    right: 12,
                    top: 44,
                    zIndex: 50,
                    backgroundColor: 'var(--cw-surface)',
                    color: 'var(--cw-text)',
                    border: '1px solid var(--cw-border)',
                    borderRadius: 8,
                    boxShadow: 'var(--cw-shadow)',
                    padding: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  {matchedPages.map((p) => (
                    <button
                      key={`page-${p}`}
                      type="button"
                      onClick={() => {
                        setActiveNav(p);
                        setSearchQuery('');
                      }}
                      style={{ textAlign: 'left', padding: '6px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, color: 'var(--cw-text)', fontSize: 13 }}
                    >
                      Go to <strong>{p}</strong>
                    </button>
                  ))}
                  {matchedTeams.map((t) => (
                    <button
                      key={`team-${t.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedTeamFilter(t.id);
                        setActiveNav('Dashboard');
                        setSearchQuery('');
                      }}
                      style={{ textAlign: 'left', padding: '6px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, color: 'var(--cw-text)', fontSize: 13 }}
                    >
                      Filter team: <strong>{t.name}</strong>
                    </button>
                  ))}
                  {matchedAlerts.map((a) => (
                    <button
                      key={`alert-${a.id}`}
                      type="button"
                      onClick={() => {
                        setActiveNav('Alerts');
                        setSearchQuery('');
                      }}
                      style={{ textAlign: 'left', padding: '6px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, color: 'var(--cw-text)', fontSize: 13 }}
                    >
                      Alert: <strong>{a.title}</strong>
                    </button>
                  ))}
                  {!hasResults && (
                    <div style={{ padding: '6px 8px', fontSize: 12, color: 'var(--cw-text-secondary)' }}>No matches</div>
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
            icon={<Icon icon={UsersIcon} />} 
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
          <VStack gap={8} style={{ width: '100%' }}>
        
        {/* Header Area */}
        <VStack gap={5}>
          <HStack hAlign="between" vAlign="center">
            <Heading level={2}>{activeNav}</Heading>
            <HStack gap={2} vAlign="center">
              <Button label="Export CSV" variant="secondary" onClick={() => handleGenerateReport('csv')} />
              <Button label="Export PDF" variant="primary" onClick={() => handleGenerateReport('pdf')} />
            </HStack>
          </HStack>
          
          {activeNav === 'Dashboard' && (
            <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
              <HStack gap={1} vAlign="center" style={{ backgroundColor: 'var(--cw-surface)', padding: 4, borderRadius: 8, border: '1px solid var(--cw-border)' }}>
                {['This Month', 'Last Month', 'Last 3 Months', 'All Time'].map(tab => (
                  <Button 
                    key={tab} 
                    label={tab} 
                    variant={timeRange === tab ? 'secondary' : 'ghost'} 
                    onClick={() => setTimeRange(tab)}
                  />
                ))}
              </HStack>
              {(user.role === 'org_admin' || user.role === 'org_owner') && teamsList.length > 0 && (
                <select
                  className="cw-select"
                  style={{ width: 210 }}
                  value={selectedTeamFilter}
                  onChange={(e: any) => setSelectedTeamFilter(e.target.value)}
                >
                  <option value="">All Teams</option>
                  {teamsList.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              )}
            </HStack>
          )}
        </VStack>

        {/* Dynamic Content based on Nav */}
        {activeNav === 'Dashboard' && (
          <VStack gap={6}>
            {/* 4 Executive KPI Cards */}
            <div className="cw-kpi-grid">
              <CustomCard title="Total Spend" description={`Incurred during ${timeRange.toLowerCase()}.`}>
                <Text type="display-2" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  ${totalSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
              </CustomCard>

              <CustomCard title="Forecasted Month-End" description="MTD spend + projected daily trend.">
                <Text type="display-2" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  ${forecastedSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
              </CustomCard>

              <CustomCard title="Cache Hit Rate" description="Requests served from cache at $0 cost.">
                <Text type="display-2" style={{ fontVariantNumeric: 'tabular-nums' }}>{cacheHitRate.toFixed(1)}%</Text>
              </CustomCard>

              <CustomCard title="Active Alerts" description="Open anomalies, budgets & tips.">
                <HStack gap={3} vAlign="center">
                  <Text type="display-2" style={{ fontVariantNumeric: 'tabular-nums' }}>{openAlertsCount}</Text>
                  <span className={`cw-badge ${openAlertsCount > 0 ? 'cw-badge--danger' : 'cw-badge--success'}`}>
                    {openAlertsCount > 0 ? 'Needs review' : 'All clear'}
                  </span>
                </HStack>
              </CustomCard>
            </div>

            {/* Spend Trend & Forecast Trajectory */}
            <Card padding={6}>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center">
                  <VStack gap={1}>
                    <Heading level={4}>Cost Trend & Month-End Forecast</Heading>
                    <Text type="supporting" color="secondary">Daily actual spend (bars) with projected month-end trajectory (dashed line).</Text>
                  </VStack>
                  <HStack gap={3} vAlign="center">
                    <span className="cw-badge cw-badge--neutral">Actual</span>
                    <span className="cw-badge cw-badge--info">Forecast</span>
                  </HStack>
                </HStack>
                <div style={{ height: 220, width: '100%' }}>
                  <ResponsiveContainer>
                    <ComposedChart data={costTrendData.length > 0 ? costTrendData : [{ name: 'No Data', total: 0 }]} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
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
                      <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--cw-text-secondary)' }} />
                      <Bar dataKey="total" name="Actual Spend" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Line type="monotone" dataKey="forecast" name="Forecast" stroke="#3b82f6" strokeWidth={2.5} dot={false} strokeDasharray="5 5" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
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
                  {(['team', 'provider', 'model', 'project'] as const).map(dim => (
                    <Button
                      key={dim}
                      variant={breakdownDimension === dim ? 'secondary' : 'ghost'}
                      label={dim === 'team' ? 'Team' : dim === 'provider' ? 'Provider' : dim === 'model' ? 'Model' : 'Project'}
                      onClick={() => setBreakdownDimension(dim)}
                    />
                  ))}
                </HStack>
              </HStack>
              {providerSplitData.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                  <Text type="supporting" color="secondary">No Data</Text>
                </div>
              ) : (
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={providerSplitData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={58} outerRadius={82}>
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
                      <Legend verticalAlign="middle" align="right" layout="vertical" formatter={(value, entry: any) => (
                        <span style={{ color: 'var(--cw-text)', fontSize: 13 }}>
                          {value} <span style={{ marginLeft: 8, fontWeight: 600 }}>${Number(entry.payload.value).toFixed(2)}</span>
                        </span>
                      )} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
              <Text type="supporting" color="secondary" style={{ marginTop: 12 }}>
                Distribution of costs grouped by {breakdownDimension}.
              </Text>
            </Card>

            <Card padding={6} style={{ display: 'flex', flexDirection: 'column', minHeight: 320 }}>
              <Heading level={4} style={{ marginBottom: 16 }}>Top End Users</Heading>
              {topUsersData.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                  <Text type="supporting" color="secondary">No User Data</Text>
                </div>
              ) : (
                <VStack gap={3} style={{ flex: 1, overflowY: 'auto', maxHeight: 320, paddingRight: 4 }}>
                  {topUsersData.map(u => (
                    <HStack key={`${u.end_user_id}-${u.team_name}`} hAlign="between" vAlign="center" style={{ borderBottom: '1px solid var(--cw-border)', paddingBottom: 10 }}>
                      <VStack gap={0}>
                        <Text type="body" weight="semibold">{u.end_user_id}</Text>
                        <Text type="supporting" color="secondary">{u.team_name} • {Number(u.requests || 0).toLocaleString()} reqs</Text>
                      </VStack>
                      <Text type="body" weight="semibold" style={{ fontVariantNumeric: 'tabular-nums' }}>${Number(u.cost).toFixed(2)}</Text>
                    </HStack>
                  ))}
                </VStack>
              )}
              <Text type="supporting" color="secondary" style={{ marginTop: 12 }}>Highest spending end-users tracked across teams.</Text>
            </Card>
          </div>

          {/* MONTHLY BUDGETS */}
          <Card padding={5}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center">
                <Heading level={4}>Monthly Budgets</Heading>
                <Button variant="ghost" label="Manage Budgets" onClick={() => setActiveNav('Teams')} />
              </HStack>
              {budgetsData.length > 0 ? (
                <VStack gap={4}>
                  {budgetsData.map((b: any) => {
                    const pct = Number(b.utilization_pct || 0);
                    const threshold = Number(b.alert_threshold_pct || 80);
                    const barColor =
                      pct >= 100
                        ? 'var(--color-data-categorical-red, #ef4444)'
                        : pct >= threshold
                          ? 'var(--color-data-categorical-orange, #f59e0b)'
                          : 'var(--color-data-categorical-green, #10b981)';
                    return (
                      <VStack key={b.team_id} gap={1}>
                        <HStack hAlign="between" vAlign="center">
                          <HStack gap={2} vAlign="center">
                            <Text type="body" weight="semibold">{b.team_name}</Text>
                            <Text type="supporting" color="secondary">
                              ({b.enforcement_mode === 'block' ? 'Hard Block' : 'Alert Only'})
                            </Text>
                          </HStack>
                          <Text type="supporting" color="secondary">
                            ${Number(b.current_spend).toFixed(2)} / ${Number(b.budget_amount).toFixed(2)} ({pct.toFixed(1)}%) • Forecast: ${Number(b.forecasted_spend).toFixed(2)}
                          </Text>
                        </HStack>
                        <div style={{ width: '100%', height: 8, backgroundColor: 'var(--color-border)', borderRadius: 4, overflow: 'hidden' }}>
                          <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', backgroundColor: barColor }} />
                        </div>
                      </VStack>
                    );
                  })}
                </VStack>
              ) : (
                <Text type="supporting" color="secondary">
                  No monthly budgets configured yet. Open Teams to set monthly limits and enforcement modes.
                </Text>
              )}
            </VStack>
          </Card>

          {/* TAGS DATA */}
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={4}>Cost by Tag</Heading>
              {tagsData.length > 0 ? (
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
                      <tr key={i}>
                        <td><span className="cw-badge cw-badge--neutral">{t.tag_key}</span></td>
                        <td>{t.tag_value}</td>
                        <td className="cw-num" style={{ fontWeight: 600 }}>${Number(t.total_cost).toFixed(2)}</td>
                        <td className="cw-num" style={{ color: 'var(--cw-text-secondary)' }}>{Number(t.request_count).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Text type="supporting" color="secondary">No tagged usage found. Pass custom X-CostWatcher-Tag-* headers to see attribution here.</Text>
              )}
            </VStack>
          </Card>

          {/* RECENT REQUESTS LOG */}
          <Card padding={5}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center">
                <HStack gap={3} vAlign="center">
                  <Heading level={4}>Recent Requests</Heading>
                  <Button
                    variant={liveFeedEnabled ? 'primary' : 'secondary'}
                    label={liveFeedEnabled ? 'Live Feed Active' : 'Enable Live Feed'}
                    onClick={() => setLiveFeedEnabled((v) => !v)}
                  />
                  {liveFeedEnabled && <span className="cw-live-dot" title="Receiving live events" />}
                </HStack>
                <Text type="supporting" color="secondary">
                  {usageTotal > 0
                    ? `Showing ${usageOffset + 1}–${Math.min(usageOffset + usageEvents.length, usageTotal)} of ${usageTotal}`
                    : '0 requests'}
                </Text>
              </HStack>
              {usageEvents.length > 0 ? (
                <>
                  <div style={{ overflowX: 'auto' }}>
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
                            <td className="cw-num" style={{ color: 'var(--cw-text-secondary)', fontSize: 12.5 }}>{ev.latency_ms} ms</td>
                            <td>
                              <span className={`cw-badge ${Number(ev.status_code) >= 400 ? 'cw-badge--danger' : 'cw-badge--success'}`}>
                                {ev.status_code}
                              </span>
                            </td>
                            <td className="cw-num" style={{ fontWeight: 600 }}>${Number(ev.total_cost || 0).toFixed(4)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <HStack hAlign="end" gap={2}>
                    {usageOffset > 0 && (
                      <Button
                        variant="secondary"
                        label="Previous"
                        onClick={() => setUsageOffset(Math.max(0, usageOffset - usagePageSize))}
                      />
                    )}
                    {usageOffset + usagePageSize < usageTotal && (
                      <Button
                        variant="secondary"
                        label="Next"
                        onClick={() => setUsageOffset(usageOffset + usagePageSize)}
                      />
                    )}
                  </HStack>
                </>
              ) : (
                <Text type="supporting" color="secondary">
                  No proxied requests recorded in this period yet. Route an LLM SDK call through /proxy/&lt;provider&gt; to see live request logs here.
                </Text>
              )}
            </VStack>
          </Card>
          </VStack>
        )}

        {activeNav === 'Alerts' && (
          <VStack gap={5} style={{ maxWidth: 900 }}>
            {/* Connected Notification Channels Banner */}
            <Card padding={4}>
              <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 12 }}>
                <VStack gap={1}>
                  <HStack gap={2} vAlign="center">
                    <Text type="body" weight="semibold">Direct Alert Delivery</Text>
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
                  <Button variant="secondary" label="Configure Slack / Channels" onClick={() => setActiveNav('Policies')} />
                )}
              </HStack>
            </Card>

            {/* Status Filter Pills */}
            <HStack gap={2} vAlign="center">
              {(['all', 'open', 'acknowledged', 'resolved'] as const).map((statusTab) => (
                <Button
                  key={statusTab}
                  variant={alertStatusFilter === statusTab ? 'primary' : 'secondary'}
                  label={statusTab.charAt(0).toUpperCase() + statusTab.slice(1)}
                  onClick={() => setAlertStatusFilter(statusTab)}
                />
              ))}
            </HStack>

            {(() => {
              const filteredAlerts = alertsData.filter(
                (a) => alertStatusFilter === 'all' || a.status === alertStatusFilter
              );
              if (filteredAlerts.length === 0) {
                return (
                  <Card style={{ padding: 60, textAlign: 'center' }}>
                    <Text type="body" color="secondary">No alerts matching this filter.</Text>
                  </Card>
                );
              }
              return filteredAlerts.map((alert: any) => {
                const isCritical = alert.severity === 'critical' || alert.severity === 'high';
                const isTip = alert.type === 'recommendation';
                const accentColor = isCritical
                  ? 'var(--cw-red)'
                  : isTip
                    ? 'var(--cw-blue)'
                    : 'var(--cw-amber)';
                const badgeClass = isCritical
                  ? 'cw-badge--danger'
                  : isTip
                    ? 'cw-badge--info'
                    : 'cw-badge--warning';

                return (
                  <Card key={alert.id} style={{ padding: 20, borderLeft: `4px solid ${accentColor}` }}>
                    <VStack gap={3}>
                      <HStack hAlign="between" vAlign="center" style={{ flexWrap: 'wrap', gap: 8 }}>
                        <HStack gap={2} vAlign="center">
                          <span className={`cw-badge ${badgeClass}`}>
                            {isTip ? 'TIP' : (alert.severity || 'INFO').toUpperCase()}
                          </span>
                          {alert.team_name && (
                            <span className="cw-badge cw-badge--neutral">{alert.team_name}</span>
                          )}
                          <Heading level={4}>{alert.title}</Heading>
                        </HStack>
                        <Text type="supporting" color="secondary">{new Date(alert.created_at).toLocaleString()}</Text>
                      </HStack>
                      <Text type="body">{formatAlertDetails(alert)}</Text>
                      <HStack gap={2} vAlign="center" style={{ flexWrap: 'wrap' }}>
                        <span className={`cw-badge ${alert.status === 'resolved' ? 'cw-badge--success' : alert.status === 'acknowledged' ? 'cw-badge--info' : 'cw-badge--neutral'}`}>
                          {alert.status.toUpperCase()}
                        </span>
                        {['org_owner', 'org_admin', 'team_lead'].includes(user.role) && (
                          <Button
                            variant="secondary"
                            label={notifyingAlertId === alert.id ? 'Sending...' : 'Send to Slack / Channels'}
                            onClick={() => handleNotifyAlert(alert.id)}
                          />
                        )}
                        {['org_owner', 'org_admin', 'team_lead'].includes(user.role) && alert.status === 'open' && (
                          <Button variant="secondary" label="Acknowledge" onClick={async () => {
                            const res = await fetch(`/api/v1/alerts/${alert.id}/acknowledge`, {
                              method: 'POST',
                              headers: { Authorization: `Bearer ${token}` },
                            });
                            if (res.ok) {
                              setAlertsData(prev => prev.map(a => a.id === alert.id ? { ...a, status: 'acknowledged' } : a));
                              toast.success('Alert acknowledged');
                            }
                          }} />
                        )}
                        {['org_owner', 'org_admin', 'team_lead'].includes(user.role) && (alert.status === 'open' || alert.status === 'acknowledged') && (
                          <Button variant="ghost" label="Resolve" onClick={async () => {
                            const res = await fetch(`/api/v1/alerts/${alert.id}/resolve`, {
                              method: 'POST',
                              headers: { Authorization: `Bearer ${token}` },
                            });
                            if (res.ok) {
                              setAlertsData(prev => prev.map(a => a.id === alert.id ? { ...a, status: 'resolved' } : a));
                              toast.success('Alert resolved');
                            }
                          }} />
                        )}
                      </HStack>
                    </VStack>
                  </Card>
                );
              });
            })()}
          </VStack>
        )}

        {activeNav === 'Teams' && <Teams />}
        {activeNav === 'Users' && <Users />}
        {activeNav === 'Settings' && <Settings />}
        {activeNav === 'Policies' && <Policies />}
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
