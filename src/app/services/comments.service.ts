import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export interface CommentItem {
  id: string;
  productId: string;
  author: string;
  message: string;
  createdAt: Date;
}

@Injectable({ providedIn: 'root' })
export class CommentsService {
  private store = new Map<string, BehaviorSubject<CommentItem[]>>();

  comments$(productId: string): Observable<CommentItem[]> {
    return this.ensure(productId).asObservable();
  }

  add(productId: string, message: string, author = 'Anonymous') {
    const sub = this.ensure(productId);
    const current = sub.getValue();
    const item: CommentItem = {
      id: Math.random().toString(36).slice(2),
      productId,
      author,
      message: message.trim(),
      createdAt: new Date(),
    };
    sub.next([...current, item]);
  }

  private ensure(productId: string) {
    if (!this.store.has(productId)) {
      this.store.set(productId, new BehaviorSubject<CommentItem[]>([]));
    }
    return this.store.get(productId)!;
  }
}
