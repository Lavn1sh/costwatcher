import { db } from './src/db/client';

async function run() {
  console.log('Testing Unauthenticated Request...');
  const res1 = await fetch('http://localhost:3000/api/v1/dashboard/cost-breakdown');
  if (res1.status !== 401) {
    throw new Error(`Expected 401, got ${res1.status}`);
  }
  console.log('Unauthenticated request correctly rejected with 401.');

  console.log('Registering a new test user...');
  const res2 = await fetch('http://localhost:3000/api/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Integration Test Admin',
      email: `test_admin_${Date.now()}@example.com`,
      password: 'password123',
      orgName: `Test Org ${Date.now()}`
    })
  });
  const data2 = await res2.json();
  if (!res2.ok) throw new Error(data2.error);
  const token = data2.data.token;
  console.log('Successfully registered and received token.');

  console.log('Testing Authenticated Request...');
  const res3 = await fetch('http://localhost:3000/api/v1/dashboard/cost-breakdown', {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data3 = await res3.json();
  if (!res3.ok) throw new Error(data3.error?.message || 'Failed to fetch dashboard');
  
  console.log('Successfully fetched dashboard data using JWT!');
  console.log('Received items:', data3.data.items);
  
  console.log('Auth integration test PASSED.');
  process.exit(0);
}

run().catch(console.error);
