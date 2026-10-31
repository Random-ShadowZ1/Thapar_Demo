import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Eye,
  Edit2,
  Trash2,
  X,
  AlertCircle,
  Database,
  Phone,
  MapPin,
  Calendar,
  HeartPulse,
  AlertTriangle,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';
import {
  createPatient,
  updatePatient,
  deletePatient,
  type CreatePatientInput,
  type UpdatePatientInput,
} from '../offline/repository.js';
import type { LocalPatient, LocalObservation } from '../offline/types.js';

export const PatientsPage: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showDeleted, setShowDeleted] = useState<boolean>(false);

  // Modal States
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<LocalPatient | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [patientToDelete, setPatientToDelete] = useState<LocalPatient | null>(null);

  // Form States for Add Patient
  const [newPatient, setNewPatient] = useState<CreatePatientInput>({
    fullName: '',
    referenceCode: '',
    dateOfBirth: '1995-01-01',
    gender: 'female',
    phone: '',
    village: 'Demo Village East',
    bloodGroup: 'B+',
    allergies: [],
    medicalNotes: '',
    riskTag: 'routine',
  });
  const [allergiesInput, setAllergiesInput] = useState('');

  // Form States for Edit Patient
  const [editForm, setEditForm] = useState<UpdatePatientInput>({
    fullName: '',
    phone: '',
    village: '',
    address: '',
    medicalNotes: '',
    riskTag: 'routine',
    bloodGroup: '',
  });

  // Live query of patients from Dexie IndexedDB
  const patients = useLiveQuery(() => db.patients.toArray(), [], []);

  // Filtered patient list
  const filteredPatients = useMemo(() => {
    return patients.filter((p) => {
      // Soft-delete filter
      if (!showDeleted && p.deletedAt !== null) {
        return false;
      }
      if (showDeleted && p.deletedAt === null) {
        // When strictly viewing deleted
      }

      const matchesSearch =
        p.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.referenceCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.village.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.phone.includes(searchQuery);

      const matchesRisk = riskFilter === 'all' || p.riskTag === riskFilter;
      const matchesStatus = statusFilter === 'all' || p.syncStatus === statusFilter;

      return matchesSearch && matchesRisk && matchesStatus;
    });
  }, [patients, searchQuery, riskFilter, statusFilter, showDeleted]);

  // Observations for selected patient
  const selectedPatientObservations = useLiveQuery<LocalObservation[], LocalObservation[]>(
    () =>
      selectedPatient
        ? db.observations.where('patientId').equals(selectedPatient.patientId).reverse().sortBy('observedAt')
        : Promise.resolve([]),
    [selectedPatient],
    []
  );

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatient.fullName.trim() || !newPatient.phone.trim() || !newPatient.village.trim()) return;

    try {
      await createPatient({
        ...newPatient,
        allergies: allergiesInput
          ? allergiesInput.split(',').map((s) => s.trim()).filter(Boolean)
          : [],
      });

      setIsAddModalOpen(false);
      setNewPatient({
        fullName: '',
        referenceCode: '',
        dateOfBirth: '1995-01-01',
        gender: 'female',
        phone: '',
        village: 'Demo Village East',
        bloodGroup: 'B+',
        allergies: [],
        medicalNotes: '',
        riskTag: 'routine',
      });
      setAllergiesInput('');
    } catch (err) {
      console.error('Failed to create patient locally:', err);
      alert('Error creating patient in local IndexedDB: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleOpenEdit = (patient: LocalPatient) => {
    setSelectedPatient(patient);
    setEditForm({
      fullName: patient.fullName,
      phone: patient.phone,
      village: patient.village,
      address: patient.address || '',
      medicalNotes: patient.medicalNotes || '',
      riskTag: patient.riskTag || 'routine',
      bloodGroup: patient.bloodGroup || '',
    });
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) return;

    try {
      await updatePatient(selectedPatient.patientId, editForm);
      setIsEditModalOpen(false);
      setSelectedPatient(null);
    } catch (err) {
      console.error('Failed to update patient locally:', err);
      alert('Error updating patient in local IndexedDB: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleConfirmDelete = async () => {
    if (!patientToDelete) return;
    try {
      await deletePatient(patientToDelete.patientId);
      setPatientToDelete(null);
      if (selectedPatient?.patientId === patientToDelete.patientId) {
        setSelectedPatient(null);
      }
    } catch (err) {
      console.error('Failed to delete patient locally:', err);
      alert('Error deleting patient in local IndexedDB: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-2 border-b border-[#E2E8E3] gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#24332F]">Patients Registry</h2>
          <p className="text-xs text-[#69756F] mt-1">
            Local Dexie IndexedDB CRUD · Atomic transactions stage mutations directly into Outbox
          </p>
        </div>

        <button
          onClick={() => setIsAddModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#167C70] hover:bg-[#12665c] text-white text-xs font-medium rounded-md shadow-xs transition-colors self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Patient
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search by name, ref code, village, phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          {/* Risk Filter */}
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20"
          >
            <option value="all">All Risk Levels</option>
            <option value="routine">Routine</option>
            <option value="follow_up">Follow Up</option>
            <option value="urgent">Urgent</option>
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20"
          >
            <option value="all">All Sync Statuses</option>
            <option value="synced">Synced</option>
            <option value="pending">Pending Sync</option>
            <option value="conflict">In Conflict</option>
          </select>

          {/* Deleted Toggle */}
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none px-2 py-1 bg-slate-50 rounded-lg border border-slate-200">
            <input
              type="checkbox"
              checked={showDeleted}
              onChange={(e) => setShowDeleted(e.target.checked)}
              className="rounded text-emerald-600 focus:ring-emerald-500"
            />
            <span>Include Deleted</span>
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/75 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
              <tr>
                <th className="py-3.5 px-4">Ref Code</th>
                <th className="py-3.5 px-4">Full Name</th>
                <th className="py-3.5 px-4">Village</th>
                <th className="py-3.5 px-4">Phone</th>
                <th className="py-3.5 px-4">Risk Level</th>
                <th className="py-3.5 px-4">Revision</th>
                <th className="py-3.5 px-4">Sync Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredPatients.length > 0 ? (
                filteredPatients.map((patient) => {
                  const isDeleted = patient.deletedAt !== null;
                  return (
                    <tr
                      key={patient.patientId}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isDeleted ? 'bg-rose-50/30 opacity-75' : ''
                      }`}
                    >
                      <td className="py-3.5 px-4 font-mono text-xs font-medium text-slate-600">
                        {patient.referenceCode}
                        {isDeleted && (
                          <span className="ml-2 text-[10px] uppercase font-bold text-rose-600 bg-rose-100 px-1.5 py-0.5 rounded">
                            Tombstoned
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className={`font-semibold text-slate-900 ${isDeleted ? 'line-through text-slate-500' : ''}`}>
                          {patient.fullName}
                        </div>
                        <div className="text-xs text-slate-400">DOB: {patient.dateOfBirth}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">{patient.village}</td>
                      <td className="py-3.5 px-4 font-mono text-xs">{patient.phone}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${
                            patient.riskTag === 'urgent'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : patient.riskTag === 'follow_up'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {patient.riskTag}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-500">
                        rev {patient.revision}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            patient.syncStatus === 'synced'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : patient.syncStatus === 'conflict'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              patient.syncStatus === 'synced'
                                ? 'bg-emerald-500'
                                : patient.syncStatus === 'conflict'
                                ? 'bg-rose-500'
                                : 'bg-amber-500'
                            }`}
                          />
                          {patient.syncStatus}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-1">
                        <button
                          onClick={() => setSelectedPatient(patient)}
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors"
                          title="View patient details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {!isDeleted && (
                          <>
                            <button
                              onClick={() => handleOpenEdit(patient)}
                              className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                              title="Edit patient (local update)"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setPatientToDelete(patient)}
                              className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
                              title="Delete patient (soft delete)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No patients match your current filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Patient Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <h3 className="text-lg font-bold text-slate-900">Add New Patient (Local-First)</h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePatient} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Patel"
                  value={newPatient.fullName}
                  onChange={(e) => setNewPatient({ ...newPatient, fullName: e.target.value })}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date of Birth *
                  </label>
                  <input
                    type="date"
                    required
                    value={newPatient.dateOfBirth}
                    onChange={(e) =>
                      setNewPatient({ ...newPatient, dateOfBirth: e.target.value })
                    }
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
                  <select
                    value={newPatient.gender}
                    onChange={(e) =>
                      setNewPatient({
                        ...newPatient,
                        gender: e.target.value as any,
                      })
                    }
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  >
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                    <option value="undisclosed">Undisclosed</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="000-000-0199"
                    value={newPatient.phone}
                    onChange={(e) => setNewPatient({ ...newPatient, phone: e.target.value })}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Village *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Demo Village East"
                    value={newPatient.village}
                    onChange={(e) => setNewPatient({ ...newPatient, village: e.target.value })}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Risk Tag</label>
                  <select
                    value={newPatient.riskTag}
                    onChange={(e) =>
                      setNewPatient({ ...newPatient, riskTag: e.target.value as any })
                    }
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  >
                    <option value="routine">Routine</option>
                    <option value="follow_up">Follow Up</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Blood Group</label>
                  <input
                    type="text"
                    placeholder="O+, A-, etc."
                    value={newPatient.bloodGroup}
                    onChange={(e) =>
                      setNewPatient({ ...newPatient, bloodGroup: e.target.value })
                    }
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Allergies (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Penicillin, Peanuts"
                  value={allergiesInput}
                  onChange={(e) => setAllergiesInput(e.target.value)}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Medical Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Clinical notes, symptoms, health history..."
                  value={newPatient.medicalNotes}
                  onChange={(e) =>
                    setNewPatient({ ...newPatient, medicalNotes: e.target.value })
                  }
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                <Database className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>
                  <strong>Atomic Transaction:</strong> Commits new patient record and appends a <code>PATIENT_CREATE</code> mutation to the outbox queue in a single IndexedDB transaction.
                </span>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg shadow-sm"
                >
                  Save Patient Locally
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Patient Modal */}
      {isEditModalOpen && selectedPatient && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Edit Patient (Local-First)
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedPatient.fullName} · {selectedPatient.referenceCode} (Base Rev: {selectedPatient.revision})
                </p>
              </div>
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Village</label>
                  <input
                    type="text"
                    required
                    value={editForm.village}
                    onChange={(e) => setEditForm({ ...editForm, village: e.target.value })}
                    className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Risk Tag</label>
                <select
                  value={editForm.riskTag}
                  onChange={(e) => setEditForm({ ...editForm, riskTag: e.target.value as any })}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                >
                  <option value="routine">Routine</option>
                  <option value="follow_up">Follow Up</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Medical Notes
                </label>
                <textarea
                  rows={3}
                  value={editForm.medicalNotes}
                  onChange={(e) => setEditForm({ ...editForm, medicalNotes: e.target.value })}
                  className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  <strong>Atomic Transaction:</strong> Commits updates to patient and queues a <code>PATIENT_UPDATE</code> operation retaining base revision <code>{selectedPatient.revision}</code>.
                </span>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg shadow-sm"
                >
                  Save Local Update
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Patient Confirmation Modal */}
      {patientToDelete && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center gap-3 text-rose-600 mb-3">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-lg font-bold text-slate-900">Confirm Soft Deletion</h3>
            </div>
            <p className="text-sm text-slate-600 mb-4">
              Are you sure you want to delete patient <strong>{patientToDelete.fullName}</strong> ({patientToDelete.referenceCode})?
            </p>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-600 mb-4">
              This executes an atomic <code>PATIENT_DELETE</code> tombstone in local IndexedDB. The record will be hidden from the active registry and queued in the Outbox.
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setPatientToDelete(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold rounded-lg shadow-sm"
              >
                Delete Patient
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Patient Detail Modal */}
      {selectedPatient && !isEditModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <div>
                <div className="text-xs font-mono text-emerald-600 font-semibold">
                  {selectedPatient.referenceCode}
                </div>
                <h3 className="text-xl font-bold text-slate-900">{selectedPatient.fullName}</h3>
              </div>
              <button
                onClick={() => setSelectedPatient(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-sm text-slate-700">
              <div className="grid grid-cols-2 gap-4">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-slate-400" />
                  <span>DOB: {selectedPatient.dateOfBirth}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-slate-400" />
                  <span>Phone: {selectedPatient.phone}</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-slate-400" />
                  <span>Village: {selectedPatient.village}</span>
                </div>
                <div className="flex items-center gap-2">
                  <HeartPulse className="w-4 h-4 text-slate-400" />
                  <span>Blood: {selectedPatient.bloodGroup || 'Not recorded'}</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Medical Notes
                </div>
                <p className="text-slate-800 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                  {selectedPatient.medicalNotes || 'No notes on file.'}
                </p>
              </div>

              {/* Patient Observations Timeline */}
              <div className="pt-3 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                  Clinical Observations ({selectedPatientObservations.length})
                </div>
                {selectedPatientObservations.length > 0 ? (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {selectedPatientObservations.map((obs) => (
                      <div key={obs.observationId} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-xs flex items-center justify-between">
                        <div>
                          <span className="font-semibold capitalize text-slate-800">{obs.observationType.replace('_', ' ')}</span>:{' '}
                          <span className="font-bold text-slate-900">{obs.value} {obs.unit}</span>
                          {obs.notes && <div className="text-[11px] text-slate-500 mt-0.5">{obs.notes}</div>}
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {new Date(obs.observedAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No observations recorded yet.</p>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs text-slate-500">
                <div>Canonical Revision: {selectedPatient.revision}</div>
                <div>Sync Status: {selectedPatient.syncStatus}</div>
                <div>Clinic ID: {selectedPatient.clinicId}</div>
                <div>Assigned Worker: {selectedPatient.assignedWorkerId}</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 mt-6 pt-4 border-t border-slate-100">
              {selectedPatient.deletedAt === null && (
                <button
                  onClick={() => setPatientToDelete(selectedPatient)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-rose-600 hover:bg-rose-50 text-xs font-semibold rounded-lg border border-rose-200"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Patient
                </button>
              )}
              <div className="flex items-center gap-2 ml-auto">
                {selectedPatient.deletedAt === null && (
                  <button
                    onClick={() => handleOpenEdit(selectedPatient)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg shadow-sm"
                  >
                    <Edit2 className="w-4 h-4" />
                    Edit Patient
                  </button>
                )}
                <button
                  onClick={() => setSelectedPatient(null)}
                  className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
