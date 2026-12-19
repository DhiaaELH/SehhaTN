import { Component, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { LangService } from './lang.service';

interface Overview {
  patients: number; registered_doctors: number; doctors_to_verify: number; osm_doctors: number; facilities: number;
  upcoming_appointments: number; reviews: number; reviews_pending: number; messages: number; contact_new: number;
  content_approved: number; content_total: number;
}
interface AdminDoctor { id: number; name: string; specialty: string; city: string; governorate: string; email: string; phone: string | null;
  verified: boolean; medical_reviewer: boolean; appointments: number; created_at: string; }
interface AdminReview { id: number; rating: number; comment: string | null; status: string; doctor_id: number; doctor_name: string; author: string; created_at: string; }
interface ContactMessage { id: number; reference: string; name: string; email: string; topic: string; message: string; status: string; created_at: string; }
type Tab = 'overview' | 'doctors' | 'reviews' | 'contact';

const TOPICS: Record<string, string> = { account: 'Compte', appointment: 'Rendez-vous', doctor: 'Médecin', data: 'Données personnelles', bug: 'Problème technique', other: 'Autre' };

/** Espace administrateur (/admin) : vérification des médecins, modération des avis, messages de contact. */
@Component({
  selector: 'app-admin',
  standalone: true,
  template: `
<section class="page-section">
  <div class="page-intro"><div><span class="section-kicker">{{ t('ADMINISTRATION','الإدارة') }}</span><h1>{{ t('Espace administrateur','فضاء الإدارة') }}</h1><p>{{ t('Vérifiez les médecins, modérez les avis et répondez aux messages.','تحقق من الأطباء وراجع الآراء وأجب على الرسائل.') }}</p></div><div class="page-intro-icon">⚙</div></div>
  @if (auth.user()?.role !== 'admin') {
    <p class="ad-empty">{{ t('Accès réservé aux administrateurs.','الدخول مخصص للمشرفين.') }}</p>
  } @else {
    <nav class="ad-tabs" role="tablist">
      @for (x of tabs; track x.key) { <button role="tab" [class.on]="tab() === x.key" [attr.aria-selected]="tab() === x.key" (click)="open(x.key)">{{ x.label }}@if (x.count && x.count()) { <span>{{ x.count() }}</span> }</button> }
      <button (click)="router.navigateByUrl('/relecture')">{{ t('Relecture médicale ↗','المراجعة الطبية ↗') }}</button>
    </nav>
    @if (error()) { <p class="ad-err" role="alert">{{ error() }}</p> }

    @switch (tab()) {
      @case ('overview') {
        @if (ov(); as o) {
          <div class="ad-stats">
            @for (s of stats(o); track s.label) { <article [class.warn]="s.warn"><b>{{ s.value }}</b><span>{{ s.label }}</span></article> }
          </div>
          <div class="ad-progress"><span>{{ t('Relecture médicale du contenu','المراجعة الطبية للمحتوى') }} : {{ o.content_approved }} / {{ o.content_total }}</span>
            <i [style.width.%]="o.content_total ? (100 * o.content_approved / o.content_total) : 0"></i></div>
        }
      }
      @case ('doctors') {
        <div class="ad-filter">@for (f of [['pending','À vérifier'],['verified','Vérifiés'],['','Tous']]; track f[0]) { <button [class.on]="filter() === f[0]" (click)="setFilter(f[0])">{{ f[1] }}</button> }</div>
        @for (d of doctors(); track d.id) {
          <article class="ad-row">
            <div><b>{{ d.name }}</b> @if (d.verified) { <em class="ok">✓ {{ t('vérifié','موثق') }}</em> }
              <small>{{ d.specialty }} · {{ d.city }}, {{ d.governorate }} · {{ d.email }}@if (d.phone) { · {{ d.phone }} } · {{ d.appointments }} {{ t('rendez-vous','مواعيد') }} · {{ t('inscrit le','سجل في') }} {{ date(d.created_at) }}</small></div>
            <div class="ad-actions">
              <a [href]="'doctors/' + d.id" (click)="$event.preventDefault(); router.navigate(['/doctors', d.id])">{{ t('Fiche','البطاقة') }}</a>
              <label><input type="checkbox" [checked]="d.medical_reviewer" (change)="patchDoctor(d, { medical_reviewer: !d.medical_reviewer })"> {{ t('Relecteur médical','مراجع طبي') }}</label>
              <button class="primary-btn" (click)="patchDoctor(d, { verified: !d.verified })">{{ d.verified ? t('Retirer la vérification','إلغاء التوثيق') : t('Vérifier','توثيق') }}</button>
            </div>
          </article>
        } @empty { <p class="ad-empty">{{ t('Aucun médecin dans cette liste.','لا يوجد أطباء في هذه القائمة.') }}</p> }
      }
      @case ('reviews') {
        <div class="ad-filter">@for (f of [['published','Publiés'],['rejected','Masqués'],['','Tous']]; track f[0]) { <button [class.on]="filter() === f[0]" (click)="setFilter(f[0])">{{ f[1] }}</button> }</div>
        @for (r of reviews(); track r.id) {
          <article class="ad-row">
            <div><b>{{ '★'.repeat(r.rating) }}{{ '☆'.repeat(5 - r.rating) }}</b> <small>{{ r.author }} → {{ r.doctor_name }} · {{ date(r.created_at) }}</small>
              <p>{{ r.comment || t('(sans commentaire)','(بدون تعليق)') }}</p></div>
            <div class="ad-actions"><button class="primary-btn" (click)="setReview(r, r.status === 'rejected' ? 'published' : 'rejected')">{{ r.status === 'rejected' ? t('Publier','نشر') : t('Masquer','إخفاء') }}</button></div>
          </article>
        } @empty { <p class="ad-empty">{{ t('Aucun avis de patient réel pour le moment.','لا توجد آراء مرضى حقيقيين حالياً.') }}</p> }
      }
      @case ('contact') {
        <div class="ad-filter">@for (f of [['new','Nouveaux'],['in_progress','En cours'],['closed','Traités'],['','Tous']]; track f[0]) { <button [class.on]="filter() === f[0]" (click)="setFilter(f[0])">{{ f[1] }}</button> }</div>
        @for (m of contact(); track m.id) {
          <article class="ad-row">
            <div><b>{{ m.reference }} · {{ topic(m.topic) }}</b> <small>{{ m.name }} · <a [href]="'mailto:' + m.email">{{ m.email }}</a> · {{ date(m.created_at) }}</small><p>{{ m.message }}</p></div>
            <div class="ad-actions">
              <select [value]="m.status" (change)="setContact(m, $any($event.target).value)" [attr.aria-label]="t('Statut','الحالة')">
                <option value="new">{{ t('Nouveau','جديد') }}</option><option value="in_progress">{{ t('En cours','قيد المعالجة') }}</option><option value="closed">{{ t('Traité','تمت المعالجة') }}</option>
              </select>
            </div>
          </article>
        } @empty { <p class="ad-empty">{{ t('Aucun message.','لا توجد رسائل.') }}</p> }
      }
    }
  }
</section>`,
  styles: [`
    .ad-tabs, .ad-filter { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 14px; }
    .ad-tabs button, .ad-filter button { border: 1px solid var(--line); background: var(--surface); color: var(--navy); border-radius: 999px; padding: 8px 14px; font-weight: 700; font-size: 13px; cursor: pointer; }
    .ad-tabs button.on, .ad-filter button.on { background: var(--navy-bg); border-color: var(--navy); color: #fff; }
    .ad-tabs span { margin-inline-start: 6px; background: #d93025; color: #fff; border-radius: 999px; padding: 1px 7px; font-size: 11px; }
    .ad-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; }
    .ad-stats article { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 16px; display: grid; gap: 4px; }
    .ad-stats article.warn { border-color: #f0b429; background: #fff8e6; }
    .ad-stats b { font: 800 26px Montserrat, sans-serif; color: var(--deep); } .ad-stats span { font-size: 12px; color: var(--muted); }
    .ad-progress { margin-top: 16px; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 14px; position: relative; overflow: hidden; font-size: 13px; font-weight: 700; color: var(--deep); }
    .ad-progress i { position: absolute; inset-block: 0; inset-inline-start: 0; background: #00a6b822; }
    .ad-row { display: flex; justify-content: space-between; gap: 14px; align-items: center; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 14px; margin-bottom: 10px; }
    .ad-row b { color: var(--deep); } .ad-row small { display: block; color: var(--muted); font-size: 12px; margin-top: 3px; }
    .ad-row p { margin: 6px 0 0; font-size: 13px; white-space: pre-wrap; }
    .ad-row em.ok { font-style: normal; color: #0a7a55; font-size: 12px; font-weight: 700; }
    .ad-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: flex-end; font-size: 12px; }
    .ad-actions .primary-btn { padding: 8px 12px; border-radius: 10px; font-size: 12px; }
    .ad-actions a { color: var(--teal); font-weight: 700; }
    .ad-empty { color: var(--muted); padding: 20px 0; }
    .ad-err { color: var(--coral); }
    @media (max-width: 700px) { .ad-row { flex-direction: column; align-items: stretch; } .ad-actions { justify-content: flex-start; } }
  `],
})
export class AdminComponent {
  readonly auth = inject(AuthService);
  readonly router = inject(Router);
  private lang = inject(LangService).lang;

  readonly tab = signal<Tab>('overview');
  readonly filter = signal('');
  readonly error = signal('');
  readonly ov = signal<Overview | null>(null);
  readonly doctors = signal<AdminDoctor[]>([]);
  readonly reviews = signal<AdminReview[]>([]);
  readonly contact = signal<ContactMessage[]>([]);
  readonly tabs: { key: Tab; label: string; count?: () => number }[] = [
    { key: 'overview', label: 'Vue d’ensemble' },
    { key: 'doctors', label: 'Médecins', count: () => this.ov()?.doctors_to_verify ?? 0 },
    { key: 'reviews', label: 'Avis' },
    { key: 'contact', label: 'Messages de contact', count: () => this.ov()?.contact_new ?? 0 },
  ];
  private readonly defaults: Record<Tab, string> = { overview: '', doctors: 'pending', reviews: 'published', contact: 'new' };

  constructor() {
    effect(() => { if (this.auth.user()?.role === 'admin') untracked(() => this.open('overview')); });
  }

  t(fr: string, ar: string) { return this.lang() === 'fr' ? fr : ar; }
  date(iso: string) { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); }
  topic(k: string) { return TOPICS[k] ?? k; }
  stats(o: Overview) {
    return [
      { label: 'Médecins à vérifier', value: o.doctors_to_verify, warn: o.doctors_to_verify > 0 },
      { label: 'Messages de contact non lus', value: o.contact_new, warn: o.contact_new > 0 },
      { label: 'Patients inscrits', value: o.patients }, { label: 'Médecins inscrits', value: o.registered_doctors },
      { label: 'Rendez-vous à venir', value: o.upcoming_appointments }, { label: 'Messages échangés', value: o.messages },
      { label: 'Avis de patients', value: o.reviews }, { label: 'Cabinets OpenStreetMap', value: o.osm_doctors },
      { label: 'Lieux de soins', value: o.facilities },
    ];
  }

  private async call<T>(path: string, init?: RequestInit): Promise<T | null> {
    this.error.set('');
    try { return await this.auth.request<T>(path, init); } catch (e) { this.error.set(e instanceof Error ? e.message : 'Erreur'); return null; }
  }

  async open(tab: Tab) {
    this.tab.set(tab);
    this.filter.set(this.defaults[tab]);
    this.ov.set(await this.call<Overview>('/admin/overview'));
    await this.reload();
  }
  setFilter(f: string) { this.filter.set(f); this.reload(); }

  private async reload() {
    const qs = this.filter() ? `?status=${this.filter()}` : '';
    if (this.tab() === 'doctors') this.doctors.set((await this.call<AdminDoctor[]>('/admin/doctors' + qs)) ?? []);
    if (this.tab() === 'reviews') this.reviews.set((await this.call<AdminReview[]>('/admin/reviews' + qs)) ?? []);
    if (this.tab() === 'contact') this.contact.set((await this.call<ContactMessage[]>('/admin/contact' + qs)) ?? []);
  }

  async patchDoctor(d: AdminDoctor, change: { verified?: boolean; medical_reviewer?: boolean }) {
    const r = await this.call<Partial<AdminDoctor>>(`/admin/doctors/${d.id}`, { method: 'PATCH', body: JSON.stringify(change) });
    if (r) { this.doctors.update((l) => l.map((x) => (x.id === d.id ? { ...x, ...r } : x))); this.ov.set(await this.call<Overview>('/admin/overview')); }
  }
  async setReview(r: AdminReview, status: string) {
    if (await this.call(`/admin/reviews/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })) {
      this.reviews.update((l) => l.map((x) => (x.id === r.id ? { ...x, status } : x)));
    }
  }
  async setContact(m: ContactMessage, status: string) {
    if (await this.call(`/admin/contact/${m.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })) {
      this.contact.update((l) => l.map((x) => (x.id === m.id ? { ...x, status } : x)));
      this.ov.set(await this.call<Overview>('/admin/overview'));
    }
  }
}
