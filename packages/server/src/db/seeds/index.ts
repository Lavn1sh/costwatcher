import '../../config/env';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { db } from '../client';

const DEMO_RAW_KEY = 'cw_demo_local_dev_key_1234567890';

const seed = async () => {
  const client = await db.getClient();
  try {
    console.log('Connected to database, beginning idempotent dev seed...');
    await client.query('BEGIN');

    // 1. Organization
    const orgRes = await client.query(`
      INSERT INTO organizations (name, slug)
      VALUES ('Acme Corp', 'acme-corp')
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    const orgId = orgRes.rows[0].id;

    // 2. Users (real bcrypt hashes; password: "password123")
    const passwordHash = await bcrypt.hash('password123', 10);
    const adminRes = await client.query(
      `INSERT INTO users (org_id, email, password_hash, role, name)
       VALUES ($1, 'admin@acme.com', $2, 'org_owner', 'Admin User')
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [orgId, passwordHash]
    );
    const leadRes = await client.query(
      `INSERT INTO users (org_id, email, password_hash, role, name)
       VALUES ($1, 'lead@acme.com', $2, 'team_lead', 'Team Lead')
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [orgId, passwordHash]
    );

    // 3. Teams
    const teams = [
      { name: 'Machine Learning', slug: 'ml' },
      { name: 'Frontend', slug: 'frontend' },
      { name: 'Backend', slug: 'backend' },
    ];
    const teamIds: Record<string, string> = {};
    for (const t of teams) {
      const res = await client.query(
        `INSERT INTO teams (org_id, name, slug)
         VALUES ($1, $2, $3)
         ON CONFLICT (org_id, slug) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [orgId, t.name, t.slug]
      );
      teamIds[t.slug] = res.rows[0].id;
    }

    // 4. Team Memberships
    await client.query(
      `INSERT INTO team_members (team_id, user_id, role)
       VALUES ($1, $2, 'lead'), ($1, $3, 'lead')
       ON CONFLICT (team_id, user_id) DO NOTHING`,
      [teamIds['ml'], adminRes.rows[0].id, leadRes.rows[0].id]
    );

    // 5. Projects for ML team
    const projectRes = await client.query(
      `INSERT INTO projects (team_id, name, slug)
       VALUES ($1, 'Chatbot', 'chatbot')
       ON CONFLICT (team_id, slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [teamIds['ml']]
    );
    const chatbotProjectId = projectRes.rows[0].id;

    // 6. Demo API Key
    const keyHash = crypto.createHash('sha256').update(DEMO_RAW_KEY).digest('hex');
    await client.query(
      `INSERT INTO api_keys (team_id, project_id, key_hash, key_prefix, label)
       VALUES ($1, $2, $3, $4, 'Demo Chatbot Key')
       ON CONFLICT (key_hash) DO NOTHING`,
      [teamIds['ml'], chatbotProjectId, keyHash, DEMO_RAW_KEY.slice(0, 7)]
    );

    await client.query('COMMIT');
    console.log('Seed completed successfully.');
    console.log('Demo Login: admin@acme.com / password123');
    console.log(`Demo Proxy Key (ML team): ${DEMO_RAW_KEY}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seeding failed:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await db.close();
  }
};

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
