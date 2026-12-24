import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { UserProfile } from '../types';
import { UserRole } from '../lib/permissions';
import { getOrCreateUser, DbUser } from '../db/users';
import { seedDemoDataForUser } from '../db/seed';
import { db, COLLECTIONS, getNextSequenceId } from '../db/index';
import {
  getPersonaByEmail,
  getPersonaByRole,
  INITIAL_SYSTEM_PERSONAS,
} from '../db/systemPersonas';
import {
  UserSessionData,
  SESSION_CONFIG,
  createSessionData,
  saveSessionToStorage,
  getStoredSession,
  isValidSession,
  touchActiveSession,
  lockActiveSession,
  unlockActiveSession,
  elevateSuperAdminSession,
  dropSuperAdminElevation,
  terminateActiveSession,
  getRememberedCredentials,
  setRememberedCredentials,
  getSuperAdminBruteForceStatus,
  recordFailedSuperAdminAttempt,
  resetSuperAdminAttempts,
  recordSecurityAuditLog,
  verifySuperAdminMasterCredential,
  hasConfiguredSuperAdminCredential,
  unlockSessionWithVerifiedAuth,
  SUPER_ADMIN_EMAIL,
  purgeLegacyAndUnprotectedStorage,
} from '../lib/sessionSecurity';

// Kept for backward compatibility with components importing KNOWN_DEFAULT_ACCOUNTS or DEMO_RBAC_PERSONAS
export const KNOWN_DEFAULT_ACCOUNTS: Record<string, {
  name: string;
  role: UserRole;
  photoURL?: string;
}> = INITIAL_SYSTEM_PERSONAS.reduce((acc, p) => {
  acc[p.email] = {
    name: p.displayName,
    role: p.role,
    photoURL: p.photoURL,
  };
  return acc;
}, {} as Record<string, { name: string; role: UserRole; photoURL?: string }>);

export const DEMO_RBAC_PERSONAS: Record<UserRole, {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  title: string;
  subtitle: string;
}> = INITIAL_SYSTEM_PERSONAS.reduce((acc, p) => {
  acc[p.role] = {
    uid: p.uid,
    email: p.email,
    displayName: p.displayName,
    photoURL: p.photoURL,
    role: p.role,
    title: p.title,
    subtitle: p.subtitle,
  };
  return acc;
}, {} as Record<UserRole, any>);

