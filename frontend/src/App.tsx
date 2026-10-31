import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { PatientsPage } from './pages/PatientsPage.js';
import { ObservationsPage } from './pages/ObservationsPage.js';
import { ConflictsPage } from './pages/ConflictsPage.js';
import { SyncLabPage } from './pages/SyncLabPage.js';
import { MetricsPage } from './pages/MetricsPage.js';
import { SettingsPage } from './pages/SettingsPage.js';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="patients" element={<PatientsPage />} />
          <Route path="observations" element={<ObservationsPage />} />
          <Route path="conflicts" element={<ConflictsPage />} />
          <Route path="sync-lab" element={<SyncLabPage />} />
          <Route path="metrics" element={<MetricsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
};

export default App;

