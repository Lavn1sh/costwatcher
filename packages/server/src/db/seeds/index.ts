import { Client } from 'pg';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(__dirname, '../../../../.env') });

const seed = async () => {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
  });

  try {
    await client.connect();
    console.log('Connected to database, beginning seed...');

    await client.query('BEGIN');

    // 1. Create Organization
    const orgRes = await client.query(`
      INSERT INTO organizations (name, slug)
      VALUES ('Acme Corp', 'acme-corp')
      RETURNING id
    `);
    const orgId = orgRes.rows[0].id;

    // 2. Create Users
    const userRes = await client.query(`
      INSERT INTO users (org_id, email, password_hash, role, name)
      VALUES 
        ($1, 'admin@acme.com', 'hashed_pass_1', 'org_admin', 'Admin User'),
        ($1, 'lead@acme.com', 'hashed_pass_2', 'team_lead', 'Team Lead')
      RETURNING id
    `, [orgId]);

    // 3. Create Teams
    const teamRes = await client.query(`
      INSERT INTO teams (org_id, name, slug)
      VALUES 
        ($1, 'Machine Learning', 'ml'),
        ($1, 'Frontend', 'frontend'),
        ($1, 'Backend', 'backend')
      RETURNING id
    `, [orgId]);
    const mlTeamId = teamRes.rows[0].id;

    // 4. Create Projects for ML team
    const projectRes = await client.query(`
      INSERT INTO projects (team_id, name, slug)
      VALUES 
        ($1, 'Chatbot', 'chatbot'),
        ($1, 'Data Analysis', 'data-analysis')
      RETURNING id
    `, [mlTeamId]);
    const chatbotProjectId = projectRes.rows[0].id;

    // 5. Create Providers
    const providerRes = await client.query(`
      INSERT INTO providers (name, display_name, base_url)
      VALUES 
        ('openai', 'OpenAI', 'https://api.openai.com'),
        ('anthropic', 'Anthropic', 'https://api.anthropic.com')
      RETURNING id, name
    `);
    const openaiProviderId = providerRes.rows.find((p: any) => p.name === 'openai').id;

    // 6. Create Pricing Rules (e.g. gpt-4)
    await client.query(`
      INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, effective_from)
      VALUES 
        ($1, 'gpt-4', 'token', 0.00003, 0.00006, '2020-01-01')
    `, [openaiProviderId]);

    // 7. Create API Keys
    await client.query(`
      INSERT INTO api_keys (team_id, project_id, key_hash, key_prefix, label)
      VALUES 
        ($1, $2, 'dummy_hash_123', 'cw_demo_123', 'Demo Chatbot Key')
    `, [mlTeamId, chatbotProjectId]);

    await client.query('COMMIT');
    console.log('Seed completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seeding failed:', err);
  } finally {
    await client.end();
  }
};

seed().catch(console.error);