interface AuthContextType {
  user: User | { uid: string; email: string | null; displayName: string | null; photoURL: string | null; role?: UserRole } | null;
  profile: UserProfile | null;
  token: string | null;
  session: UserSessionData | null;
  isSessionLocked: boolean;
  isSuperAdminElevated: boolean;
  loading: boolean;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  signUpWithEmail: (email: string, pass: string, name: string, role?: UserRole, rememberMe?: boolean) => Promise<void>;
  signInWithEmail: (email: string, pass: string, rememberMe?: boolean) => Promise<void>;
  signInDemoAccountant: () => Promise<void>;
  signInDemoRole: (role: UserRole) => Promise<void>;
  signInSuperAdmin: (masterPinOrPassword?: string, rememberMe?: boolean) => Promise<void>;
  signInSuperAdminWithGoogle: (rememberMe?: boolean) => Promise<void>;
  signInAsUser: (targetUser: { uid: string; email: string; displayName?: string | null; avatarUrl?: string | null; role?: UserRole }) => Promise<void>;
  logout: () => Promise<void>;
  lockSession: () => void;
  unlockSession: (pinOrPassword: string) => Promise<boolean>;
  elevateSuperAdmin: (securityPin: string) => Promise<{ success: boolean; error?: string }>;
  dropSuperAdminElevation: () => Promise<void>;
  getToken: () => Promise<string | null>;
  refreshProfile: () => Promise<void>;
  refreshSession: () => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [session, setSession] = useState<UserSessionData | null>(null);
  const [isSessionLocked, setIsSessionLocked] = useState(false);
  const [isSuperAdminElevated, setIsSuperAdminElevated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isAuthenticatingRef = useRef(false);

  const fetchProfile = async (idToken?: string) => {
    try {
      let uid = 'admin-kuldeep-nawar';
      let email = 'nawarkuldeep@gmail.com';
      let displayName: string | null = 'Kuldeep Siraswar (Admin)';
      let photoURL: string | null = 'https://api.dicebear.com/7.x/initials/svg?seed=Kuldeep';
      let initialRole: UserRole | undefined = undefined;

      if (idToken && idToken.startsWith('dev-token-')) {
        try {
          const raw = decodeURIComponent(escape(atob(idToken.replace('dev-token-', ''))));
          const parsed = JSON.parse(raw);
          uid = parsed.uid || uid;
          email = parsed.email || email;
          displayName = parsed.displayName || displayName;
          photoURL = parsed.photoURL || photoURL;
          initialRole = parsed.role;
        } catch (e) {
          // ignore
        }
      } else if (auth.currentUser) {
        uid = auth.currentUser.uid;
        email = auth.currentUser.email || `${uid}@gstuser.local`;
        displayName = auth.currentUser.displayName || null;
        photoURL = auth.currentUser.photoURL || null;
      } else if (user) {
        uid = user.uid || uid;
        email = user.email || email;
        displayName = user.displayName || null;
        photoURL = user.photoURL || null;
        initialRole = (user as any)?.role;
      }

      if (email.toLowerCase().trim() === 'nawarkuldeep@gmail.com') {
        initialRole = 'super_admin';
      }

      const dbUser = await getOrCreateUser(uid, email, displayName, photoURL, initialRole);
      await seedDemoDataForUser(dbUser);
      setProfile(dbUser);
      setUser((prev: any) =>
        prev ? { ...prev, role: dbUser.role, displayName: dbUser.displayName || prev.displayName } : dbUser
      );
    } catch (err) {
      console.error('Failed to load user profile directly from Cloud Firestore:', err);
    }
  };

  const syncActiveSessionState = () => {
    const active = getStoredSession();
    if (active && isValidSession(active)) {
      setSession(active);
      setIsSessionLocked(active.status === 'locked');
      const bf = getSuperAdminBruteForceStatus();
      setIsSuperAdminElevated(bf.isElevated);
    } else {
      setSession(null);
      setIsSessionLocked(false);
      setIsSuperAdminElevated(false);
    }
  };

  useEffect(() => {
    // Proactively purge any plaintext or legacy unprotected session artifacts
    purgeLegacyAndUnprotectedStorage();

    // Initial sync of stored session from protected vault
    const currentSession = getStoredSession();
    if (currentSession && isValidSession(currentSession)) {
      setSession(currentSession);
      setIsSessionLocked(currentSession.status === 'locked');
      setUser(currentSession);
      const devToken = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(currentSession))))}`;
      setToken(devToken);
      fetchProfile(devToken).finally(() => setLoading(false));
    } else {
      setLoading(false);
    }

    // Unhandled promise interception for browser popup dismissal in sandboxed iframe
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reasonMsg = event?.reason?.message || String(event?.reason || '');
      const reasonCode = event?.reason?.code || '';
      if (
        reasonMsg.includes('Pending promise was never set') ||
        reasonMsg.includes('INTERNAL ASSERTION FAILED') ||
        reasonCode === 'auth/popup-closed-by-user' ||
        reasonMsg.includes('popup-closed-by-user')
      ) {
        event.preventDefault();
        console.info('Intercepted Firebase Auth popup dismissal/assertion in iframe preview.');
        setError('Sign-in popup was closed or restricted by the browser preview. Please retry or click Instant Workspace Access below.');
      }
    };
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    // Firebase Auth State Listener
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        const rememberStatus = getRememberedCredentials().isEnabled;
        const newSession = createSessionData(
          {
            uid: currentUser.uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName,
            photoURL: currentUser.photoURL,
          },
          rememberStatus
        );
        saveSessionToStorage(newSession, rememberStatus);
        setSession(newSession);
        setUser(currentUser);
        try {
          const idToken = await currentUser.getIdToken();
          setToken(idToken);
          await fetchProfile(idToken);
        } catch (err) {
          console.error('Failed to get token:', err);
        }
      } else if (!getStoredSession()) {
        setUser(null);
        setToken(null);
        setProfile(null);
        setSession(null);
      }
      setLoading(false);
    });

    // Session activity listener (user interaction heartbeat)
    let lastTouch = Date.now();
    const handleUserActivity = () => {
      const now = Date.now();
      if (now - lastTouch > 60 * 1000) { // Throttle to max once per minute
        lastTouch = now;
        const updated = touchActiveSession();
        if (updated) {
          setSession(updated);
          setIsSessionLocked(updated.status === 'locked');
          const bf = getSuperAdminBruteForceStatus();
          setIsSuperAdminElevated(bf.isElevated);
        }
      }
    };

    window.addEventListener('mousemove', handleUserActivity, { passive: true });
    window.addEventListener('keydown', handleUserActivity, { passive: true });
    window.addEventListener('click', handleUserActivity, { passive: true });

    // Periodic session heartbeat & expiry checker (every 10s)
    const intervalId = setInterval(() => {
      syncActiveSessionState();
    }, 10000);

    const handleSessionUpdated = (e: any) => {
      if (e?.detail) {
        setSession(e.detail);
        setIsSessionLocked(e.detail.status === 'locked');
        const bf = getSuperAdminBruteForceStatus();
        setIsSuperAdminElevated(bf.isElevated);
      }
    };

    const handleSessionTerminated = () => {
      setUser(null);
      setToken(null);
      setProfile(null);
      setSession(null);
      setIsSessionLocked(false);
      setIsSuperAdminElevated(false);
    };

    window.addEventListener('session_updated', handleSessionUpdated);
    window.addEventListener('session_terminated', handleSessionTerminated);

    return () => {
      unsubscribe();
      clearInterval(intervalId);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      window.removeEventListener('mousemove', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('click', handleUserActivity);
      window.removeEventListener('session_updated', handleSessionUpdated);
      window.removeEventListener('session_terminated', handleSessionTerminated);
    };
  }, []);

  const signInWithGoogle = async () => {
    if (isAuthenticatingRef.current) return;
    isAuthenticatingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await result.user.getIdToken();
      const rememberStatus = getRememberedCredentials().isEnabled;
      const newSession = createSessionData(
        {
          uid: result.user.uid,
          email: result.user.email || '',
          displayName: result.user.displayName,
          photoURL: result.user.photoURL,
        },
        rememberStatus
      );
      saveSessionToStorage(newSession, rememberStatus);
      setSession(newSession);
      setUser(result.user);
      setToken(idToken);
      await fetchProfile(idToken);
      await recordSecurityAuditLog('USER_LOGIN_GOOGLE', `User signed in with Google (${result.user.email})`);
    } catch (err: any) {
      console.warn('Firebase popup sign in info:', err);
      if (
        err?.code === 'auth/popup-closed-by-user' ||
        err?.message?.includes('popup-closed-by-user')
      ) {
        setError('Google Sign-In popup was closed before completion. You can retry or use Instant Workspace Access.');
      } else if (err?.message?.includes('INTERNAL ASSERTION FAILED')) {
        setError('Browser popup restriction detected in container preview. Use Instant Workspace Access below.');
      } else {
        setError(err?.message || 'Authentication error. You can use Instant Workspace Access.');
      }
    } finally {
      setLoading(false);
      isAuthenticatingRef.current = false;
    }
  };

  const signUpWithEmail = async (
    email: string,
    pass: string,
    name: string,
    role?: UserRole,
    rememberMe = true
  ) => {
    setLoading(true);
    setError(null);
    const trimmedEmail = email.toLowerCase().trim();
    const trimmedPass = pass.trim();
    const trimmedName = name.trim();

    if (trimmedEmail === SUPER_ADMIN_EMAIL) {
      const reservedMsg = 'This administrator email is reserved and cannot be registered through self-signup. Please use Super Admin Sign In.';
      setError(reservedMsg);
      setLoading(false);
      throw new Error(reservedMsg);
    }

    const targetRole: UserRole = role === 'super_admin' ? 'accountant' : (role || 'accountant');

    try {
      let fbUser: any = null;
      try {
        const result = await createUserWithEmailAndPassword(auth, trimmedEmail, trimmedPass);
        if (result.user) {
          fbUser = result.user;
          await updateProfile(result.user, { displayName: trimmedName });
        }
      } catch (fbErr: any) {
        console.warn('Firebase createUser fallback:', fbErr?.code || fbErr?.message);
      }

      const uid = fbUser?.uid || `user-${Date.now()}`;
      const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(trimmedName || 'User')}`;

