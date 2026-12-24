// src/lib/sessionSecurity.ts
import CryptoJS from 'crypto-js';
import { UserRole } from './permissions';
import { db, COLLECTIONS, getNextSequenceId } from '../db/index';

export interface DeviceInfo {
  browser: string;
  os: string;
  platform: string;
  userAgent: string;
  isMobile: boolean;
}

export interface UserSessionData {
  sessionId: string;
  uid: string;
  userId?: number | string;
  email: string;
  displayName: string;
  photoURL: string | null;
  role: UserRole;
  rememberMe: boolean;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  isElevated: boolean; // Elevates Super Admin for destructive or high-risk governance
  elevationExpiresAt: string | null;
  device: DeviceInfo;
  ipHash: string;
  status: 'active' | 'locked' | 'expired' | 'revoked';
}

export interface SuperAdminSecurityStatus {
  isElevated: boolean;
  elevationRemainingSeconds: number;
  isBruteForceLocked: boolean;
  lockoutRemainingSeconds: number;
  failedAttempts: number;
}

const STORAGE_KEYS = {
  SECURE_VAULT: 'apex_sec_vault_v2',
  DEVICE_SALT: '_apex_sec_dsk_v2',
  REMEMBERED_EMAIL: 'apex_remembered_email',
  REMEMBER_ME_ENABLED: 'apex_remember_me_enabled',
  SUPER_ADMIN_RATE_RECORD: 'apex_sa_rate_v2',
  // Legacy plaintext keys to proactively purge:
  LEGACY_SESSION: 'apex_active_session',
  LEGACY_DEV_TOKEN: 'apex_gst_dev_token',
  LEGACY_DEV_USER: 'apex_gst_dev_user',
  LEGACY_SUPER_ADMIN_ATTEMPTS: 'apex_sa_failed_attempts',
  LEGACY_SUPER_ADMIN_LOCK_UNTIL: 'apex_sa_lock_until',
};

// In-memory active session cache (isolated from web storage inspections)
let inMemoryActiveSession: UserSessionData | null = null;

// Expiry configurations
export const SESSION_CONFIG = {
  REMEMBER_ME_DAYS: 30, // 30 days when Remember Me is enabled
  TRANSIENT_HOURS: 8, // 8 hours when Remember Me is false
  IDLE_TIMEOUT_MINUTES: 60, // 60 minutes of inactivity warning / lock
  SUPER_ADMIN_ELEVATION_MINUTES: 30, // 30 minutes elevated access window
  MAX_SUPER_ADMIN_ATTEMPTS: 3, // 3 failed attempts trigger security cooldown
  SUPER_ADMIN_LOCKOUT_SECONDS: 60, // 60 seconds rate-limit cooldown
};

/**
 * Proactively purge all legacy plaintext and unprotected session tokens from Web Storage
 */
export function purgeLegacyAndUnprotectedStorage() {
  if (typeof window === 'undefined') return;
  try {
    // Proactively scrub any persistent session envelopes or plaintext credentials from localStorage
    localStorage.removeItem(STORAGE_KEYS.SECURE_VAULT);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_SESSION);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_DEV_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_DEV_USER);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_SUPER_ADMIN_ATTEMPTS);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_SUPER_ADMIN_LOCK_UNTIL);
    localStorage.removeItem('token');
    localStorage.removeItem('auth_token');
    localStorage.removeItem('session');
    localStorage.removeItem('user');
    localStorage.removeItem('auth_user');
    localStorage.removeItem('platform_invoice_pan');
    localStorage.removeItem('platform_invoice_sac');
    localStorage.removeItem('platform_invoice_address');
    localStorage.removeItem('platform_invoice_bank');
    localStorage.removeItem('apex_sec_vault');

    // Scrub transient session keys from sessionStorage
    sessionStorage.removeItem(STORAGE_KEYS.LEGACY_SESSION);
    sessionStorage.removeItem('apex_active_session');
    sessionStorage.removeItem('apex_gst_dev_user');
    sessionStorage.removeItem('apex_gst_dev_token');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('auth_token');
    sessionStorage.removeItem('session');
  } catch {}
}

/**
 * Derives a device-and-origin-bound cryptographic key for authenticated storage encryption
 */
