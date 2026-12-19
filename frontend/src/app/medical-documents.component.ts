import { Component, ElementRef, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DocKind, DocumentsService, KIND_LABELS, MedicalDocument, PrescriptionLine } from './documents.service';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Ordonnances et résultats d'examens.
 *  Sans `patientId` : le dossier du patient connecté. Avec `patientId` : vue d'un médecin pour un patient qu'il suit. */
@Component({
  selector: 'app-medical-documents',
  standalone: true,
  imports: [FormsModule],
  template: `
<div [class.account-card]="!patientId()">
  @if (!patientId()) {
    <span class="account-brand">℞</span>
    <span class="section-kicker">{{ t('DOSSIER MÉDICAL', 'الملف الطبي') }}</span>
    <h1>{{ t('Ordonnances et résultats', 'الوصفات والنتائج') }}</h1>
    <p class="md-intro">{{ t('Les ordonnances rédigées par vos médecins et vos résultats d’examens, au même endroit. Les médecins chez qui vous avez rendez-vous les voient si vous partagez votre carte santé.', 'الوصفات التي يكتبها أطباؤك ونتائج فحوصك في مكان واحد. يراها الأطباء الذين لديك موعد عندهم إذا شاركت بطاقتك الصحية.') }}</p>
  } @else if (!shared()) {
    <p class="md-intro">{{ t('Ce patient ne partage pas sa carte santé : vous voyez seulement les documents que vous avez rédigés.', 'هذا المريض لا يشارك بطاقته الصحية: ترى فقط الوثائق التي كتبتها.') }}</p>
  }

  @if (error()) { <p class="md-err" role="alert">{{ error() }}</p> }
  <ul class="md-list">
    @for (d of docs(); track d.id) {
      <li>
        <span class="md-ico" [attr.data-k]="d.kind">{{ d.kind === 'prescription' ? '℞' : d.mime_type === 'application/pdf' ? 'PDF' : 'IMG' }}</span>
        <div class="md-body"><b>{{ d.title }}</b>
          <small>{{ kind(d.kind) }} · {{ date(d.created_at) }} · {{ d.doctor_name ?? t('ajouté par le patient', 'أضافه المريض') }}</small>
          @if (d.notes && d.kind !== 'prescription') { <small>{{ d.notes }}</small> }</div>
        <div class="md-actions">
          @if (d.kind === 'prescription') { <button class="mini" (click)="print(d)">{{ t('Voir / imprimer', 'عرض / طباعة') }}</button> }
          @if (d.has_file) { <button class="mini" (click)="download(d)">{{ t('Télécharger', 'تنزيل') }}</button> }
          @if (!patientId() || d.doctor_id) { <button class="mini danger" (click)="remove(d)">{{ t('Supprimer', 'حذف') }}</button> }
        </div>
      </li>
    } @empty { <li class="md-none">{{ loading() ? t('Chargement…', 'جارٍ التحميل…') : t('Aucun document pour le moment.', 'لا توجد وثائق حالياً.') }}</li> }
  </ul>

  @if (patientId()) {
    <h3 class="md-sub">{{ t('Nouvelle ordonnance', 'وصفة جديدة') }}</h3>
    @for (l of lines; track $index; let i = $index) {
      <div class="md-line">
        <input [(ngModel)]="l.name" [name]="'n' + i" [placeholder]="t('Médicament et dosage (ex. Paracétamol 1 g)', 'الدواء والجرعة')">
        <input [(ngModel)]="l.dosage" [name]="'d' + i" [placeholder]="t('Posologie', 'المقدار')">
        <input [(ngModel)]="l.frequency" [name]="'f' + i" [placeholder]="t('Fréquence', 'عدد المرات')">
        <input [(ngModel)]="l.duration" [name]="'u' + i" [placeholder]="t('Durée', 'المدة')">
        @if (lines.length > 1) { <button class="mini danger" (click)="lines.splice(i, 1)" [attr.aria-label]="t('Retirer', 'إزالة')">×</button> }
      </div>
    }
    <button class="mini" (click)="lines.push({ name: '' })">+ {{ t('Ajouter un médicament', 'إضافة دواء') }}</button>
    <textarea [(ngModel)]="rxNotes" name="rxNotes" rows="2" [placeholder]="t('Recommandations (facultatif)', 'توصيات (اختياري)')"></textarea>
    <button class="primary-btn" (click)="prescribe()" [disabled]="busy()">{{ t('Enregistrer l’ordonnance', 'حفظ الوصفة') }}</button>
  }

  <h3 class="md-sub">{{ patientId() ? t('Joindre un compte rendu', 'إرفاق تقرير') : t('Ajouter un résultat d’examen', 'إضافة نتيجة فحص') }}</h3>
  <div class="md-upload">
    @if (!patientId()) {
      <select [(ngModel)]="kindSel" name="kind" [attr.aria-label]="t('Type de document', 'نوع الوثيقة')">
        @for (k of uploadKinds; track k) { <option [value]="k">{{ kind(k) }}</option> }
      </select>
    }
    <input [(ngModel)]="title" name="title" [placeholder]="t('Titre (ex. Bilan sanguin de décembre)', 'العنوان')">
    <input #fileInput type="file" accept="application/pdf,image/jpeg,image/png" (change)="pick($event)" [attr.aria-label]="t('Fichier', 'الملف')">
    <button class="primary-btn" (click)="upload()" [disabled]="busy() || !file || title.trim().length < 2">{{ t('Ajouter', 'إضافة') }}</button>
  </div>
  <p class="md-hint">{{ t('PDF, JPEG ou PNG, 5 Mo maximum.', 'PDF أو JPEG أو PNG، بحد أقصى 5 ميغابايت.') }}</p>
</div>`,
  styles: [`
    :host { display: block; }
    .md-intro { font-size: 12px; color: var(--muted); margin: 4px 0 12px; }
    .md-err { color: var(--coral); font-size: 12px; }
    .md-list { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 8px; }
    .md-list li { display: flex; align-items: center; gap: 10px; padding: 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
    .md-ico { flex: none; width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; font: 800 11px Montserrat, sans-serif; background: var(--pale); color: var(--navy); }
    .md-ico[data-k="prescription"] { background: #e6f4ea; color: #1e6b3a; font-size: 18px; }
    .md-body { flex: 1; min-width: 0; display: grid; gap: 2px; }
    .md-body b { font-size: 13px; color: var(--deep); } .md-body small { font-size: 11px; color: var(--muted); }
    .md-actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
    .md-none { color: var(--muted); font-size: 12px; justify-content: center; }
    .mini { border: 0; background: none; color: var(--teal); font-weight: 700; font-size: 11px; cursor: pointer; padding: 2px 0; }
    .mini.danger { color: var(--coral); }
    .md-sub { margin: 16px 0 8px; font: 800 11px Montserrat, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: var(--text2); }
    .md-line { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr auto; gap: 6px; margin-bottom: 6px; }
    input, select, textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; font: inherit; font-size: 12px; background: var(--surface); color: var(--ink); }
    textarea { margin: 8px 0; resize: vertical; }
    .md-upload { display: grid; grid-template-columns: auto 1fr 1fr auto; gap: 8px; align-items: center; }
    .md-upload:has(> :nth-child(3):last-child) { grid-template-columns: 1fr 1fr auto; }
    .md-hint { font-size: 11px; color: var(--muted); margin: 6px 0 0; }
    .primary-btn { padding: 9px 14px; border-radius: 10px; }
    @media (max-width: 640px) { .md-line, .md-upload { grid-template-columns: 1fr; } }
  `],
})
export class MedicalDocumentsComponent {
  private api = inject(DocumentsService);
  readonly lang = input<'fr' | 'ar'>('fr');
  /** Patient suivi (vue médecin) ; absent pour le dossier du patient connecté. */
  readonly patientId = input<number | null>(null);

