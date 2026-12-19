import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from './auth.service';

interface Review { status: 'approved' | 'needs_change'; comment: string | null; reviewer_name: string; reviewed_at: string; }
interface Item { type: 'symptom' | 'red_flag' | 'condition'; key: string; title: string; group: string;
  facts: [string, string][]; lists: [string, string[]][]; review: Review | null; }
type Filter = 'todo' | 'needs_change' | 'approved' | 'all';

const TYPE_LABEL = { symptom: 'Symptôme', red_flag: 'Signe d’alerte', condition: 'Affection (guide santé)' };

/** Relecture médicale (/relecture) : un médecin relecteur valide chaque élément du contenu de l'orientation.
 *  « Imprimer le dossier » produit le document complet à relire sur papier. */
@Component({
  selector: 'app-review',
  standalone: true,
  imports: [FormsModule],
  template: `
<section class="page-section rv">
  <div class="page-intro"><div><span class="section-kicker">RELECTURE MÉDICALE</span><h1>Validation du contenu par un médecin</h1>
    <p>Chaque symptôme, signe d’alerte et fiche du guide est vérifié un par un. Quand tout est validé, l’orientation et l’assistant affichent « Relu par » avec le nom des relecteurs.</p></div><div class="page-intro-icon">✓</div></div>
  @if (denied()) {
    <p class="rv-msg">{{ denied() }}</p>
  } @else {
    <div class="rv-bar">
      <div class="rv-progress"><b>{{ approved() }} / {{ items().length }}</b> validés · {{ toFix() }} à corriger@if (reviewer) { · relecteur : {{ reviewer }} }<i [style.width.%]="items().length ? 100 * approved() / items().length : 0"></i></div>
      <button class="outline-btn" (click)="printAll()">Imprimer le dossier de relecture</button>
    </div>
    <div class="rv-filter">
      @for (f of filters; track f[0]) { <button [class.on]="filter() === f[0]" (click)="filter.set(f[0])">{{ f[1] }}</button> }
      <input [(ngModel)]="query" placeholder="Rechercher…" aria-label="Rechercher un élément">
    </div>
    @if (error()) { <p class="rv-msg err" role="alert">{{ error() }}</p> }
    @for (it of shown(); track it.type + it.key) {
      <article class="rv-item" [attr.data-s]="it.review?.status ?? 'todo'">
        <header><span class="rv-type">{{ typeLabel(it.type) }} · {{ it.group }}</span><h2>{{ it.title }}</h2></header>
        <dl>@for (f of it.facts; track f[0]) { <dt>{{ f[0] }}</dt><dd>{{ f[1] }}</dd> }</dl>
        @for (l of it.lists; track l[0]) { <h3>{{ l[0] }}</h3><ul>@for (x of l[1]; track $index) { <li>{{ x }}</li> }</ul> }
        @if (it.review; as r) {
          <p class="rv-state">{{ r.status === 'approved' ? '✓ Validé' : '⚠ À corriger' }} par {{ r.reviewer_name }} le {{ date(r.reviewed_at) }}@if (r.comment) { — « {{ r.comment }} » }</p>
        }
        <div class="rv-actions">
          <input [(ngModel)]="notes[it.type + it.key]" [name]="'c' + it.key" placeholder="Commentaire (obligatoire pour demander une correction)">
          <button class="outline-btn" (click)="decide(it, 'needs_change')" [disabled]="busy()">À corriger</button>
          <button class="primary-btn" (click)="decide(it, 'approved')" [disabled]="busy()">Valider</button>
        </div>
      </article>
    } @empty { <p class="rv-msg">{{ loading() ? 'Chargement…' : 'Rien dans cette liste.' }}</p> }
  }
</section>`,
  styles: [`
    .rv-bar { display: flex; gap: 12px; align-items: stretch; margin-bottom: 12px; flex-wrap: wrap; }
    .rv-progress { flex: 1; position: relative; overflow: hidden; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; font-size: 13px; color: var(--deep); }
    .rv-progress i { position: absolute; inset-block: 0; inset-inline-start: 0; background: #0a7a5522; }
    .rv-filter { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
    .rv-filter button { border: 1px solid var(--line); background: var(--surface); color: var(--navy); border-radius: 999px; padding: 7px 13px; font-weight: 700; font-size: 13px; cursor: pointer; }
    .rv-filter button.on { background: var(--navy-bg); color: #fff; border-color: var(--navy); }
    .rv-filter input { margin-inline-start: auto; min-width: 200px; border: 1px solid var(--line); border-radius: 10px; padding: 0 12px; background: var(--surface); color: var(--ink); }
    .rv-item { background: var(--surface); border: 1px solid var(--line); border-inline-start: 5px solid #c7d3e3; border-radius: 14px; padding: 16px; margin-bottom: 12px; }
    .rv-item[data-s="approved"] { border-inline-start-color: #0a7a55; } .rv-item[data-s="needs_change"] { border-inline-start-color: #e0a100; }
    .rv-type { font-size: 11px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: var(--teal); }
    .rv-item h2 { margin: 4px 0 8px; font: 800 16px Montserrat, sans-serif; color: var(--deep); }
    .rv-item dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; margin: 0 0 6px; font-size: 13px; }
    .rv-item dt { color: var(--muted); } .rv-item dd { margin: 0; font-weight: 600; }
    .rv-item h3 { margin: 8px 0 2px; font-size: 12px; color: var(--text2); }
    .rv-item ul { margin: 0; padding-inline-start: 18px; font-size: 13px; }
    .rv-state { font-size: 12px; color: var(--text2); margin: 10px 0 0; }
    .rv-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    .rv-actions input { flex: 1; min-width: 220px; border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; background: var(--surface); color: var(--ink); }
    .rv-actions button { padding: 8px 14px; border-radius: 10px; }
    .rv-msg { color: var(--muted); } .rv-msg.err { color: var(--coral); }
  `],
})
export class ReviewComponent {
  private auth = inject(AuthService);
  readonly items = signal<Item[]>([]);
  readonly filter = signal<Filter>('todo');
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly denied = signal('');
  reviewer = '';
  query = '';
  notes: Record<string, string> = {};
  readonly filters: [Filter, string][] = [['todo', 'À relire'], ['needs_change', 'À corriger'], ['approved', 'Validés'], ['all', 'Tout']];