function getDeviceBoundStorageKey(): string {
  if (typeof window === 'undefined') return 'server_isolated_secret_key_2026';

  let salt = '';
  try {
    salt = localStorage.getItem(STORAGE_KEYS.DEVICE_SALT) || '';
    if (!salt) {
      const array = new Uint8Array(24);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(array);
        salt = Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
      } else {
        salt = Math.random().toString(36).substring(2) + Date.now().toString(36);
      }
      localStorage.setItem(STORAGE_KEYS.DEVICE_SALT, salt);
    }
  } catch {
    salt = 'fallback_secure_salt_node';
  }

  const origin = (typeof window !== 'undefined' && window.location?.origin) || 'apex_app';
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || 'apex_agent';
  const screenSpec = typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : 'std';
  const seed = `${origin}::${salt}::${ua}::${screenSpec}::apex_secure_vault_salt_2026`;

  return CryptoJS.SHA256(seed).toString(CryptoJS.enc.Hex);
}

interface EncryptedSessionEnvelope {
  v: 2;
  alg: 'AES-256-CBC+HMAC-SHA256';
  ct: string;
  mac: string;
  exp: string;
  fp: string;
}

/**
 * Seals session state into a tamper-evident, AES-encrypted, and HMAC-authenticated envelope
 * Invariant: Privileged elevation is strictly ephemeral in memory and NEVER persisted into web storage
 */
function sealSessionData(session: UserSessionData): string {
  const storageSanitizedSession: UserSessionData = {
    ...session,
    isElevated: false,
    elevationExpiresAt: null,
  };
  const masterKey = getDeviceBoundStorageKey();
  const sessionJson = JSON.stringify(storageSanitizedSession);
  const ciphertext = CryptoJS.AES.encrypt(sessionJson, masterKey).toString();
  const exp = session.expiresAt;
  const fp = session.ipHash || generateIpFingerprint();
  const macPayload = `v2:${ciphertext}:${exp}:${fp}`;
  const mac = CryptoJS.HmacSHA256(macPayload, masterKey).toString(CryptoJS.enc.Hex);

  const envelope: EncryptedSessionEnvelope = {
    v: 2,
    alg: 'AES-256-CBC+HMAC-SHA256',
    ct: ciphertext,
    mac,
    exp,
    fp,
  };

  return JSON.stringify(envelope);
}

/**
 * Unseals, authenticates, and validates session state from an encrypted envelope
 */
function unsealSessionData(rawEnvelope: string): UserSessionData | null {
  try {
    const parsed = JSON.parse(rawEnvelope) as EncryptedSessionEnvelope;
    if (!parsed || parsed.v !== 2 || !parsed.ct || !parsed.mac) {
      return null;
    }

    const masterKey = getDeviceBoundStorageKey();
    const macPayload = `v2:${parsed.ct}:${parsed.exp}:${parsed.fp}`;
    const expectedMac = CryptoJS.HmacSHA256(macPayload, masterKey).toString(CryptoJS.enc.Hex);

    // Cryptographic MAC integrity check - reject if tampered!
    if (parsed.mac !== expectedMac) {
      console.warn('SECURITY ALERT: Cryptographic MAC mismatch in web storage. Session tampering detected.');
      purgeLegacyAndUnprotectedStorage();
      return null;
    }

    // Check expiration before decryption
    if (parsed.exp && Date.now() > new Date(parsed.exp).getTime()) {
      return null;
    }

    // Decrypt ciphertext
    const decryptedBytes = CryptoJS.AES.decrypt(parsed.ct, masterKey);
    const decryptedJson = decryptedBytes.toString(CryptoJS.enc.Utf8);
    if (!decryptedJson) {
      console.warn('SECURITY ALERT: Decryption of protected session failed.');
      return null;
    }

    const session = JSON.parse(decryptedJson) as UserSessionData;

    // Hardened Invariant: Web storage sessions must NEVER restore an elevated state
    session.isElevated = false;
    session.elevationExpiresAt = null;

    // RBAC & Identity Invariant Validation:
    // Prevent client-side privilege escalation to super_admin
    if (session.role === 'super_admin' && session.email.toLowerCase().trim() !== 'nawarkuldeep@gmail.com') {
      console.warn('SECURITY ALERT: Unauthorized super_admin elevation detected in session state. Demoting.');
      session.role = 'accountant';
      session.isElevated = false;
    }

    if (isValidSession(session)) {
      return session;
    }
  } catch (err) {
    console.warn('Failed to unseal protected session:', err);
  }
  return null;
}

