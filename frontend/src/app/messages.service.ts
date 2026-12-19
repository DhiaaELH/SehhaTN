import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';

/** L'interlocuteur : un médecin (vu par le patient) ou un patient (vu par le médecin). */
export interface Counterpart { id: number; name: string; specialty: string | null; photo_url: string | null; }
export interface Thread { with: Counterpart; last: { body: string; from_me: boolean; at: string } | null; unread: number; }
export interface Message { id: number; from_me: boolean; body: string; created_at: string; read: boolean; }
export interface Conversation { with: Counterpart; can_write: boolean; messages: Message[]; }

@Injectable({ providedIn: 'root' })
export class MessagesService {
  private auth = inject(AuthService);
  /** Messages non lus (pastille de l'en-tête), rafraîchi toutes les 30 s tant qu'un patient ou un médecin est connecté. */
  readonly unread = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    effect(() => {
      const u = this.auth.user();
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      this.unread.set(0);
      if (typeof window === 'undefined' || !u || (u.role !== 'patient' && u.role !== 'doctor')) return;
      this.refreshUnread();
      this.timer = setInterval(() => this.refreshUnread(), 30_000);
    });
  }

  refreshUnread() {
    this.auth.request<{ count: number }>('/messages/unread').then((r) => this.unread.set(r.count)).catch(() => {});
  }
  threads() { return this.auth.request<Thread[]>('/messages/threads'); }
  /** Conversation (200 derniers messages) ; l'ouvrir marque les messages reçus comme lus. */
  conversation(withId: number) { return this.auth.request<Conversation>(`/messages/with/${withId}`); }
  send(withId: number, body: string) {
    return this.auth.request<Message>(`/messages/with/${withId}`, { method: 'POST', body: JSON.stringify({ body }) });
  }
}
