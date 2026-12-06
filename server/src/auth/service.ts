import { and, eq, isNull, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { SESSION_MAX_AGE_DAYS, type CreateUserRequest, type ManagedUser, type UpdateUserRequest, type User } from '@photo-viewer/shared';
import { getDb } from '../db/connection.js';
import { users } from '../db/schema.js';
import { isSetupComplete, setConfig, setPhotosPath } from '../admin/service.js';
import { AccountError, hashPassword, isPassword, verifyPassword } from './password.js';

type Account = typeof users.$inferSelect;
type AccountTransaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function accountEmail(value: unknown): string {
  const email = normalizeEmail(value);
  if (!email) throw new AccountError(400, 'Enter a valid email address.');
  return email;
}

function accountName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 120) throw new AccountError(400, 'Enter a display name of up to 120 characters.');
  return name;
}

function emailMatches(email: string) {
  return sql`lower(trim(${users.email})) = ${email}`;
}

function checkEmailAvailable(tx: AccountTransaction, email: string, existingId?: string) {
  const matching = tx.select({ id: users.id }).from(users).where(emailMatches(email)).all();
  if (matching.some(account => account.id !== existingId)) {
    throw new AccountError(409, 'That email address is already in use.');
  }
}

export function publicUser({ id, email, displayName, role, revokedAt, createdAt }: Account): User {
  return { id, email, displayName, role, revokedAt, createdAt };
}

function managedUser(user: Account): ManagedUser {
  return { ...publicUser(user), hasPassword: user.passwordHash !== null };
}

export const sessionMaxAge = SESSION_MAX_AGE_DAYS * 24 * 60 * 60;

function sessionValues() {
  return {
    sessionToken: nanoid(32),
    sessionExpiresAt: new Date(Date.now() + sessionMaxAge * 1_000).toISOString(),
  };
}

const clearSession = { sessionToken: null, sessionExpiresAt: null };

function insertAccount(tx: AccountTransaction, email: string, displayName: string, passwordHash: string, role: Account['role']) {
  checkEmailAvailable(tx, email);
  return tx.insert(users).values({
    id: nanoid(), email, displayName, role, passwordHash, createdAt: new Date().toISOString(),
  }).returning().get();
}

export async function initializeAdmin(data: CreateUserRequest, photosPath: string, signIn = false) {
  const email = accountEmail(data.email);
  const displayName = accountName(data.displayName);
  const passwordHash = await hashPassword(data.password);
  return getDb().transaction(tx => {
    if (isSetupComplete() || tx.select({ id: users.id }).from(users).limit(1).get()) {
      throw new AccountError(409, 'Setup already completed.');
    }
    const user = insertAccount(tx, email, displayName, passwordHash, 'admin');
    setPhotosPath(photosPath);
    setConfig('setup_complete', 'true');
    const session = signIn ? sessionValues() : null;
    if (session) tx.update(users).set(session).where(eq(users.id, user.id)).run();
    return { user: publicUser(user), sessionToken: session?.sessionToken };
  }, { behavior: 'immediate' });
}

export function validateSession(sessionToken: string): Account | null {
  if (!/^[\w-]{32}$/.test(sessionToken)) return null;
  const user = getDb().select().from(users).where(eq(users.sessionToken, sessionToken)).get();
  if (!user?.passwordHash || user.revokedAt || !user.sessionExpiresAt || user.sessionExpiresAt <= new Date().toISOString()) return null;
  return user;
}

function requireAdmin(sessionToken: string) {
  if (validateSession(sessionToken)?.role !== 'admin') throw new AccountError(403, 'Admin access required.');
}

export async function createUser(data: CreateUserRequest, adminSession: string): Promise<ManagedUser> {
  const email = accountEmail(data.email);
  const displayName = accountName(data.displayName);
  const passwordHash = await hashPassword(data.password);
  return getDb().transaction(tx => {
    requireAdmin(adminSession);
    return managedUser(insertAccount(tx, email, displayName, passwordHash, 'user'));
  }, { behavior: 'immediate' });
}

export async function updateUser(userId: string, data: UpdateUserRequest, adminSession?: string) {
  const email = data.email === undefined ? undefined : accountEmail(data.email);
  const displayName = data.displayName === undefined ? undefined : accountName(data.displayName);
  const passwordHash = data.password === undefined ? undefined : await hashPassword(data.password);
  if (!email && !displayName && !passwordHash) throw new AccountError(400, 'Enter an account change.');

  return getDb().transaction(tx => {
    if (adminSession !== undefined) requireAdmin(adminSession);
    const user = tx.select().from(users).where(eq(users.id, userId)).get();
    if (!user) throw new AccountError(404, 'User not found.');
    if (adminSession === undefined && (user.role !== 'admin' || user.revokedAt)) {
      throw new AccountError(403, 'Select an active administrator.');
    }
    const changedEmail = email !== undefined && email !== user.email;
    if (changedEmail && email) checkEmailAvailable(tx, email, userId);
    const credentialsChanged = changedEmail || passwordHash !== undefined;
    const updated = tx.update(users).set({
      email: changedEmail ? email : user.email,
      displayName,
      passwordHash,
      ...(credentialsChanged ? clearSession : {}),
    }).where(eq(users.id, userId)).returning().get();
    return { user: managedUser(updated), credentialsChanged };
  }, { behavior: 'immediate' });
}

export function getActiveAdministrators(): User[] {
  return getDb().select().from(users)
    .where(and(eq(users.role, 'admin'), isNull(users.revokedAt))).all().map(publicUser);
}

export function revokeUser(userId: string, adminSession: string): void {
  getDb().transaction(tx => {
    const admin = validateSession(adminSession);
    if (admin?.role !== 'admin') throw new AccountError(403, 'Admin access required.');
    if (admin.id === userId) throw new AccountError(400, 'You cannot revoke your own access.');
    const result = tx.update(users)
      .set({ revokedAt: new Date().toISOString(), ...clearSession })
      .where(and(eq(users.id, userId), isNull(users.revokedAt))).run();
    if (!result.changes && !tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).get()) {
      throw new AccountError(404, 'User not found.');
    }
  }, { behavior: 'immediate' });
}

export function getAllUsers(): ManagedUser[] {
  return getDb().select().from(users).orderBy(users.createdAt, users.id).all().map(managedUser);
}

export async function loginWithPassword(email: string, password: unknown) {
  if (!isPassword(password)) return null;

  const db = getDb();
  const matches = db.select().from(users).where(emailMatches(email)).limit(2).all();
  const user = matches.length === 1 && !matches[0].revokedAt ? matches[0] : null;
  const verified = await verifyPassword(password, user?.passwordHash ?? null);
  if (!verified || !user?.passwordHash) return null;

  const session = sessionValues();
  // Credential replacement or revocation can happen while scrypt is running.
  const updated = db.update(users).set(session)
    .where(and(eq(users.id, user.id), eq(users.email, user.email), eq(users.passwordHash, user.passwordHash), isNull(users.revokedAt)))
    .returning().get();
  return updated ? { user: publicUser(updated), sessionToken: session.sessionToken } : null;
}

export function logoutUser(sessionToken: string): void {
  getDb().update(users).set(clearSession).where(eq(users.sessionToken, sessionToken)).run();
}
