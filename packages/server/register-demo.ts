async function run() {
  const payload = {
    name: 'Demo Admin',
    email: 'demo@acme.com',
    password: 'password',
    orgName: 'Acme Corp'
  };
  const res = await fetch('http://localhost:3000/api/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  console.log(await res.json());
}
run();
