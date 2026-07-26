async function run() {
  const token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjY5NDc2NGM5LTFlMDctNDFjMC04OTYyLWVkMWRmMjBjZjI2ZCIsIm9yZ0lkIjoiNDIzNzc5MjYtYWZkOC00ZDBhLTljNzMtZGY5Y2Q1NzZkZjE4Iiwicm9sZSI6Im9yZ19hZG1pbiIsIm5hbWUiOiJEZW1vIEFkbWluIiwiZW1haWwiOiJkZW1vQGFjbWUuY29tIiwiaWF0IjoxNzg0NjkxNDAyLCJleHAiOjE3ODUyOTYyMDJ9.MFnEYVeIwGzsdrTL9rX20wR9ooH7E41YtiQcO_EuOKw';
  const res = await fetch('http://localhost:3000/api/v1/dashboard/cost-over-time', {
    headers: { Authorization: `Bearer ${token}` }
  });
  console.log(res.status);
  console.log(await res.json());
}
run();
