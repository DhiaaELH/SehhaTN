import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export type DocKind = 'prescription' | 'lab_result' | 'imaging' | 'report' | 'other';
export interface PrescriptionLine { name: string; dosage?: string; frequency?: string; duration?: string; }
export interface MedicalDocument {
  id: number; patient_id: number; kind: DocKind; title: string; notes: string | null; items: PrescriptionLine[] | null;
  file_name: string | null; mime_type: string | null; size_bytes: number | null; created_at: string; has_file: boolean;
  doctor_id: number | null; doctor_name: string | null; doctor_specialty: string | null; doctor_address: string | null;
  doctor_city: string | null; doctor_phone: string | null; patient_name: string;
}

export const KIND_LABELS: Record<DocKind, [string, string]> = {
  prescription: ['Ordonnance', 'وصفة طبية'], lab_result: ['Résultat d’analyses', 'نتيجة تحاليل'],
  imaging: ['Imagerie', 'تصوير طبي'], report: ['Compte rendu', 'تقرير طبي'], other: ['Autre document', 'وثيقة أخرى'],
};

/** Contenu d'un fichier en base64 (sans le préfixe data:…). */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Lecture du fichier impossible'));
    reader.readAsDataURL(file);
  });
}

@Injectable({ providedIn: 'root' })
export class DocumentsService {
  private auth = inject(AuthService);

  mine() { return this.auth.request<MedicalDocument[]>('/documents/me'); }
  ofPatient(patientId: number) { return this.auth.request<{ shared: boolean; items: MedicalDocument[] }>(`/documents/patients/${patientId}`); }
  prescribe(patientId: number, items: PrescriptionLine[], notes?: string) {
    return this.auth.request<MedicalDocument>('/documents/prescriptions', { method: 'POST', body: JSON.stringify({ patient_id: patientId, items, notes }) });
  }
  async upload(body: { kind: DocKind; title: string; notes?: string; patient_id?: number }, file: File) {
    const data = await fileToBase64(file);
    return this.auth.request<MedicalDocument>('/documents', {
      method: 'POST', body: JSON.stringify({ ...body, file: { name: file.name, type: file.type, data } }),
    });
  }
  remove(id: number) { return this.auth.request<unknown>(`/documents/${id}`, { method: 'DELETE' }); }

  /** Télécharge le fichier joint sous son nom d'origine. */
  async save(doc: MedicalDocument) {
    const blob = await this.auth.download(`/documents/${doc.id}/file`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.file_name || `document-${doc.id}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
