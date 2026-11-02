import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface User {
  name: string;
  email: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly STORAGE_KEY = 'ecoms_user';
  private userSubject = new BehaviorSubject<User | null>(this.readUser());
  user$ = this.userSubject.asObservable();

  private readUser(): User | null {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      return raw ? JSON.parse(raw) as User : null;
    } catch {
      return null;
    }
  }

  private writeUser(u: User | null) {
    if (u) localStorage.setItem(this.STORAGE_KEY, JSON.stringify(u));
    else localStorage.removeItem(this.STORAGE_KEY);
    this.userSubject.next(u);
  }

  register(name: string, email: string, password: string): User {
    // In a real app, call backend. Here we just store locally.
    const user: User = { name, email };
    this.writeUser(user);
    // Optionally store a simple password hash or token if needed.
    return user;
  }

  login(email: string, password: string): User | null {
    // For demo: accept any password if a user with same email exists in storage,
    // or create a new one with the email and empty name.
    let current = this.readUser();
    if (!current || current.email !== email) {
      current = { name: email.split('@')[0], email };
    }
    this.writeUser(current);
    return current;
  }

  logout() {
    this.writeUser(null);
  }

  get currentUser(): User | null {
    return this.userSubject.value;
  }
}
