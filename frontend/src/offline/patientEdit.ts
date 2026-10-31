import type { LocalPatient } from './types.js';
import type { UpdatePatientInput } from './repository.js';

/** Compare with the snapshot shown in the form, not a later live-query record. */
export function patientEditPatch(original: LocalPatient, form: UpdatePatientInput): UpdatePatientInput {
  const changes: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(form)) {
    const previous = original[field as keyof LocalPatient];
    if (value !== undefined && JSON.stringify(value) !== JSON.stringify(previous ?? '')) changes[field] = value;
  }
  return changes as UpdatePatientInput;
}
