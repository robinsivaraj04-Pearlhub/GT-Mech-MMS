import 'dotenv/config';
import dns from 'dns';
import mongoose from 'mongoose';
import app from '../src/app';
import { seedUsers } from '../src/services/seedUsers';

dns.setServers(['8.8.8.8', '8.8.4.4']);

let connected = false;

async function ensureDB() {
  if (connected) return;
  await mongoose.connect(process.env.MONGO_URI!, { family: 4 });
  await seedUsers();
  connected = true;
}

ensureDB().catch(console.error);

export default app;
