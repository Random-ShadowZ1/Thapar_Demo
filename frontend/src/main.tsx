import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.js';
import './index.css';
import { initializeDatabase, db } from './offline/db.js';
import { initializeDeviceId } from './offline/deviceId.js';
import { seedLocalDatabaseWithFixtures } from './offline/fixtures.js';
import * as repository from './offline/repository.js';
import { syncEngine } from './offline/syncEngine.js';

// Expose repository on window for debugging and automated headless browser verification
if (typeof window !== 'undefined') {
  (window as any).__SYNCBRIDGE_REPO__ = repository;
  (window as any).__SYNCBRIDGE_DB__ = db;
  (window as any).__SYNC_ENGINE__ = syncEngine;
}

// Initialize client-side Dexie IndexedDB, persistent device identity, baseline records, and sync engine
initializeDatabase()
  .then(async () => {
    await initializeDeviceId();
    await seedLocalDatabaseWithFixtures();
    syncEngine.startPeriodicSync(30000);
    await syncEngine.triggerSync();
  })
  .catch((err) => {
    console.error('Failed to initialize local offline database:', err);
  });

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
