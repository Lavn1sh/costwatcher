import dotenv from 'dotenv';
import path from 'path';

// Load root .env before any other module reads process.env
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();
