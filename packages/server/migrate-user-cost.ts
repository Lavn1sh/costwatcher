import { db } from './src/db/client';

async function run() {
  console.log('Running user cost migration...');
  
  await db.query(`
    ALTER TABLE usage_events ADD COLUMN IF NOT EXISTS end_user_id VARCHAR(255);
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS daily_user_cost (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
      team_id UUID REFERENCES teams(id) ON DELETE CASCADE,
      end_user_id VARCHAR(255) NOT NULL,
      date DATE NOT NULL,
      total_cost DECIMAL(12, 6) DEFAULT 0,
      total_input_units INT DEFAULT 0,
      total_output_units INT DEFAULT 0,
      request_count INT DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (team_id, end_user_id, date)
    );
  `);

  console.log('Migration complete.');
  process.exit(0);
}

run().catch(console.error);
