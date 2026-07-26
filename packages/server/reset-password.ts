import { db } from './src/db/client';
import bcrypt from 'bcrypt';

async function resetPassword() {
  const email = process.argv[2];
  if (!email) {
    console.error('Usage: npx tsx reset-password.ts <email>');
    process.exit(1);
  }

  const newPassword = 'password123';
  const salt = await bcrypt.genSalt(10);
  const hash = await bcrypt.hash(newPassword, salt);

  const res = await db.query(
    'UPDATE users SET password_hash = $1 WHERE email = $2 RETURNING id',
    [hash, email]
  );

  if (res.rows.length > 0) {
    console.log(`Successfully reset password for ${email}.`);
    console.log(`New password: ${newPassword}`);
  } else {
    console.log(`User with email ${email} not found!`);
  }

  process.exit(0);
}

resetPassword().catch(console.error);