  readonly approved = computed(() => this.items().filter((i) => i.review?.status === 'approved').length);
  readonly toFix = computed(() => this.items().filter((i) => i.review?.status === 'needs_change').length);

  constructor() {
    effect(() => {
      const u = this.auth.user();
      untracked(() => {
        if (!u) { this.denied.set('Connectez-vous avec un compte administrateur ou médecin relecteur.'); this.loading.set(false); return; }
        this.load();
      });
    });
  }

  typeLabel(t: Item['type']) { return TYPE_LABEL[t]; }
  date(iso: string) { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); }

  shown() {
    const q = this.query.trim().toLowerCase();
    return this.items().filter((i) => {
      const s = i.review?.status;
      const ok = this.filter() === 'all' || (this.filter() === 'todo' ? !s : s === this.filter());
      return ok && (!q || i.title.toLowerCase().includes(q) || i.key.includes(q));
    });
  }

  async load() {
    this.denied.set('');
    try {
      const r = await this.auth.request<{ reviewer: string; items: Item[] }>('/review/items');
      this.items.set(r.items);
      this.reviewer = r.reviewer;
    } catch (e) {
      this.denied.set(e instanceof Error ? e.message : 'Accès refusé');
    } finally { this.loading.set(false); }
  }

  async decide(it: Item, status: Review['status']) {
    const comment = (this.notes[it.type + it.key] ?? '').trim();
    this.busy.set(true);
    this.error.set('');
    try {
      const review = await this.auth.request<Review>(`/review/items/${it.type}/${it.key}`, {
        method: 'PUT', body: JSON.stringify({ status, ...(comment ? { comment } : {}) }) });
      this.items.update((l) => l.map((x) => (x === it ? { ...x, review } : x)));
    } catch (e) {
      this.error.set(`${it.title} : ${e instanceof Error ? e.message : 'Erreur'}`);
    } finally { this.busy.set(false); }
  }

  /** Dossier complet, à relire sur papier ou à enregistrer en PDF. */
  printAll() {
    const w = window.open('', '_blank');
    if (!w) return;
    const esc = (s: unknown) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
    const body = this.items().map((it) => `<section><h2>${esc(TYPE_LABEL[it.type])} — ${esc(it.title)}</h2>
      <p>${it.facts.map(([k, v]) => `<b>${esc(k)} :</b> ${esc(v)}`).join(' · ')}</p>
      ${it.lists.map(([k, v]) => `<h3>${esc(k)}</h3><ul>${v.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('')}
      <p class="st">${it.review ? `${it.review.status === 'approved' ? 'Validé' : 'À corriger'} par ${esc(it.review.reviewer_name)}${it.review.comment ? ` — ${esc(it.review.comment)}` : ''}` : '☐ Validé &nbsp; ☐ À corriger — commentaire : ______________________'}</p></section>`).join('');
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Dossier de relecture médicale — SehhaTN</title><style>
      body{font-family:Segoe UI,Arial,sans-serif;color:#0b325e;max-width:820px;margin:24px auto;padding:0 20px;font-size:13px}
      section{border-top:1px solid #dbe5f3;padding:10px 0;break-inside:avoid} h2{font-size:15px;margin:0 0 4px} h3{font-size:12px;margin:6px 0 2px}
      ul{margin:0;padding-left:18px} .st{color:#5b6b7d}</style></head><body>
      <h1>Dossier de relecture médicale — SehhaTN</h1><p>${this.items().length} éléments · ${this.approved()} validés · imprimé le ${new Date().toLocaleDateString('fr-FR')}</p>${body}</body></html>`);
    w.document.close();
    w.print();
  }
}