      // Check if user document already exists in Firestore
      const usersRef = db.collection(COLLECTIONS.USERS);
      const snap = await usersRef.where('email', '==', trimmedEmail).limit(1).get();

      let dbUser: DbUser;
      if (!snap.empty) {
        const doc = snap.docs[0];
        const existingData = doc.data() as DbUser;
        const updated = {
          ...existingData,
          displayName: trimmedName || existingData.displayName,
          password: trimmedPass,
          role: targetRole,
        };
        await doc.ref.update(updated);
        dbUser = updated;
      } else {
        const nextId = await getNextSequenceId('user_id');
        dbUser = {
          id: nextId,
          uid,
          email: trimmedEmail,
          displayName: trimmedName || trimmedEmail.split('@')[0],
          avatarUrl,
          role: targetRole,
          password: trimmedPass,
          createdAt: new Date().toISOString(),
        };
        await usersRef.doc(String(nextId)).set(dbUser);
      }

      const newSession = createSessionData(
        {
          uid: dbUser.uid,
          userId: dbUser.id,
          email: dbUser.email,
          displayName: dbUser.displayName,
          photoURL: dbUser.avatarUrl,
          role: dbUser.role,
        },
        rememberMe
      );

      saveSessionToStorage(newSession, rememberMe);
      setRememberedCredentials(trimmedEmail, rememberMe);

