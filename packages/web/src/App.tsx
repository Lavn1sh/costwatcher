import { useState, useEffect } from 'react';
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

// --- DASHBOARD LAYOUT ---

function DashboardApp() {
  const { user, token, logout, isLoading } = useAuth();
  const [activeNav, setActiveNav] = useState('Dashboard');
  const [timeRange, setTimeRange] = useState('This Month');
  const [mode, setMode] = useState<'light' | 'dark'>('light');

  const [costTrendData, setCostTrendData] = useState<any[]>([]);
  const [alertsData, setAlertsData] = useState<any[]>([]);
  const [topUsersData, setTopUsersData] = useState<any[]>([]);
  const [providerSplitData, setProviderSplitData] = useState<any[]>([]);
  const [tagsData, setTagsData] = useState<any[]>([]);
  const [totalSpend, setTotalSpend] = useState(0);
  const [cacheHitRate, setCacheHitRate] = useState(0);

  useEffect(() => {
    if (!token) return;

    Promise.all([
      fetch('/api/v1/dashboard/cost-over-time', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()),
      fetch('/api/v1/dashboard/forecast', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json())
    ])
      .then(([costData, forecastData]) => {
        let formatted: any[] = [];
        if (costData.data && costData.data.series) {
          formatted = costData.data.series.map((d: any) => ({
            name: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            total: Number(d.total_cost)
          }));
        }
        if (forecastData.data && forecastData.data.forecast) {
          const forecastPoints = forecastData.data.forecast.map((d: any) => ({
            name: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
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

    // Fetch Cost Breakdown (Teams)
    fetch('/api/v1/dashboard/cost-breakdown', {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data?.items) {
          const colors = ['var(--color-data-categorical-green, #10b981)', 'var(--color-data-categorical-orange, #f59e0b)', 'var(--color-data-categorical-slate, #64748b)'];
          let total = 0;
          const formatted = data.data.items.map((item: any, i: number) => {
            total += Number(item.total_cost);
            return {
              name: item.name,
              value: Number(item.total_cost),
              color: colors[i % colors.length]
            };
          });
          setProviderSplitData(formatted);
          setTotalSpend(total);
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
    fetch('/api/v1/dashboard/top-users', {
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
    fetch('/api/v1/dashboard/tags', {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        if (data.data && data.data.tags) {
          setTagsData(data.data.tags);
        }
      })
      .catch(console.error);
  }, [token]);

  const handleGenerateReport = async (type: 'csv' | 'pdf') => {
    try {
      const res = await fetch(`/api/v1/dashboard/export/${type}`, {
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
    } catch (err) {
      console.error(err);
      alert(`Failed to generate ${type.toUpperCase()} report.`);
    }
  };

  if (isLoading) return <div style={{ padding: 40 }}><Text type="body">Loading...</Text></div>;
  if (!user) {
    const urlParams = new URLSearchParams(window.location.search);
    const inviteToken = urlParams.get('invite');
    if (inviteToken) return <Join token={inviteToken} />;
    return <Login />;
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
          <div style={{ padding: '0 12px 16px 12px' }}>
            <HStack gap={2} vAlign="center" style={{ padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 6 }}>
              <Icon icon={MagnifyingGlassIcon} size="sm" color="secondary" />
              <Text type="supporting" color="secondary">Search...</Text>
            </HStack>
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
          {(user.role === 'org_admin' || user.role === 'org_owner') && (
            <SideNavItem 
              label="Settings" 
              icon={<Icon icon={Cog6ToothIcon} />} 
              isSelected={activeNav === 'Settings'} 
              onClick={() => setActiveNav('Settings')} 
            />
          )}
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
              <Heading level={4} style={{ marginBottom: 16 }}>Team Breakdown</Heading>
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
              <Text type="supporting" color="secondary" style={{ marginTop: 16 }}>Distribution of costs across different internal teams.</Text>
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
                    <Text type="body">{alert.message}</Text>
                    {alert.status === 'open' && (
                      <Button variant="secondary" label="Acknowledge" onClick={() => {
                        fetch(`/api/v1/alerts/${alert.id}/status`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                          body: JSON.stringify({ status: 'acknowledged' })
                        }).then(() => {
                          setAlertsData(alertsData.map(a => a.id === alert.id ? { ...a, status: 'acknowledged' } : a));
                        });
                      }} />
                    )}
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
    <AuthProvider>
      <DashboardApp />
    </AuthProvider>
  );
}
