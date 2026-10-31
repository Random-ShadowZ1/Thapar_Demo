import React, { useState } from 'react';
import {
  Plus,
  Filter,
  Thermometer,
  Heart,
  Droplet,
  FileText,
  Calendar,
  X,
  Database,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';
import { addObservation } from '../offline/repository.js';
import type { ObservationType } from '@syncbridge/shared';

export const ObservationsPage: React.FC = () => {
  const [selectedType, setSelectedType] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form states
  const [newObs, setNewObs] = useState<{
    patientId: string;
    observationType: ObservationType;
    value: string;
    unit: string;
    notes: string;
  }>({
    patientId: '',
    observationType: 'temperature',
    value: '37.0',
    unit: '°C',
    notes: 'Routine checkup measurement.',
  });

  const observations = useLiveQuery(() => db.observations.reverse().toArray(), [], []);
  const patients = useLiveQuery(() => db.patients.filter((p) => p.deletedAt === null).toArray(), [], []);

  // Separate, accurate pending count strictly for observations
  const pendingObsCount = observations.filter((o) => o.syncStatus === 'pending').length;

  const filteredObservations = observations.filter((obs) => {
    const matchesType = selectedType === 'all' || obs.observationType === selectedType;
    const matchesStatus = statusFilter === 'all' || obs.syncStatus === statusFilter;
    return matchesType && matchesStatus;
  });

  const handleCreateObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPatientId = newObs.patientId || (patients[0]?.patientId ?? '');
    if (!targetPatientId || !newObs.value) {
      alert('Please select a valid patient and enter a value.');
      return;
    }

    try {
      await addObservation({
        patientId: targetPatientId,
        clinicId: 'demo-clinic',
        observationType: newObs.observationType,
        value: isNaN(Number(newObs.value)) ? newObs.value : Number(newObs.value),
        unit: newObs.unit,
        notes: newObs.notes,
      });

      setIsModalOpen(false);
      setNewObs({
        patientId: '',
        observationType: 'temperature',
        value: '37.0',
        unit: '°C',
        notes: '',
      });
    } catch (err) {
      console.error('Failed to record observation locally:', err);
      alert('Error recording observation in IndexedDB: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'temperature':
        return <Thermometer className="w-4 h-4 text-amber-500" />;
      case 'pulse':
      case 'blood_pressure':
        return <Heart className="w-4 h-4 text-rose-500" />;
      case 'blood_glucose':
        return <Droplet className="w-4 h-4 text-sky-500" />;
      default:
        return <FileText className="w-4 h-4 text-indigo-500" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-2 border-b border-[#E2E8E3] gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#24332F]">
            Clinical Observations
          </h2>
          <p className="text-xs text-[#69756F] mt-1">
            Append-only clinical events · Immutable local timeline stored in Dexie IndexedDB
          </p>
        </div>

        <button
          onClick={() => {
            if (patients.length > 0 && !newObs.patientId) {
              setNewObs((prev) => ({ ...prev, patientId: patients[0].patientId }));
            }
            setIsModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#167C70] hover:bg-[#12665c] text-white text-xs font-medium rounded-md shadow-xs transition-colors self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Record Observation
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Filters:
          </span>
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20"
          >
            <option value="all">All Types</option>
            <option value="temperature">Temperature</option>
            <option value="blood_pressure">Blood Pressure</option>
            <option value="pulse">Pulse</option>
            <option value="blood_glucose">Blood Glucose</option>
            <option value="visit_note">Visit Notes</option>
            <option value="vaccination_event">Vaccination</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20"
          >
            <option value="all">All Sync Statuses</option>
            <option value="synced">Synced</option>
            <option value="pending">Pending Sync ({pendingObsCount})</option>
          </select>
        </div>

        <div className="text-xs text-slate-500 flex items-center gap-2">
          <span>
            Showing <strong>{filteredObservations.length}</strong> recorded observations
          </span>
          {pendingObsCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDF8F0] text-[#B7791F] border border-[#F1DEC0]">
              {pendingObsCount} pending sync
            </span>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/75 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
              <tr>
                <th className="py-3.5 px-4">Type</th>
                <th className="py-3.5 px-4">Value</th>
                <th className="py-3.5 px-4">Patient</th>
                <th className="py-3.5 px-4">Clinical Notes</th>
                <th className="py-3.5 px-4">Observed Time</th>
                <th className="py-3.5 px-4">Recorded By</th>
                <th className="py-3.5 px-4">Sync Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredObservations.length > 0 ? (
                filteredObservations.map((obs) => {
                  const patient = patients.find((p) => p.patientId === obs.patientId);
                  return (
                    <tr key={obs.observationId} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          {getTypeIcon(obs.observationType)}
                          <span className="font-medium text-slate-900 capitalize">
                            {obs.observationType.replace('_', ' ')}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-slate-900">{obs.value}</span>{' '}
                        <span className="text-xs text-slate-500">{obs.unit || ''}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-slate-800">
                          {patient ? patient.fullName : obs.patientId}
                        </div>
                        <div className="text-xs text-slate-400 font-mono">
                          {patient?.referenceCode || obs.patientId}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs truncate text-xs text-slate-600">
                        {obs.notes || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>{new Date(obs.observedAt).toLocaleString()}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-slate-500">
                        {obs.createdBy}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            obs.syncStatus === 'synced'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              obs.syncStatus === 'synced' ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          {obs.syncStatus}
                        </span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No observations found matching this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Observation Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <h3 className="text-lg font-bold text-slate-900">Record Clinical Observation</h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateObservation} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Select Patient *
                </label>
                <select
                  value={newObs.patientId}
                  onChange={(e) => setNewObs({ ...newObs, patientId: e.target.value })}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                >
                  {patients.map((p) => (
                    <option key={p.patientId} value={p.patientId}>
                      {p.referenceCode} - {p.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Observation Type *
                  </label>
                  <select
                    value={newObs.observationType}
                    onChange={(e) => {
                      const type = e.target.value as ObservationType;
                      let unit = '';
                      if (type === 'temperature') unit = '°C';
                      if (type === 'blood_pressure') unit = 'mmHg';
                      if (type === 'pulse') unit = 'bpm';
                      if (type === 'blood_glucose') unit = 'mg/dL';
                      setNewObs({ ...newObs, observationType: type, unit });
                    }}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  >
                    <option value="temperature">Temperature</option>
                    <option value="blood_pressure">Blood Pressure</option>
                    <option value="pulse">Pulse</option>
                    <option value="blood_glucose">Blood Glucose</option>
                    <option value="visit_note">Visit Note</option>
                    <option value="vaccination_event">Vaccination</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Value *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 37.2 or 120/80"
                    value={newObs.value}
                    onChange={(e) => setNewObs({ ...newObs, value: e.target.value })}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                <input
                  type="text"
                  placeholder="°C, mmHg, bpm..."
                  value={newObs.unit}
                  onChange={(e) => setNewObs({ ...newObs, unit: e.target.value })}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Clinical Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Observations, patient symptoms, context..."
                  value={newObs.notes}
                  onChange={(e) => setNewObs({ ...newObs, notes: e.target.value })}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                <Database className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>
                  <strong>Atomic Transaction:</strong> Appends observation and queues an immutable <code>OBSERVATION_ADD</code> operation in the local outbox.
                </span>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg shadow-sm"
                >
                  Save Observation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