  readonly docs = signal<MedicalDocument[]>([]);
  readonly shared = signal(true);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly uploadKinds: DocKind[] = ['lab_result', 'imaging', 'report', 'other'];
  kindSel: DocKind = 'lab_result';
  title = '';
  file: File | null = null;
  lines: PrescriptionLine[] = [{ name: '' }];
  rxNotes = '';
  private fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  constructor() {
    effect(() => { this.patientId(); untracked(() => this.load()); });
  }

  t(fr: string, ar: string) { return this.lang() === 'fr' ? fr : ar; }
  kind(k: DocKind) { const l = KIND_LABELS[k]; return this.t(l[0], l[1]); }
  date(iso: string) { return new Date(iso).toLocaleDateString(this.lang() === 'fr' ? 'fr-FR' : 'ar-TN', { day: 'numeric', month: 'short', year: 'numeric' }); }
  pick(e: Event) { this.file = (e.target as HTMLInputElement).files?.[0] ?? null; }

  private async run(job: () => Promise<unknown>) {
    this.busy.set(true);
    this.error.set('');
    try { await job(); } catch (e) { this.error.set(e instanceof Error ? e.message : 'Erreur'); } finally { this.busy.set(false); }
  }

  async load() {
    this.loading.set(true);
    await this.run(async () => {
      const id = this.patientId();
      if (id) { const r = await this.api.ofPatient(id); this.docs.set(r.items); this.shared.set(r.shared); }
      else this.docs.set(await this.api.mine());
    });
    this.loading.set(false);
  }

