"use client";

// Client auth context: Firebase Auth (Google) + the profiles/{uid} claim
// pointer (Rewrite-architecture-plan.md §4 — `profiles` is account -> student
// link + claim state). `isAdmin` here is for UI gating ONLY (show/hide the
// admin nav, show/hide approve buttons) — the real authorization boundary is
// firestore.rules' isAdmin() and lib/auth/require-admin.server.ts, which the
// client can never bypass by lying about this value.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut, type User } from "firebase/auth";
import { doc, onSnapshot, getDoc, setDoc } from "firebase/firestore";
import { auth, db, googleProvider } from "@/lib/firebase/client";
import type { Profile } from "@/lib/schema";

interface AuthState {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  // undefined = not yet resolved for the current user; null = resolved, no
  // profile doc; object = loaded. Distinguishing "not yet" from "doesn't
  // exist" is what lets `loading` below be derived instead of a second
  // setState call in the effect body (react-hooks/set-state-in-effect —
  // the same rule YearbookClient.tsx's scopeKey comment works around).
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [authResolved, setAuthResolved] = useState(false);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthResolved(true);
    });
  }, []);

  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, "profiles", user.uid), (snap) => {
      setProfile(snap.exists() ? (snap.data() as Profile) : null);
    });
    return () => {
      unsub();
      // Only the cleanup resets this — never a synchronous setState in the
      // effect body — so signing out (or switching users) clears the
      // previous user's profile without a self-triggered re-render loop.
      setProfile(undefined);
    };
  }, [user]);

  const signIn = async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    const ref = doc(db, "profiles", cred.user.uid);
    const existing = await getDoc(ref);
    // Only ever CREATE here, never merge into an existing doc — the create
    // rule requires a full fresh document (isAdmin defaulted false); an
    // update is restricted to onlyChanges(['studentId','updatedAt']) and
    // would reject a write that also touches uid/createdAt.
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: cred.user.uid,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  };

  const signOut = () => firebaseSignOut(auth);

  const value: AuthState = {
    user,
    profile: profile ?? null,
    loading: !authResolved || (!!user && profile === undefined),
    isAdmin: profile?.isAdmin === true,
    signIn,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
