import dns from 'node:dns';
import mongoose from 'mongoose';
import { env } from './env.js';

// Configure resilient public DNS resolvers for MongoDB Atlas SRV resolution
try {
  if (env.NODE_ENV !== 'production') dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch {
  // Fall back to system defaults if restricted
}

export type DatabaseState = 'connected' | 'connecting' | 'disconnected' | 'unconfigured';

export interface DatabaseStatus {
  state: DatabaseState;
  host?: string;
  name?: string;
  error?: string;
}

let lastConnectionError: string | undefined = undefined;

export async function connectDB(): Promise<boolean> {
  if (mongoose.connection.readyState === 1) {
    return true;
  }

  if (!env.MONGODB_URI) {
    console.warn(
      '⚠️  MONGODB_URI is not defined in environment variables. Database is unconfigured.\n' +
      '   Set MONGODB_URI in backend/.env to connect to MongoDB Atlas.'
    );
    return false;
  }

  try {
    console.log('🔄 Attempting connection to MongoDB...');
    lastConnectionError = undefined;

    // Set connection timeouts to prevent hanging if Atlas is unreachable
    mongoose.set('strictQuery', true);
    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
    });

    console.log(`✅ MongoDB connected successfully to host: ${mongoose.connection.host}`);
    return true;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    lastConnectionError = message;
    console.error(`❌ MongoDB connection failed: ${message}`);
    return false;
  }
}

export async function disconnectDB(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.log('🔌 MongoDB connection closed gracefully.');
  }
}

export function getDatabaseStatus(): DatabaseStatus {
  if (!env.MONGODB_URI) {
    return {
      state: 'unconfigured',
      error: 'MONGODB_URI environment variable is not set.',
    };
  }

  switch (mongoose.connection.readyState) {
    case 1:
      return {
        state: 'connected',
        host: mongoose.connection.host,
        name: mongoose.connection.name,
      };
    case 2:
      return {
        state: 'connecting',
      };
    default:
      return {
        state: 'disconnected',
        error: lastConnectionError || 'Database disconnected.',
      };
  }
}