  prescribe() {
    const id = this.patientId();
    const items = this.lines.filter((l) => l.name?.trim());
    if (!id) return;
    if (!items.length) { this.error.set(this.t('Ajoutez au moins un médicament.', 'أضف دواءً واحداً على الأقل.')); return; }
    this.run(async () => {
      const d = await this.api.prescribe(id, items, this.rxNotes.trim() || undefined);
      this.docs.update((list) => [d, ...list]);
      this.lines = [{ name: '' }];
      this.rxNotes = '';
    });
  }

  upload() {
    const file = this.file;
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { this.error.set(this.t('Fichier trop volumineux (5 Mo maximum).', 'الملف كبير جداً (5 ميغابايت كحد أقصى).')); return; }
    this.run(async () => {
      const d = await this.api.upload({ kind: this.patientId() ? 'report' : this.kindSel, title: this.title.trim(), patient_id: this.patientId() ?? undefined }, file);
      this.docs.update((list) => [d, ...list]);
      this.title = '';
      this.file = null;
      const input = this.fileInput()?.nativeElement;
      if (input) input.value = '';
    });
  }

  download(d: MedicalDocument) { this.run(() => this.api.save(d)); }

  remove(d: MedicalDocument) {
    if (!confirm(this.t(`Supprimer « ${d.title} » ?`, `حذف «${d.title}»؟`))) return;
    this.run(async () => { await this.api.remove(d.id); this.docs.update((list) => list.filter((x) => x.id !== d.id)); });
  }

  /** Ordonnance mise en page dans une nouvelle fenêtre, prête à imprimer ou à enregistrer en PDF. */
  print(d: MedicalDocument) {
    const w = window.open('', '_blank');
    if (!w) { this.error.set(this.t('Autorisez les fenêtres pour imprimer l’ordonnance.', 'اسمح بالنوافذ لطباعة الوصفة.')); return; }
    const rows = (d.items ?? []).map((l, i) => `<li><b>${esc(l.name)}</b>${[l.dosage, l.frequency, l.duration].filter(Boolean).map((x) => ` — ${esc(x)}`).join('')}</li>`).join('');
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>
      body{font-family:Segoe UI,Arial,sans-serif;color:#0b325e;max-width:720px;margin:32px auto;padding:0 24px}
      header{display:flex;justify-content:space-between;border-bottom:2px solid #00a6b8;padding-bottom:12px}
      h1{font-size:26px;letter-spacing:.08em;margin:28px 0 6px} ol{font-size:16px;line-height:1.9} .muted{color:#5b6b7d;font-size:13px}
      footer{margin-top:48px;border-top:1px solid #dbe5f3;padding-top:10px;font-size:11px;color:#5b6b7d} @media print{button{display:none}}
    </style></head><body>
      <header><div><b style="font-size:18px">${esc(d.doctor_name)}</b><div class="muted">${esc(d.doctor_specialty)}<br>${esc([d.doctor_address, d.doctor_city].filter(Boolean).join(', '))}${d.doctor_phone ? '<br>Tél. ' + esc(d.doctor_phone) : ''}</div></div>
      <div style="text-align:right"><b>Sehha<span style="color:#00a6b8">TN</span></b><div class="muted">${esc(new Date(d.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }))}</div></div></header>
      <h1>ORDONNANCE</h1><p class="muted">Patient : <b style="color:#0b325e">${esc(d.patient_name)}</b></p>
      <ol>${rows}</ol>${d.notes ? `<p><b>Recommandations :</b> ${esc(d.notes)}</p>` : ''}
      <footer>Ordonnance établie via SehhaTN (réf. RX-${String(d.id).padStart(5, '0')}). En cas d’urgence, appelez le SAMU au 190.</footer>
      <p><button onclick="print()">Imprimer</button></p></body></html>`);
    w.document.close();
  }
}
