import { Component, DestroyRef, ElementRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { LangService } from './lang.service';
import { MessagesService, type Conversation, type Thread } from './messages.service';
import { initialsOf } from './doctor.service';

/** Messagerie patient ↔ médecin : liste des conversations et fil de discussion (/messages?with=ID). */
@Component({
  selector: 'app-messages',
  standalone: true,
  imports: [FormsModule],
  template: `
<section class="page-section">
  <div class="page-intro"><div><span class="section-kicker">{{ t('MESSAGERIE','المراسلة') }}</span><h1>{{ t('Vos échanges avec vos soignants.','تواصلك مع من يعالجك.') }}</h1><p>{{ t('Posez une question pratique à un médecin chez qui vous avez pris rendez-vous. En cas d’urgence, appelez le 190.','اطرح سؤالاً عملياً على طبيب حجزت عنده موعداً. في حالة الطوارئ، اتصل بالرقم 190.') }}</p></div><div class="page-intro-icon">✉</div></div>

  @if (!auth.user()) {
    <div class="ms-empty"><h2>{{ t('Connectez-vous pour accéder à votre messagerie','سجل الدخول للوصول إلى رسائلك') }}</h2>
      <button class="primary-btn" (click)="router.navigateByUrl('/account')">{{ t('Se connecter','تسجيل الدخول') }}</button></div>
  } @else {
    <div class="ms" [class.open]="current() !== null">
      <aside class="ms-list" [attr.aria-label]="t('Conversations','المحادثات')">
        @for (th of threads(); track th.with.id) {
          <button class="ms-item" [class.active]="current() === th.with.id" (click)="open(th.with.id)">
            <span class="ms-av">@if (th.with.photo_url) {<img [src]="th.with.photo_url" alt="">} @else { {{ initials(th.with.name) }} }</span>
            <span class="ms-meta"><b>{{ th.with.name }}</b>
              <small>{{ th.last ? (th.last.from_me ? t('Vous : ','أنت: ') : '') + th.last.body : (th.with.specialty ?? t('Nouvelle conversation','محادثة جديدة')) }}</small></span>
            @if (th.unread) { <span class="ms-badge">{{ th.unread }}</span> }
          </button>
        } @empty {
          <p class="ms-hint">{{ loading() ? t('Chargement…','جارٍ التحميل…') : t('Aucune conversation. La messagerie s’ouvre avec les médecins chez qui vous avez un rendez-vous.','لا توجد محادثات. تُفتح المراسلة مع الأطباء الذين لديك موعد عندهم.') }}</p>
        }
      </aside>

      <div class="ms-pane">
        @if (conv(); as c) {
          <header class="ms-head">
            <button class="ms-back" (click)="close()" [attr.aria-label]="t('Retour','رجوع')">←</button>
            <span class="ms-av">@if (c.with.photo_url) {<img [src]="c.with.photo_url" alt="">} @else { {{ initials(c.with.name) }} }</span>
            <div><b>{{ c.with.name }}</b>@if (c.with.specialty) {<small>{{ c.with.specialty }}</small>}</div>
          </header>
          <div class="ms-thread" #thread>
            @for (m of c.messages; track m.id) {
              <div class="ms-msg" [class.me]="m.from_me"><p>{{ m.body }}</p><time>{{ when(m.created_at) }}@if (m.from_me && m.read) { · {{ t('lu','مقروءة') }} }</time></div>
            } @empty { <p class="ms-hint">{{ t('Écrivez votre premier message.','اكتب رسالتك الأولى.') }}</p> }
          </div>
          @if (c.can_write) {
            <form class="ms-compose" (ngSubmit)="send()">
              <textarea [(ngModel)]="draft" name="draft" rows="2" maxlength="2000" (keydown.enter)="onEnter($event)" [placeholder]="t('Votre message… (Entrée pour envoyer)','رسالتك… (Enter للإرسال)')" [attr.aria-label]="t('Votre message','رسالتك')"></textarea>
              <button class="primary-btn" type="submit" [disabled]="sending() || !draft.trim()">{{ t('Envoyer','إرسال') }}</button>
            </form>
          } @else { <p class="ms-hint">{{ t('Ce praticien ne peut pas recevoir de messages.','لا يمكن لهذا المختص استقبال الرسائل.') }}</p> }
        } @else if (error()) {
          <p class="ms-hint ms-err" role="alert">{{ error() }}</p>
        } @else {
          <p class="ms-hint">{{ t('Choisissez une conversation.','اختر محادثة.') }}</p>
        }
        @if (error() && conv()) { <p class="ms-hint ms-err" role="alert">{{ error() }}</p> }
      </div>
    </div>
  }
</section>`,
  styles: [`
    .ms { display: grid; grid-template-columns: 300px minmax(0, 1fr); min-height: 520px; background: var(--surface); border: 1px solid var(--line); border-radius: 18px; overflow: hidden; }
    .ms-list { border-inline-end: 1px solid var(--line); overflow-y: auto; max-height: 620px; }
    .ms-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 14px; border: 0; border-bottom: 1px solid var(--line); background: none; text-align: start; cursor: pointer; color: var(--ink); }
    .ms-item.active, .ms-item:hover { background: var(--pale); }
    .ms-av { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; overflow: hidden; background: var(--teal); color: #fff; font-weight: 800; font-size: 13px; }
    .ms-av img { width: 100%; height: 100%; object-fit: cover; }
    .ms-meta { flex: 1; min-width: 0; display: grid; }
    .ms-meta b { font-size: 14px; color: var(--deep); }
    .ms-meta small { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ms-badge { background: #d93025; color: #fff; border-radius: 999px; min-width: 20px; padding: 2px 6px; font-size: 11px; font-weight: 800; text-align: center; }
    .ms-pane { display: flex; flex-direction: column; min-width: 0; }
    .ms-head { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
    .ms-head div { display: grid; } .ms-head small { color: var(--muted); font-size: 12px; } .ms-head b { color: var(--deep); }
    .ms-back { display: none; border: 0; background: none; font-size: 20px; color: var(--navy); cursor: pointer; }
    .ms-thread { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; max-height: 480px; background: var(--surface2); }
    .ms-msg { max-width: 75%; align-self: flex-start; }
    .ms-msg p { margin: 0; padding: 10px 13px; border-radius: 14px 14px 14px 4px; background: var(--surface); border: 1px solid var(--line); white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.5; color: var(--ink); }
    .ms-msg.me { align-self: flex-end; }
    .ms-msg.me p { background: var(--chat-user, #0b325e); color: #fff; border-color: transparent; border-radius: 14px 14px 4px 14px; }
    .ms-msg time { display: block; margin-top: 3px; font-size: 11px; color: var(--muted); }
    .ms-msg.me time { text-align: end; }
    .ms-compose { display: flex; gap: 10px; padding: 12px; border-top: 1px solid var(--line); }
    .ms-compose textarea { flex: 1; resize: none; border: 2px solid var(--line); border-radius: 12px; padding: 10px; font: inherit; font-size: 14px; background: var(--surface); color: var(--ink); }
    .ms-compose textarea:focus { outline: none; border-color: var(--teal); }
    .ms-compose button { align-self: stretch; padding: 0 20px; border-radius: 12px; }
    .ms-hint { padding: 18px; color: var(--muted); font-size: 14px; }
    .ms-err { color: #b42318; }
    .ms-empty { text-align: center; padding: 40px 20px; background: var(--surface); border: 1px solid var(--line); border-radius: 18px; }
    @media (max-width: 760px) {
      .ms { grid-template-columns: 1fr; }
      .ms.open .ms-list { display: none; }
      .ms:not(.open) .ms-pane { display: none; }
      .ms-back { display: block; }
      .ms-list { border-inline-end: 0; }
    }
  `],
})
export class MessagesComponent {
  readonly auth = inject(AuthService);
  readonly router = inject(Router);
  private route = inject(ActivatedRoute);
  private api = inject(MessagesService);
  private lang = inject(LangService).lang;
  private thread = viewChild<ElementRef<HTMLElement>>('thread');

  readonly threads = signal<Thread[]>([]);
  readonly current = signal<number | null>(null);
  readonly conv = signal<Conversation | null>(null);
  readonly loading = signal(true);
  readonly sending = signal(false);
  readonly error = signal('');
  draft = '';

  constructor() {
    const wanted = Number(this.route.snapshot.queryParamMap.get('with')) || null;
    effect(() => {
      if (!this.auth.user()) return;
      untracked(() => { this.loadThreads(); if (wanted) this.open(wanted); });
    });
    // Nouveaux messages : la conversation ouverte toutes les 6 s, la liste toutes les 20 s
    const fast = setInterval(() => this.poll(), 6000);
    const slow = setInterval(() => this.loadThreads(), 20000);
    inject(DestroyRef).onDestroy(() => { clearInterval(fast); clearInterval(slow); });
  }

  t(fr: string, ar: string) { return this.lang() === 'fr' ? fr : ar; }
  initials(name: string) { return initialsOf(name); }
  when(iso: string) {
    return new Intl.DateTimeFormat(this.lang() === 'fr' ? 'fr-FR' : 'ar-TN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tunis' }).format(new Date(iso));
  }

  async loadThreads() {
    try { this.threads.set(await this.api.threads()); } catch { /* liste indisponible : on garde l'ancienne */ }
    finally { this.loading.set(false); }
  }

  async open(id: number) {
    this.current.set(id);
    this.error.set('');
    this.conv.set(null);
    this.router.navigate([], { relativeTo: this.route, queryParams: { with: id }, replaceUrl: true });
    try {
      this.conv.set(await this.api.conversation(id));
      this.scrollDown();
      this.threads.update((list) => list.map((th) => (th.with.id === id ? { ...th, unread: 0 } : th)));
      this.api.refreshUnread();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Erreur');
    }
  }

  close() {
    this.current.set(null);
    this.conv.set(null);
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  onEnter(e: Event) {
    if ((e as KeyboardEvent).shiftKey) return;
    e.preventDefault();
    this.send();
  }

  async send() {
    const c = this.conv();
    const body = this.draft.trim();
    if (!c || !body || this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    try {
      const m = await this.api.send(c.with.id, body);
      this.draft = '';
      this.conv.set({ ...c, messages: [...c.messages, m] });
      this.scrollDown();
      this.loadThreads();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Erreur');
    } finally {
      this.sending.set(false);
    }
  }

  /** Relit la conversation ouverte : nouveaux messages et accusés de lecture (« lu ») de mes messages. */
  private async poll() {
    const c = this.conv();
    if (!c || document.hidden) return;
    try {
      const fresh = await this.api.conversation(c.with.id);
      if (this.conv()?.with.id !== c.with.id) return;
      const grew = fresh.messages.length > c.messages.length;
      if (grew || fresh.messages.some((m, i) => m.read !== c.messages[i]?.read)) {
        this.conv.set(fresh);
        if (grew) { this.scrollDown(); this.api.refreshUnread(); }
      }
    } catch { /* hors ligne : nouvel essai au prochain tour */ }
  }

  private scrollDown() {
    setTimeout(() => { const el = this.thread()?.nativeElement; if (el) el.scrollTop = el.scrollHeight; });
  }
}
