import 'dotenv/config';
import dns from 'dns';
import mongoose from 'mongoose';
import { Request, Response } from 'express';
import app from '../src/app';
import { seedUsers } from '../src/services/seedUsers';

dns.setServers(['8.8.8.8', '8.8.4.4']);

let isConnected = false;

async function connectDB() {
  if (isConnected) return;
  await mongoose.connect(process.env.MONGO_URI!, {
    family: 4,
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });
  await seedUsers();
  isConnected = true;
}

export default async function handler(req: Request, res: Response) {
  await connectDB();
  app(req, res);
}
