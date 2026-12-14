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
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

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
  const [cacheHitRate, setCacheHitRate] = useState(0);

  // Fetch teams list for admin team filter dropdown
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
      const query = type === 'csv' ? `?${qs.toString()}` : '';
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

  if (isLoading) return <div style={{ padding: 40 }}><Text type="body">Loading...</Text></div>;
  if (!user) {
    const urlParams = new URLSearchParams(window.location.search);
    const inviteToken = urlParams.get('invite');
    const resetToken = urlParams.get('reset');
    if (inviteToken) return <Join token={inviteToken} />;
    return <Login resetToken={resetToken} />;
  }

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
              icon={<CurrencyDollarIcon className="w-6 h-6 text-green-500" />} 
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
                <div style={{ width: 32, height: 32, borderRadius: '50%', backgroundColor: 'var(--color-primary)' }} />
                <VStack gap={0}>
                  <Text type="body" weight="semibold">{user.name}</Text>
                  <Text type="supporting" color="secondary">{user.role}</Text>
                </VStack>
              </HStack>
            </VStack>
          }
        >
          <div style={{ padding: '0 12px 16px 12px', position: 'relative' }}>
            <HStack gap={2} vAlign="center" style={{ padding: '6px 10px', border: '1px solid var(--color-border)', borderRadius: 6 }}>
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
                  color: 'inherit',
                  fontSize: 13,
                  width: '100%',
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
                    top: 42,
                    zIndex: 50,
                    backgroundColor: 'var(--color-surface, #ffffff)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 8,
                    boxShadow: '0 6px 18px rgba(0,0,0,0.12)',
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
                      style={{ textAlign: 'left', padding: '6px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, color: 'inherit', fontSize: 13 }}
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
                      style={{ textAlign: 'left', padding: '6px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, color: 'inherit', fontSize: 13 }}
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
                      style={{ textAlign: 'left', padding: '6px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, color: 'inherit', fontSize: 13 }}
                    >
                      Alert: <strong>{a.title}</strong>
                    </button>
                  ))}
                  {!hasResults && (
                    <div style={{ padding: '6px 8px', fontSize: 12, opacity: 0.7 }}>No matches</div>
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
            label="Alerts" 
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
            <HStack hAlign="between" vAlign="center">
              <HStack gap={2} vAlign="center" style={{ backgroundColor: 'var(--color-surface)', padding: 4, borderRadius: 8, border: '1px solid var(--color-border)' }}>
                {['This Month', 'Last Month', 'Last 3 Months', 'All Time'].map(tab => (
                  <Button 
                    key={tab} 
                    label={tab} 
                    variant={timeRange === tab ? 'secondary' : 'ghost'} 
                    onClick={() => setTimeRange(tab)}
                    style={timeRange === tab ? { boxShadow: '0 1px 3px rgba(0,0,0,0.1)' } : undefined}
                  />
                ))}
              </HStack>
              {(user.role === 'org_admin' || user.role === 'org_owner') && teamsList.length > 0 && (
                <select
                  value={selectedTeamFilter}
                  onChange={(e: any) => setSelectedTeamFilter(e.target.value)}
                  style={{ padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 8, backgroundColor: 'var(--color-surface)' }}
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
            <Heading level={4}>Overview</Heading>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '24px' }}>
              
              {/* Total Spend */}
              <CustomCard 
                title="Total Spend" 
                description="Total AI API costs incurred during the selected time period."
              >
                <VStack gap={4} hAlign="center" vAlign="center" height="fill">
                  <Text type="display-2">${totalSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Text>
                  <Text type="body" color="secondary">
                    Real-time aggregated data from your backend.
                  </Text>
                </VStack>
              </CustomCard>

              {/* Cache Hit Rate */}
              <CustomCard 
                title="Cache Hit Rate" 
                description="Percentage of requests served instantly from cache at $0 cost."
              >
                <VStack gap={4} hAlign="center" vAlign="center" height="fill">
                  <Text type="display-2">{cacheHitRate.toFixed(1)}%</Text>
                  <Text type="body" color="secondary">
                    Overall cache efficiency
                  </Text>
                </VStack>
              </CustomCard>

              {/* Cost Trend */}
              <CustomCard 
                title="Cost Trend & Forecast" 
                description="Historical spend trajectory over the recent periods with month-end projection."
              >
                <div style={{ height: 160, width: '100%', marginTop: 16 }}>
                  <ResponsiveContainer>
                    <ComposedChart data={costTrendData.length > 0 ? costTrendData : [{ name: 'No Data', total: 0 }]} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
                      <Tooltip cursor={{ fill: 'rgba(0,0,0,0.05)' }} contentStyle={{ borderRadius: 8, backgroundColor: 'var(--color-background-surface, #ffffff)', color: 'var(--color-text-primary, #000000)', border: '1px solid var(--color-border)' }} itemStyle={{ color: 'var(--color-text-secondary, #666666)' }} />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} />
                      <Bar dataKey="total" fill="var(--color-data-categorical-slate, #64748b)" radius={[4, 4, 0, 0]} />
                      <Line type="monotone" dataKey="forecast" stroke="var(--color-data-categorical-blue, #3b82f6)" strokeWidth={2} dot={false} strokeDasharray="5 5" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </CustomCard>
            </div>


            <HStack gap={6} hAlign="between" style={{ minHeight: 300, alignItems: 'stretch' }}>
            <Card padding={6} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <HStack hAlign="between" vAlign="center" style={{ marginBottom: 16 }}>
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
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 200 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={providerSplitData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={60} outerRadius={80}>
                        {providerSplitData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color || 'gray'} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value: any) => `$${Number(value).toFixed(2)}`} />
                      <Legend verticalAlign="middle" align="right" layout="vertical" formatter={(value, entry: any) => (
                        <span style={{ color: 'var(--color-text)' }}>
                          {value} <span style={{ marginLeft: 8, fontWeight: 500 }}>${Number(entry.payload.value).toFixed(2)}</span>
                        </span>
                      )} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
              <Text type="supporting" color="secondary" style={{ marginTop: 16 }}>
                Distribution of costs grouped by {breakdownDimension}.
              </Text>
            </Card>

            <Card padding={6} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <Heading level={4} style={{ marginBottom: 16 }}>Top Users</Heading>
              {topUsersData.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                  <Text type="supporting" color="secondary">No User Data</Text>
                </div>
              ) : (
                <VStack gap={4} style={{ flex: 1, overflowY: 'auto', maxHeight: 350, paddingRight: 8 }}>
                  {topUsersData.map(u => (
                    <HStack key={u.end_user_id} hAlign="between" vAlign="center" style={{ borderBottom: '1px solid var(--color-border)', paddingBottom: 8 }}>
                      <VStack gap={1}>
                        <Text type="body" style={{ fontWeight: 500 }}>{u.end_user_id}</Text>
                        <Text type="supporting" color="secondary">{u.team_name}</Text>
                      </VStack>
                      <Text type="body">${Number(u.cost).toFixed(2)}</Text>
                    </HStack>
                  ))}
                </VStack>
              )}
              <Text type="supporting" color="secondary" style={{ marginTop: 16 }}>Highest spending end-users tracked across all teams.</Text>
            </Card>
          </HStack>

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
                <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)', backgroundColor: 'var(--color-background-subtle)' }}>
                      <th style={{ padding: '8px 12px' }}><Text type="supporting" weight="semibold">Tag Key</Text></th>
                      <th style={{ padding: '8px 12px' }}><Text type="supporting" weight="semibold">Tag Value</Text></th>
                      <th style={{ padding: '8px 12px' }}><Text type="supporting" weight="semibold">Cost</Text></th>
                      <th style={{ padding: '8px 12px' }}><Text type="supporting" weight="semibold">Requests</Text></th>
                    </tr>
                  </thead>
                  <tbody>
                    {tagsData.map((t, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <td style={{ padding: '8px 12px' }}>
                          <div style={{ backgroundColor: 'var(--color-surface-hover, #f3f4f6)', padding: '2px 8px', borderRadius: 4, display: 'inline-block' }}>
                            <Text type="body" weight="medium">{t.tag_key}</Text>
                          </div>
                        </td>
                        <td style={{ padding: '8px 12px' }}><Text type="body">{t.tag_value}</Text></td>
                        <td style={{ padding: '8px 12px' }}><Text type="body" weight="semibold">${Number(t.total_cost).toFixed(2)}</Text></td>
                        <td style={{ padding: '8px 12px' }}><Text type="body" color="secondary">{t.request_count}</Text></td>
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
                    label={liveFeedEnabled ? '● Live' : 'Enable Live Feed'}
                    onClick={() => setLiveFeedEnabled((v) => !v)}
                  />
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
                    <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--color-border)', backgroundColor: 'var(--color-background-subtle)' }}>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Time</Text></th>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Team</Text></th>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Provider</Text></th>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Model</Text></th>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Tokens (In / Out)</Text></th>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Latency</Text></th>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Status</Text></th>
                          <th style={{ padding: '8px 10px' }}><Text type="supporting" weight="semibold">Cost</Text></th>
                        </tr>
                      </thead>
                      <tbody>
                        {usageEvents.map((ev: any) => (
                          <tr key={ev.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                            <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                              <Text type="supporting" color="secondary">{new Date(ev.created_at).toLocaleString()}</Text>
                            </td>
                            <td style={{ padding: '8px 10px' }}>
                              <Text type="body">
                                {ev.team_name}
                                {ev.project_name ? ` / ${ev.project_name}` : ''}
                              </Text>
                            </td>
                            <td style={{ padding: '8px 10px' }}><Text type="body">{ev.provider_display_name || ev.provider_name}</Text></td>
                            <td style={{ padding: '8px 10px' }}><Text type="body" weight="medium">{ev.model || 'unknown'}</Text></td>
                            <td style={{ padding: '8px 10px' }}>
                              <Text type="supporting" color="secondary">
                                {Number(ev.input_units || 0).toLocaleString()} / {Number(ev.output_units || 0).toLocaleString()}
                                {Number(ev.cached_input_units || 0) > 0
                                  ? ` (${Number(ev.cached_input_units).toLocaleString()} cached)`
                                  : ''}
                              </Text>
                            </td>
                            <td style={{ padding: '8px 10px' }}><Text type="supporting" color="secondary">{ev.latency_ms} ms</Text></td>
                            <td style={{ padding: '8px 10px' }}>
                              <Text
                                type="supporting"
                                weight="semibold"
                                style={{ color: Number(ev.status_code) >= 400 ? 'var(--color-data-categorical-red, #ef4444)' : 'var(--color-data-categorical-green, #10b981)' }}
                              >
                                {ev.status_code}
                              </Text>
                            </td>
                            <td style={{ padding: '8px 10px' }}><Text type="body" weight="semibold">${Number(ev.total_cost || 0).toFixed(4)}</Text></td>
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
          <VStack gap={4} style={{ maxWidth: 800 }}>
            {alertsData.length === 0 ? (
              <Card style={{ padding: 60, textAlign: 'center' }}>
                <Text type="body" color="secondary">No alerts found.</Text>
              </Card>
            ) : (
              alertsData.map((alert: any) => (
                <Card key={alert.id} style={{ padding: 20 }}>
                  <VStack gap={2}>
                    <HStack hAlign="between" vAlign="center">
                      <Heading level={4} style={{ color: alert.severity === 'critical' || alert.severity === 'high' ? 'var(--color-data-categorical-red, red)' : alert.type === 'recommendation' ? 'var(--color-data-categorical-blue, #3b82f6)' : 'var(--color-data-categorical-orange, orange)' }}>
                        [{alert.type === 'recommendation' ? 'TIP' : alert.severity.toUpperCase()}] {alert.title}
                      </Heading>
                      <Text type="supporting" color="secondary">{new Date(alert.created_at).toLocaleString()}</Text>
                    </HStack>
                    <Text type="body">{formatAlertDetails(alert)}</Text>
                    <HStack gap={2} vAlign="center">
                      <Text type="supporting" color="secondary">Status: {alert.status}</Text>
                      {['org_owner', 'org_admin', 'team_lead'].includes(user.role) && alert.status === 'open' && (
                        <Button variant="secondary" label="Acknowledge" onClick={async () => {
                          const res = await fetch(`/api/v1/alerts/${alert.id}/acknowledge`, {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${token}` },
                          });
                          if (res.ok) {
                            setAlertsData(prev => prev.map(a => a.id === alert.id ? { ...a, status: 'acknowledged' } : a));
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
                          }
                        }} />
                      )}
                    </HStack>
                  </VStack>
                </Card>
              ))
            )}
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