export const SUPER_ADMIN_EMAIL = 'nawarkuldeep@gmail.com';

export const MIN_SUPER_ADMIN_PASSWORD_LENGTH = 8;

/**
 * Constant-time string comparison to reduce timing leaks on hash checks
 */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Computes SHA-256 hex digest using Web Crypto with CryptoJS fallback
 */
export async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return CryptoJS.SHA256(text).toString(CryptoJS.enc.Hex);
}

/**
 * Generates a salted SHA-256 password hash formatted as `sha256$<saltHex>$<digestHex>`
 */
async function hashPasswordWithSalt(password: string): Promise<string> {
  let saltHex = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    saltHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    saltHex = CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Hex);
  }
  const digest = await computeSha256Hex(`${saltHex}:${password}`);
  return `sha256$${saltHex}$${digest}`;
}

/**
 * Verifies a candidate password against either a salted hash (`sha256$<salt>$<digest>`)
 * or a legacy unsalted SHA-256 hex digest stored previously in Firestore.
 */
async function verifyPasswordAgainstHash(candidate: string, storedHash: string): Promise<boolean> {
  if (!candidate || !storedHash) return false;
  if (storedHash.startsWith('sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || !parts[1] || !parts[2]) return false;
    const expected = await computeSha256Hex(`${parts[1]}:${candidate}`);
    return constantTimeEqual(expected, parts[2]);
  }
  // Legacy unsalted SHA-256 hex compatibility for previously saved custom passwords
  const legacyDigest = await computeSha256Hex(candidate);
  return constantTimeEqual(legacyDigest, storedHash);
}

/**
 * Checks whether a custom Super Admin credential has already been configured in Firestore.
 */
export async function hasConfiguredSuperAdminCredential(): Promise<boolean> {
  try {
    const settingsDoc = await db.collection(COLLECTIONS.PLATFORM_SETTINGS).doc('global_config').get();
    if (settingsDoc.exists && settingsDoc.data()?.superAdminCredentialHash) {
      return true;
    }

    const usersSnap = await db
      .collection(COLLECTIONS.USERS)
      .where('email', '==', SUPER_ADMIN_EMAIL)
      .limit(1)
      .get();

    if (!usersSnap.empty) {
      const userData = usersSnap.docs[0].data();
      if (userData?.credentialHash) {
        return true;
      }
      if (typeof userData?.password === 'string' && userData.password.trim().length > 0) {
        return true;
      }
    }
  } catch (err) {
    console.warn('Unable to inspect Super Admin credential configuration:', err);
  }
  return false;
}

/**
 * Strictly validates Super Admin credentials against the cloud-persisted custom hash.
 * Hardcoded default fallback passwords have been removed; fails closed on any error.
 */
export async function verifySuperAdminMasterCredential(input?: string): Promise<boolean> {
  if (!input) return false;
  const trimmed = input.trim();
  if (!trimmed) return false;

  try {
    // 1. Check dynamic security credential hash configured in Firestore platform settings
    const settingsDoc = await db.collection(COLLECTIONS.PLATFORM_SETTINGS).doc('global_config').get();
    if (settingsDoc.exists) {
      const data = settingsDoc.data();
      if (typeof data?.superAdminCredentialHash === 'string' && data.superAdminCredentialHash) {
        if (await verifyPasswordAgainstHash(trimmed, data.superAdminCredentialHash)) {
          return true;
        }
        // A global credential hash is explicitly configured and did not match -> reject
        return false;
      }
    }

    // 2. Check super admin user record in Firestore users collection
    const usersSnap = await db
      .collection(COLLECTIONS.USERS)
      .where('email', '==', SUPER_ADMIN_EMAIL)
      .limit(1)
      .get();

    if (!usersSnap.empty) {
      const userData = usersSnap.docs[0].data();
      if (typeof userData?.credentialHash === 'string' && userData.credentialHash) {
        return await verifyPasswordAgainstHash(trimmed, userData.credentialHash);
      }
      if (typeof userData?.password === 'string' && userData.password.trim().length > 0) {
        const inputDigest = await computeSha256Hex(trimmed);
        const storedDigest = await computeSha256Hex(userData.password.trim());
        return constantTimeEqual(inputDigest, storedDigest);
      }
    }
  } catch (err) {
    console.warn('Super Admin credential verification failed (fail-closed):', err);
  }

  return false;
}

/**
 * Updates the Super Admin Master Credential salted hash in cloud Firestore storage
 * and clears any legacy plaintext password field on the Super Admin user record.
 */
export async function updateSuperAdminMasterCredential(newCredentialText: string): Promise<boolean> {
  const trimmed = newCredentialText.trim();
  if (trimmed.length < MIN_SUPER_ADMIN_PASSWORD_LENGTH) return false;

  const newHash = await hashPasswordWithSalt(trimmed);
  if (!newHash) return false;

  try {
    // Update global platform settings
    await db.collection(COLLECTIONS.PLATFORM_SETTINGS).doc('global_config').set(
      {
        superAdminCredentialHash: newHash,
        superAdminUpdatedEmail: SUPER_ADMIN_EMAIL,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    // Also update super admin user record if present and remove legacy plaintext password
    try {
      const usersSnap = await db
        .collection(COLLECTIONS.USERS)
        .where('email', '==', SUPER_ADMIN_EMAIL)
        .limit(1)
        .get();

      if (!usersSnap.empty) {
        const userDocRef = usersSnap.docs[0].ref;
        await userDocRef.set(
          {
            credentialHash: newHash,
            password: null,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      }
    } catch (uErr) {
      console.warn('Note: Could not update users collection credential directly:', uErr);
    }

    // Reset brute-force lockout on successful password update
    resetSuperAdminAttempts();

    await recordSecurityAuditLog(
      'SUPER_ADMIN_PASSWORD_UPDATED',
      'Super Admin master password credential was securely updated in cloud store.',
      'info'
    );

    return true;
  } catch (err) {
    console.error('Failed to update Super Admin master credential in Firestore:', err);
    return false;
  }
}

/**
 * One-time initial setup for the Super Admin password when no custom credential exists yet.
 * Refuses to overwrite an already-configured credential.
 */
export async function claimInitialSuperAdminCredential(
  newCredentialText: string
): Promise<{ success: boolean; error?: string }> {
  const trimmed = (newCredentialText || '').trim();
  if (trimmed.length < MIN_SUPER_ADMIN_PASSWORD_LENGTH) {
    return {
      success: false,
      error: `Password must be at least ${MIN_SUPER_ADMIN_PASSWORD_LENGTH} characters long.`,
    };
  }

  const alreadyConfigured = await hasConfiguredSuperAdminCredential();
  if (alreadyConfigured) {
    return {
      success: false,
      error: 'A Super Admin password is already configured. Please sign in with your existing password or Google.',
    };
  }

  const saved = await updateSuperAdminMasterCredential(trimmed);
  if (!saved) {
    return {
      success: false,
      error: 'Unable to save the Super Admin password right now. Please try again.',
    };
  }

  return { success: true };
}

/**
 * Detect client browser, OS, and platform metadata for audit trail
 */
export function getClientDeviceInfo(): DeviceInfo {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown';
  let browser = 'Browser';
  let os = 'OS';
  let isMobile = false;

  if (typeof navigator !== 'undefined') {
    isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    if (ua.includes('Chrome') && !ua.includes('Edg') && !ua.includes('OPR')) browser = 'Google Chrome';
    else if (ua.includes('Safari') && !ua.includes('Chrome')) browser = 'Apple Safari';
    else if (ua.includes('Firefox')) browser = 'Mozilla Firefox';
    else if (ua.includes('Edg')) browser = 'Microsoft Edge';
    else if (ua.includes('OPR') || ua.includes('Opera')) browser = 'Opera';

    if (ua.includes('Mac OS') || ua.includes('Macintosh')) os = 'macOS';
    else if (ua.includes('Windows')) os = 'Windows';
    else if (ua.includes('Linux')) os = 'Linux';
    else if (ua.includes('Android')) os = 'Android';
    else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
  }

  return {
    browser,
    os,
    platform: typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web',
    userAgent: ua.slice(0, 150),
    isMobile,
  };
}

/**
 * Generates an opaque, secure session ID with high entropy
 */
export function generateSecureSessionId(): string {
  const array = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(array);
    const hex = Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
    return `sess_${hex}_${Date.now().toString(36)}`;
  }
  return `sess_${Math.random().toString(36).substring(2, 15)}_${Date.now().toString(36)}`;
}

/**
 * Generate simulated IP hash for session fingerprinting
 */
export function generateIpFingerprint(): string {
  const seed = `${navigator.language || 'en'}-${screen.width}x${screen.height}-${new Date().getTimezoneOffset()}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    const char = seed.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return `ip_fp_${Math.abs(hash).toString(16)}`;
}

/**
 * Read active session from protected, encrypted Web Storage or in-memory cache
 */
export function getStoredSession(): UserSessionData | null {
  purgeLegacyAndUnprotectedStorage();

  // 1. Check fast, non-accessible in-memory active session cache first
  if (inMemoryActiveSession && isValidSession(inMemoryActiveSession)) {
    return inMemoryActiveSession;
  }

  try {
    // 2. Read from transient sessionStorage vault only (least privilege, wiped on window close)
    if (typeof sessionStorage !== 'undefined') {
      const sessionVault = sessionStorage.getItem(STORAGE_KEYS.SECURE_VAULT);
      if (sessionVault) {
        const session = unsealSessionData(sessionVault);
        if (session) {
          inMemoryActiveSession = session;
          return session;
        }
      }
    }
  } catch (err) {
    console.warn('Failed to read protected session vault:', err);
  }

  inMemoryActiveSession = null;
  return null;
}

/**
 * Check if a session is structurally valid and not expired
 */
export function isValidSession(session: UserSessionData | null): boolean {
  if (!session || !session.sessionId || !session.uid || !session.email) return false;
  if (session.status === 'revoked' || session.status === 'expired') return false;

  const now = Date.now();
  const expiresTime = new Date(session.expiresAt).getTime();
  if (now > expiresTime) return false;

  return true;
}

/**
 * Creates a structured UserSessionData object
 */
export function createSessionData(
  user: { uid: string; email: string; displayName?: string | null; photoURL?: string | null; role?: UserRole; userId?: number | string },
  rememberMe: boolean,
  isElevated = false
): UserSessionData {
  const now = new Date();
  const expiresDate = new Date();
  if (rememberMe) {
    expiresDate.setDate(expiresDate.getDate() + SESSION_CONFIG.REMEMBER_ME_DAYS);
  } else {
    expiresDate.setHours(expiresDate.getHours() + SESSION_CONFIG.TRANSIENT_HOURS);
  }

  let elevationExpiresAt: string | null = null;
  if (isElevated || user.role === 'super_admin') {
    const elev = new Date();
    elev.setMinutes(elev.getMinutes() + SESSION_CONFIG.SUPER_ADMIN_ELEVATION_MINUTES);
    elevationExpiresAt = elev.toISOString();
  }

  const role: UserRole = user.email.toLowerCase().trim() === 'nawarkuldeep@gmail.com' ? 'super_admin' : (user.role || 'accountant');

  return {
    sessionId: generateSecureSessionId(),
    uid: user.uid,
    userId: user.userId,
    email: user.email.toLowerCase().trim(),
    displayName: user.displayName || user.email.split('@')[0],
    photoURL: user.photoURL || null,
    role,
    rememberMe,
    createdAt: now.toISOString(),
    lastActiveAt: now.toISOString(),
    expiresAt: expiresDate.toISOString(),
    isElevated: isElevated || role === 'super_admin',
    elevationExpiresAt,
    device: getClientDeviceInfo(),
    ipHash: generateIpFingerprint(),
    status: 'active',
  };
}

/**
 * Save session to protected encrypted storage according to rememberMe preference
 * Plaintext session tokens and credentials are NEVER written to Web Storage.
 */
export function saveSessionToStorage(session: UserSessionData, rememberMe: boolean) {
  purgeLegacyAndUnprotectedStorage();

  // Cache in memory for isolated access
  inMemoryActiveSession = { ...session };

  const sealed = sealSessionData(session);

  if (typeof window !== 'undefined') {
    // Encrypted session envelope is strictly stored in transient sessionStorage
    // Invariant: NEVER leave persistent authentication vaults, credentials, or session tokens in localStorage
    sessionStorage.setItem(STORAGE_KEYS.SECURE_VAULT, sealed);
    localStorage.removeItem(STORAGE_KEYS.SECURE_VAULT);

    if (rememberMe) {
      localStorage.setItem(STORAGE_KEYS.REMEMBER_ME_ENABLED, 'true');
      localStorage.setItem(STORAGE_KEYS.REMEMBERED_EMAIL, session.email);
    } else {
      localStorage.removeItem(STORAGE_KEYS.REMEMBER_ME_ENABLED);
      localStorage.removeItem(STORAGE_KEYS.REMEMBERED_EMAIL);
    }

    // Trigger cross-tab sync event with sanitized payload
    window.dispatchEvent(new CustomEvent('session_updated', { detail: session }));
  }
}

/**
 * Updates session last active timestamp and checks idle expiration
 */
export function touchActiveSession(): UserSessionData | null {
  const current = getStoredSession();
  if (!current || !isValidSession(current)) return null;

  const now = new Date();
  const updated: UserSessionData = {
    ...current,
    lastActiveAt: now.toISOString(),
  };

  // Check elevation expiry for Super Admin
  if (updated.isElevated && updated.elevationExpiresAt) {
    if (now.getTime() > new Date(updated.elevationExpiresAt).getTime()) {
      updated.isElevated = false;
      updated.elevationExpiresAt = null;
    }
  }

  saveSessionToStorage(updated, updated.rememberMe);
  return updated;
}

/**
 * Elevate Super Admin privileges after validating Master PIN or password
 */
export async function elevateSuperAdminSession(securityPin: string): Promise<{ success: boolean; error?: string }> {
  // Check brute force cooldown
  const bfStatus = getSuperAdminBruteForceStatus();
  if (bfStatus.isBruteForceLocked) {
    return {
      success: false,
      error: `Security rate limit active. Please wait ${bfStatus.lockoutRemainingSeconds}s before retrying.`,
    };
  }

  const trimmedPin = securityPin.trim();
  const isMasterPinValid = await verifySuperAdminMasterCredential(trimmedPin);

  if (!isMasterPinValid) {
    const nextBf = recordFailedSuperAdminAttempt();
    await recordSecurityAuditLog(
      'SUPER_ADMIN_ELEVATION_FAILED',
      `Failed PIN verification attempt (${nextBf.failedAttempts}/${SESSION_CONFIG.MAX_SUPER_ADMIN_ATTEMPTS})`,
      'warning'
    );
    if (nextBf.isBruteForceLocked) {
      return {
        success: false,
        error: `Maximum attempts reached. Locked for ${SESSION_CONFIG.SUPER_ADMIN_LOCKOUT_SECONDS} seconds for security.`,
      };
    }
    return {
      success: false,
      error: `Invalid Master PIN. Remaining attempts: ${SESSION_CONFIG.MAX_SUPER_ADMIN_ATTEMPTS - nextBf.failedAttempts}`,
    };
  }

  // Success -> reset attempts
  resetSuperAdminAttempts();

  const current = getStoredSession();
  if (current) {
    const elev = new Date();
    elev.setMinutes(elev.getMinutes() + SESSION_CONFIG.SUPER_ADMIN_ELEVATION_MINUTES);

    const elevatedSession: UserSessionData = {
      ...current,
      role: 'super_admin',
      isElevated: true,
      elevationExpiresAt: elev.toISOString(),
      lastActiveAt: new Date().toISOString(),
    };
    saveSessionToStorage(elevatedSession, elevatedSession.rememberMe);
  }

  await recordSecurityAuditLog(
    'SUPER_ADMIN_ELEVATED',
    'Super Admin elevated session privileges granted for 30 minutes.',
    'info'
  );

  return { success: true };
}

/**
 * Drop elevated Super Admin privileges
 */
export async function dropSuperAdminElevation() {
  const current = getStoredSession();
  if (current) {
    const updated: UserSessionData = {
      ...current,
      isElevated: false,
      elevationExpiresAt: null,
    };
    saveSessionToStorage(updated, updated.rememberMe);
    await recordSecurityAuditLog(
      'SUPER_ADMIN_ELEVATION_DROPPED',
      'Super Admin dropped elevated privileges voluntarily.',
      'info'
    );
  }
}

/**
 * Lock active session manually or due to idle timeout
 */
export function lockActiveSession() {
  const current = getStoredSession();
  if (current) {
    const locked: UserSessionData = {
      ...current,
      status: 'locked',
    };
    saveSessionToStorage(locked, locked.rememberMe);
  }
}

/**
 * Unlocks a locked session after the caller has verified identity via Firebase Auth.
 */
export function unlockSessionWithVerifiedAuth(): boolean {
  const current = getStoredSession();
  if (!current) return false;

  const unlocked: UserSessionData = {
    ...current,
    status: 'active',
    lastActiveAt: new Date().toISOString(),
  };
  saveSessionToStorage(unlocked, unlocked.rememberMe);
  return true;
}

/**
 * Unlock a locked session with valid credential.
 * Strictly validates Super Admin credentials against the cloud hash (no fallback presets).
 */
export async function unlockActiveSession(passwordOrPin: string): Promise<boolean> {
  const current = getStoredSession();
  if (!current) return false;

  const trimmed = passwordOrPin.trim();
  if (!trimmed) return false;

  const isSuperSession =
    current.role === 'super_admin' || current.email.toLowerCase().trim() === SUPER_ADMIN_EMAIL;

  if (isSuperSession) {
    const valid = await verifySuperAdminMasterCredential(trimmed);
    if (!valid) return false;
  } else {
    try {
      const snap = await db
        .collection(COLLECTIONS.USERS)
        .where('email', '==', current.email.toLowerCase().trim())
        .limit(1)
        .get();
      if (!snap.empty) {
        const userData = snap.docs[0].data();
        if (typeof userData?.credentialHash === 'string' && userData.credentialHash) {
          const valid = await verifyPasswordAgainstHash(trimmed, userData.credentialHash);
          if (!valid) return false;
        } else if (typeof userData?.password === 'string' && userData.password.trim().length > 0) {
          const inputDigest = await computeSha256Hex(trimmed);
          const storedDigest = await computeSha256Hex(userData.password.trim());
          if (!constantTimeEqual(inputDigest, storedDigest)) return false;
        }
      }
    } catch (err) {
      console.warn('Session unlock credential verification failed (fail-closed):', err);
      return false;
    }
  }

  return unlockSessionWithVerifiedAuth();
}

/**
 * Terminate active session and purge all stored credentials and vaults
 */
export function terminateActiveSession() {
  inMemoryActiveSession = null;
  const rememberEmail = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.REMEMBERED_EMAIL) : null;
  const rememberEnabled = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.REMEMBER_ME_ENABLED) === 'true';

  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_KEYS.SECURE_VAULT);
    purgeLegacyAndUnprotectedStorage();
    if (!rememberEnabled) {
      localStorage.removeItem(STORAGE_KEYS.REMEMBERED_EMAIL);
      localStorage.removeItem(STORAGE_KEYS.REMEMBER_ME_ENABLED);
    } else if (rememberEmail) {
      localStorage.setItem(STORAGE_KEYS.REMEMBERED_EMAIL, rememberEmail);
      localStorage.setItem(STORAGE_KEYS.REMEMBER_ME_ENABLED, 'true');
    }
  }

  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem(STORAGE_KEYS.SECURE_VAULT);
    sessionStorage.removeItem('apex_active_session');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('session_terminated'));
  }
}

/**
 * Get Remembered email and status
 */
export function getRememberedCredentials(): { email: string; isEnabled: boolean } {
  try {
    const isEnabled = localStorage.getItem(STORAGE_KEYS.REMEMBER_ME_ENABLED) === 'true';
    const email = localStorage.getItem(STORAGE_KEYS.REMEMBERED_EMAIL) || '';
    return { email: isEnabled ? email : '', isEnabled };
  } catch {
    return { email: '', isEnabled: false };
  }
}

/**
 * Set Remember Me preference
 */
export function setRememberedCredentials(email: string, isEnabled: boolean) {
  try {
    if (isEnabled && email.trim()) {
      localStorage.setItem(STORAGE_KEYS.REMEMBER_ME_ENABLED, 'true');
      localStorage.setItem(STORAGE_KEYS.REMEMBERED_EMAIL, email.trim().toLowerCase());
    } else {
      localStorage.removeItem(STORAGE_KEYS.REMEMBER_ME_ENABLED);
      localStorage.removeItem(STORAGE_KEYS.REMEMBERED_EMAIL);
    }
  } catch (err) {
    console.warn('Failed to save remember me preference:', err);
  }
}

/**
 * Brute force tracking for Super Admin security with HMAC integrity
 */
export function getSuperAdminBruteForceStatus(): SuperAdminSecurityStatus {
  try {
    let attempts = 0;
    let lockUntil = 0;

    if (typeof localStorage !== 'undefined') {
      const rawRate = localStorage.getItem(STORAGE_KEYS.SUPER_ADMIN_RATE_RECORD);
      if (rawRate) {
        try {
          const parsed = JSON.parse(rawRate);
          const masterKey = getDeviceBoundStorageKey();
          const expectedMac = CryptoJS.HmacSHA256(
            `rate:${parsed.attempts}:${parsed.lockUntil}`,
            masterKey
          ).toString(CryptoJS.enc.Hex);

          if (parsed.mac === expectedMac) {
            attempts = Number(parsed.attempts) || 0;
            lockUntil = Number(parsed.lockUntil) || 0;
          } else {
            // Tampered rate limit record -> enforce strict security lockout
            attempts = SESSION_CONFIG.MAX_SUPER_ADMIN_ATTEMPTS;
            lockUntil = Date.now() + SESSION_CONFIG.SUPER_ADMIN_LOCKOUT_SECONDS * 1000;
          }
        } catch {}
      }
    }

    const now = Date.now();
    const isBruteForceLocked = lockUntil > now;
    const lockoutRemainingSeconds = isBruteForceLocked ? Math.ceil((lockUntil - now) / 1000) : 0;

    const currentSession = getStoredSession();
    const isElevated = Boolean(
      currentSession &&
      currentSession.role === 'super_admin' &&
      currentSession.isElevated &&
      currentSession.elevationExpiresAt &&
      new Date(currentSession.elevationExpiresAt).getTime() > now
    );

    let elevationRemainingSeconds = 0;
    if (isElevated && currentSession?.elevationExpiresAt) {
      elevationRemainingSeconds = Math.max(0, Math.ceil((new Date(currentSession.elevationExpiresAt).getTime() - now) / 1000));
    }

    return {
      isElevated,
      elevationRemainingSeconds,
      isBruteForceLocked,
      lockoutRemainingSeconds,
      failedAttempts: attempts,
    };
  } catch {
    return {
      isElevated: false,
      elevationRemainingSeconds: 0,
      isBruteForceLocked: false,
      lockoutRemainingSeconds: 0,
      failedAttempts: 0,
    };
  }
}

export function recordFailedSuperAdminAttempt(): SuperAdminSecurityStatus {
  try {
    const current = getSuperAdminBruteForceStatus();
    const attempts = current.failedAttempts + 1;
    let lockUntil = 0;
    if (attempts >= SESSION_CONFIG.MAX_SUPER_ADMIN_ATTEMPTS) {
      lockUntil = Date.now() + SESSION_CONFIG.SUPER_ADMIN_LOCKOUT_SECONDS * 1000;
    }

    if (typeof localStorage !== 'undefined') {
      const masterKey = getDeviceBoundStorageKey();
      const mac = CryptoJS.HmacSHA256(`rate:${attempts}:${lockUntil}`, masterKey).toString(CryptoJS.enc.Hex);
      localStorage.setItem(
        STORAGE_KEYS.SUPER_ADMIN_RATE_RECORD,
        JSON.stringify({ attempts, lockUntil, mac })
      );
    }

    return getSuperAdminBruteForceStatus();
  } catch {
    return getSuperAdminBruteForceStatus();
  }
}

export function resetSuperAdminAttempts() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEYS.SUPER_ADMIN_RATE_RECORD);
      localStorage.removeItem(STORAGE_KEYS.LEGACY_SUPER_ADMIN_ATTEMPTS);
      localStorage.removeItem(STORAGE_KEYS.LEGACY_SUPER_ADMIN_LOCK_UNTIL);
    }
  } catch {}
}

/**
 * Record immutable Security Audit Log in Firestore and local telemetry
 */
export async function recordSecurityAuditLog(
  action: string,
  details: string,
  severity: 'info' | 'warning' | 'critical' = 'info'
) {
  try {
    const session = getStoredSession();
    const device = getClientDeviceInfo();
    const logId = await getNextSequenceId('activity_log_id');
    const logEntry = {
      id: logId,
      action,
      entityType: 'SECURITY_SESSION',
      entityId: session?.sessionId || 'ANONYMOUS',
      userId: session?.userId || 0,
      userEmail: session?.email || 'unauthenticated@system',
      details: `[${severity.toUpperCase()}] ${details} | Device: ${device.browser} on ${device.os}`,
      createdAt: new Date().toISOString(),
    };

    await db.collection(COLLECTIONS.ACTIVITY_LOGS).doc(String(logId)).set(logEntry);
  } catch (err) {
    console.warn('Failed to record security audit log:', err);
  }
}