      setSession(newSession);
      setUser(newSession);
      const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
      setToken(devTokenString);
      await seedDemoDataForUser(dbUser);
      setProfile(dbUser);

      await recordSecurityAuditLog(
        'USER_REGISTERED',
        `New workspace account registered for ${trimmedEmail} with role: ${targetRole}`
      );
    } catch (err: any) {
      console.error('Registration error:', err);
      setError(err?.message || 'Failed to create user account. Please try again.');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const establishSuperAdminSession = async (rememberMe: boolean, authMethodLabel: string) => {
    const targetEmail = SUPER_ADMIN_EMAIL;
    const formattedName = 'Kuldeep Siraswar (Super Admin)';
    const cloudPersona = await getPersonaByEmail(targetEmail);
    const userRecord = await getOrCreateUser(
      cloudPersona?.uid || auth.currentUser?.uid || 'admin-kuldeep-nawar',
      targetEmail,
      formattedName,
      auth.currentUser?.photoURL || cloudPersona?.photoURL || 'https://api.dicebear.com/7.x/initials/svg?seed=Kuldeep',
      'super_admin'
    );

    const newSession = createSessionData(
      {
        uid: auth.currentUser?.uid || userRecord.uid,
        userId: userRecord.id,
        email: targetEmail,
        displayName: formattedName,
        photoURL: auth.currentUser?.photoURL || userRecord.avatarUrl || 'https://api.dicebear.com/7.x/initials/svg?seed=Kuldeep',
        role: 'super_admin',
      },
      rememberMe,
      true // Elevate privileges immediately after verified auth
    );

    saveSessionToStorage(newSession, rememberMe);
    setRememberedCredentials(targetEmail, rememberMe);

    setSession(newSession);
    setUser(newSession);
    setIsSuperAdminElevated(true);

    const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
    setToken(devTokenString);
    await fetchProfile(devTokenString);

    try {
      localStorage.setItem('last_active_tab', 'super_admin');
    } catch {}

    await recordSecurityAuditLog(
      'SUPER_ADMIN_AUTHENTICATED',
      `Super Admin authenticated securely via ${authMethodLabel}.`,
      'info'
    );
  };

  /**
   * Super Admin Authentication via Firebase Google Sign-In
   * Verifies the signed-in Google account email strictly matches SUPER_ADMIN_EMAIL.
   */
  const signInSuperAdminWithGoogle = async (rememberMe = true) => {
    if (isAuthenticatingRef.current) return;
    isAuthenticatingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const signedEmail = (result.user.email || '').toLowerCase().trim();
      if (signedEmail !== SUPER_ADMIN_EMAIL) {
        await signOut(auth).catch(() => {});
        const denyMsg = `Access denied. Only ${SUPER_ADMIN_EMAIL} is authorized for Super Admin access.`;
        await recordSecurityAuditLog(
          'SUPER_ADMIN_GOOGLE_DENIED',
          `Unauthorized Google account attempted Super Admin access: ${signedEmail || 'unknown'}`,
          'critical'
        );
        setError(denyMsg);
        throw new Error(denyMsg);
      }

      resetSuperAdminAttempts();
      await establishSuperAdminSession(rememberMe, 'Firebase Google Auth');
    } catch (err: any) {
      let msg = err?.message || 'Google authentication failed for Super Admin.';
      if (err?.code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        msg = 'Google Sign-In popup was closed before completion.';
      } else if (msg.includes('INTERNAL ASSERTION FAILED')) {
        msg = 'Browser popup restriction detected. Use your saved custom Super Admin password instead.';
      }
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
      isAuthenticatingRef.current = false;
    }
  };

  /**
   * Secure Super Admin Authentication Gate
   * Strictly validates against either a verified Firebase Auth session OR the saved custom password hash.
   * All hardcoded default fallback passwords have been removed.
   */
  const signInSuperAdmin = async (masterPinOrPassword?: string, rememberMe = true) => {
    setLoading(true);
    setError(null);

    // 1. Check brute force security lockout
    const bfStatus = getSuperAdminBruteForceStatus();
    if (bfStatus.isBruteForceLocked) {
      const lockMsg = `Super Admin access temporarily locked due to repeated attempts. Cooldown: ${bfStatus.lockoutRemainingSeconds}s.`;
      setError(lockMsg);
      setLoading(false);
      throw new Error(lockMsg);
    }

    const providedPin = (masterPinOrPassword || '').trim();
    // Only trust real Firebase Auth identity when no password is supplied
    const isVerifiedFirebaseSuperAdmin =
      (auth.currentUser?.email || '').toLowerCase().trim() === SUPER_ADMIN_EMAIL;

    let isAuthorized = false;
    let authMethodLabel = 'Custom Password';

    if (providedPin) {
      isAuthorized = await verifySuperAdminMasterCredential(providedPin);
      if (!isAuthorized) {
        const hasCustom = await hasConfiguredSuperAdminCredential();
        if (!hasCustom) {
          const setupMsg = 'No custom Super Admin password is set yet. Please complete first-time setup or sign in with Google.';
          setError(setupMsg);
          setLoading(false);
          throw new Error(setupMsg);
        }
      }
    } else if (isVerifiedFirebaseSuperAdmin) {
      isAuthorized = true;
      authMethodLabel = 'Firebase Auth Session';
    } else {
      const missingMsg = 'Please enter your saved Super Admin password or sign in with Google.';
      setError(missingMsg);
      setLoading(false);
      throw new Error(missingMsg);
    }

    if (!isAuthorized) {
      const nextBf = recordFailedSuperAdminAttempt();
      await recordSecurityAuditLog(
        'SUPER_ADMIN_AUTH_FAILED',
        `Invalid Super Admin credentials attempt (${nextBf.failedAttempts}/${SESSION_CONFIG.MAX_SUPER_ADMIN_ATTEMPTS})`,
        'critical'
      );
      const failMsg = nextBf.isBruteForceLocked
        ? `Too many failed attempts. Super Admin locked for ${SESSION_CONFIG.SUPER_ADMIN_LOCKOUT_SECONDS} seconds.`
        : `Invalid Super Admin password. Attempts remaining: ${SESSION_CONFIG.MAX_SUPER_ADMIN_ATTEMPTS - nextBf.failedAttempts}`;
      setError(failMsg);
      setLoading(false);
      throw new Error(failMsg);
    }

    // Successful credentials verification -> reset attempts
    resetSuperAdminAttempts();

    try {
      await establishSuperAdminSession(rememberMe, authMethodLabel);
    } catch (err: any) {
      console.error('Super Admin sign in error:', err);
      const msg = err?.message || 'Failed to authenticate Super Admin.';
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const signInWithEmail = async (email: string, pass: string, rememberMe = true) => {
    setLoading(true);
    setError(null);
    const trimmedEmail = email.toLowerCase().trim();
    const trimmedPass = pass.trim();

    if (trimmedEmail === SUPER_ADMIN_EMAIL) {
      // First attempt Firebase Auth email/password verification if configured
      try {
        const result = await signInWithEmailAndPassword(auth, trimmedEmail, pass);
        if (result?.user && (result.user.email || '').toLowerCase().trim() === SUPER_ADMIN_EMAIL) {
          resetSuperAdminAttempts();
          await establishSuperAdminSession(rememberMe, 'Firebase Email/Password Auth');
          setLoading(false);
          return;
        }
      } catch {
        // Fall through to strict saved custom password hash check (no default presets)
      }
      return signInSuperAdmin(trimmedPass, rememberMe);
    }

    // 1. Try Firebase Auth
    let firebaseSuccess = false;
    try {
      const result = await signInWithEmailAndPassword(auth, trimmedEmail, pass);
      if (result?.user) {
        const idToken = await result.user.getIdToken();
        const newSession = createSessionData(
          {
            uid: result.user.uid,
            email: result.user.email || trimmedEmail,
            displayName: result.user.displayName,
            photoURL: result.user.photoURL,
          },
          rememberMe
        );
        saveSessionToStorage(newSession, rememberMe);
        setRememberedCredentials(trimmedEmail, rememberMe);
        setSession(newSession);
        setUser(result.user);
        setToken(idToken);
        await fetchProfile(idToken);
        await recordSecurityAuditLog('USER_LOGIN_EMAIL_FIREBASE', `Authenticated ${trimmedEmail}`);
        firebaseSuccess = true;
        return;
      }
    } catch (firebaseErr: any) {
      console.warn('Firebase direct email sign-in fallback:', firebaseErr?.code || firebaseErr?.message);
    }

    if (firebaseSuccess) {
      setLoading(false);
      return;
    }

    // 2. Validate against Cloud-backed System Personas
    try {
      const cloudPersona = await getPersonaByEmail(trimmedEmail);
      if (cloudPersona) {
        const userRecord = await getOrCreateUser(
          cloudPersona.uid || `user-${trimmedEmail.replace(/[^a-zA-Z0-9]/g, '-')}`,
          trimmedEmail,
          cloudPersona.displayName,
          cloudPersona.photoURL,
          cloudPersona.role
        );

        // If a password has been set on this cloud record, verify it matches
        if (userRecord.password && userRecord.password.trim() !== trimmedPass && userRecord.password !== pass) {
          const errMsg = 'Invalid password for this account. Please verify and try again.';
          setError(errMsg);
          throw new Error(errMsg);
        }

        const newSession = createSessionData(
          {
            uid: userRecord.uid || cloudPersona.uid,
            userId: userRecord.id,
            email: userRecord.email,
            displayName: userRecord.displayName || cloudPersona.displayName,
            photoURL: userRecord.avatarUrl || cloudPersona.photoURL,
            role: userRecord.role || cloudPersona.role,
          },
          rememberMe
        );

        saveSessionToStorage(newSession, rememberMe);
        setRememberedCredentials(trimmedEmail, rememberMe);

        setSession(newSession);
        setUser(newSession);
        const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
        setToken(devTokenString);
        await fetchProfile(devTokenString);
        await recordSecurityAuditLog('USER_LOGIN_PERSONA', `Authenticated persona ${trimmedEmail}`);
        return;
      }

      // 3. Check Team Members in Firestore Database
      const usersRef = db.collection(COLLECTIONS.USERS);
      const snap = await usersRef.where('email', '==', trimmedEmail).limit(1).get();
      
      let matchedUserData: DbUser | null = null;
      let matchedDocRef: any = null;

      if (!snap.empty) {
        matchedDocRef = snap.docs[0].ref;
        matchedUserData = snap.docs[0].data() as DbUser;
      } else {
        const allUsersSnap = await usersRef.get();
        const found = allUsersSnap.docs.find((d) => (d.data()?.email || '').toLowerCase().trim() === trimmedEmail);
        if (found) {
          matchedDocRef = found.ref;
          matchedUserData = found.data() as DbUser;
        }
      }

      if (matchedUserData) {
        const userRole = matchedUserData.role || 'accountant';
        if (matchedUserData.password) {
          if (matchedUserData.password.trim() === trimmedPass || matchedUserData.password === pass) {
            const newSession = createSessionData(
              {
                uid: matchedUserData.uid || `user-${matchedUserData.id}`,
                userId: matchedUserData.id,
                email: matchedUserData.email,
                displayName: matchedUserData.displayName || matchedUserData.email.split('@')[0],
                photoURL: matchedUserData.avatarUrl,
                role: userRole as UserRole,
              },
              rememberMe
            );

            saveSessionToStorage(newSession, rememberMe);
            setRememberedCredentials(trimmedEmail, rememberMe);

            setSession(newSession);
            setUser(newSession);
            const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
            setToken(devTokenString);
            await fetchProfile(devTokenString);
            await recordSecurityAuditLog('USER_LOGIN_MEMBER', `Authenticated member ${trimmedEmail}`);
            return;
          } else {
            const errMsg = 'Invalid password for this account. Please verify and try again.';
            setError(errMsg);
            throw new Error(errMsg);
          }
        } else {
          if (matchedDocRef?.update) {
            await matchedDocRef.update({ password: trimmedPass, role: userRole });
          }
          const newSession = createSessionData(
            {
              uid: matchedUserData.uid || `user-${matchedUserData.id}`,
              userId: matchedUserData.id,
              email: matchedUserData.email,
              displayName: matchedUserData.displayName || matchedUserData.email.split('@')[0],
              photoURL: matchedUserData.avatarUrl,
              role: userRole as UserRole,
            },
            rememberMe
          );

          saveSessionToStorage(newSession, rememberMe);
          setRememberedCredentials(trimmedEmail, rememberMe);

          setSession(newSession);
          setUser(newSession);
          const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
          setToken(devTokenString);
          await fetchProfile(devTokenString);
          await recordSecurityAuditLog('USER_LOGIN_SETUP_PASS', `First login pass setup for ${trimmedEmail}`);
          return;
        }
      }

      // 4. Zero-friction automatic onboarding for corporate domain email
      if (trimmedEmail && trimmedEmail.includes('@')) {
        const assignedRole: UserRole = 'admin';
        const formattedName = trimmedEmail.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        const userRecord = await getOrCreateUser(
          `user-${trimmedEmail.replace(/[^a-zA-Z0-9]/g, '-')}`,
          trimmedEmail,
          formattedName,
          null,
          assignedRole
        );

        const newSession = createSessionData(
          {
            uid: userRecord.uid || `user-${userRecord.id}`,
            userId: userRecord.id,
            email: userRecord.email,
            displayName: userRecord.displayName || formattedName,
            photoURL: userRecord.avatarUrl,
            role: userRecord.role || assignedRole,
          },
          rememberMe
        );

        saveSessionToStorage(newSession, rememberMe);
        setRememberedCredentials(trimmedEmail, rememberMe);

        setSession(newSession);
        setUser(newSession);
        const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
        setToken(devTokenString);
        await fetchProfile(devTokenString);
        await recordSecurityAuditLog('USER_LOGIN_AUTO_PROVISION', `Auto-provisioned login for ${trimmedEmail}`);
        return;
      }

      const notFoundMsg = 'User account not found. Please create an account or verify your email.';
      setError(notFoundMsg);
      throw new Error(notFoundMsg);
    } catch (err: any) {
      console.error('Sign in error:', err);
      const displayError = err?.message || 'Authentication failed. Please check your credentials.';
      setError(displayError);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const signInDemoRole = async (role: UserRole) => {
    if (role === 'super_admin') {
      const denyMsg = 'Demo login is not permitted for Super Admin. Please use Super Admin Sign In.';
      setError(denyMsg);
      throw new Error(denyMsg);
    }
    setLoading(true);
    setError(null);
    try {
      const cloudPersona = await getPersonaByRole(role);
      const fallbackPersona = DEMO_RBAC_PERSONAS[role] || DEMO_RBAC_PERSONAS.accountant;
      const persona = cloudPersona || fallbackPersona;
      const newSession = createSessionData(
        {
          uid: persona.uid,
          email: persona.email,
          displayName: persona.displayName,
          photoURL: persona.photoURL,
          role: persona.role,
        },
        true,
        false
      );

      saveSessionToStorage(newSession, true);
      setSession(newSession);
      setUser(newSession);
      const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
      setToken(devTokenString);
      await fetchProfile(devTokenString);
    } catch (err: any) {
      console.error('Role sign in failed:', err);
      setError(`Failed to initialize ${role} demo workspace.`);
    } finally {
      setLoading(false);
    }
  };

  const signInDemoAccountant = async () => {
    await signInDemoRole('accountant');
  };

  const signInAsUser = async (targetUser: { uid: string; email: string; displayName?: string | null; avatarUrl?: string | null; role?: UserRole }) => {
    setLoading(true);
    setError(null);
    try {
      const newSession = createSessionData(
        {
          uid: targetUser.uid,
          email: targetUser.email,
          displayName: targetUser.displayName || targetUser.email.split('@')[0],
          photoURL: targetUser.avatarUrl || `https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80`,
          role: targetUser.role || 'accountant',
        },
        true
      );

      saveSessionToStorage(newSession, true);
      setSession(newSession);
      setUser(newSession);
      const devTokenString = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(newSession))))}`;
      setToken(devTokenString);
      await fetchProfile(devTokenString);
      await recordSecurityAuditLog('IMPERSONATE_USER', `Super Admin switched context to ${targetUser.email}`);
    } catch (err: any) {
      console.error('Sign in as user failed:', err);
      setError(`Failed to log in as ${targetUser.displayName || targetUser.email}.`);
    } finally {
      setLoading(false);
    }
  };

  const lockSession = () => {
    lockActiveSession();
    setIsSessionLocked(true);
    setSession((prev) => (prev ? { ...prev, status: 'locked' } : null));
    recordSecurityAuditLog('SESSION_LOCKED_MANUAL', 'User manually locked active session');
  };

  const unlockSession = async (pinOrPassword: string): Promise<boolean> => {
    // Allow unlocking a Super Admin locked session via already-verified Firebase Auth Google popup or strict password check
    const isSuper = session?.role === 'super_admin' || session?.email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL;
    if (!pinOrPassword.trim() && isSuper && (auth.currentUser?.email || '').toLowerCase().trim() === SUPER_ADMIN_EMAIL) {
      const ok = unlockSessionWithVerifiedAuth();
      if (ok) {
        setIsSessionLocked(false);
        syncActiveSessionState();
        recordSecurityAuditLog('SESSION_UNLOCKED', 'Super Admin unlocked session via verified Firebase Auth');
        return true;
      }
      return false;
    }
    const success = await unlockActiveSession(pinOrPassword);
    if (success) {
      setIsSessionLocked(false);
      syncActiveSessionState();
      recordSecurityAuditLog('SESSION_UNLOCKED', 'User unlocked session');
      return true;
    }
    return false;
  };

  const elevateSuperAdmin = async (securityPin: string) => {
    const res = await elevateSuperAdminSession(securityPin);
    if (res.success) {
      setIsSuperAdminElevated(true);
      syncActiveSessionState();
    }
    return res;
  };

  const dropSuperAdminElevationHandler = async () => {
    await dropSuperAdminElevation();
    setIsSuperAdminElevated(false);
    syncActiveSessionState();
  };

  const logout = async () => {
    await recordSecurityAuditLog('USER_LOGOUT', 'User signed out and terminated active session');
    terminateActiveSession();
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign out error:', err);
    }
    setUser(null);
    setToken(null);
    setProfile(null);
    setSession(null);
    setIsSessionLocked(false);
    setIsSuperAdminElevated(false);
  };

  const getToken = async (): Promise<string | null> => {
    if (token) return token;
    if (user && typeof user.getIdToken === 'function') {
      const freshToken = await user.getIdToken();
      setToken(freshToken);
      return freshToken;
    }
    const currentSession = getStoredSession();
    if (currentSession) {
      const devToken = `dev-token-${btoa(unescape(encodeURIComponent(JSON.stringify(currentSession))))}`;
      setToken(devToken);
      return devToken;
    }
    return null;
  };

  const refreshProfile = async () => {
    const t = await getToken();
    if (t) {
      await fetchProfile(t);
    }
  };

  const refreshSession = () => {
    syncActiveSessionState();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        token,
        session,
        isSessionLocked,
        isSuperAdminElevated,
        loading,
        error,
        signInWithGoogle,
        signUpWithEmail,
        signInWithEmail,
        signInDemoAccountant,
        signInDemoRole,
        signInSuperAdmin,
        signInSuperAdminWithGoogle,
        signInAsUser,
        logout,
        lockSession,
        unlockSession,
        elevateSuperAdmin,
        dropSuperAdminElevation: dropSuperAdminElevationHandler,
        getToken,
        refreshProfile,
        refreshSession,
        clearError: () => setError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
