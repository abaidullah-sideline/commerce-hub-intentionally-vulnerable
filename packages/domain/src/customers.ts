import { DomainError } from './errors.ts';

export const ROLES = ['customer', 'support', 'merchandiser', 'ops_admin'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'catalog:write',
  'pricing:write',
  'inventory:read',
  'inventory:write',
  'orders:read_all',
  'orders:manage',
  'returns:decide',
  'returns:receive',
  'customers:read',
  'reports:read',
  'users:manage',
  'outbox:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  customer: [],
  support: ['orders:read_all', 'returns:decide', 'customers:read', 'outbox:read'],
  merchandiser: ['catalog:write', 'pricing:write', 'inventory:read', 'reports:read'],
  ops_admin: [...PERMISSIONS],
};

export function permissionsFor(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function isStaff(role: Role): boolean {
  return role !== 'customer';
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Length-based password policy (per current NIST guidance) plus a check
 * that the password does not simply repeat the account email.
 */
export function passwordPolicyViolations(password: string, email: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`must be at least ${PASSWORD_MIN_LENGTH} characters`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`must be at most ${PASSWORD_MAX_LENGTH} characters`);
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (local.length >= 4 && password.toLowerCase().includes(local)) problems.push('must not contain your email name');
  if (/^(.)\1+$/.test(password)) problems.push('must not be a single repeated character');
  return problems;
}

export function assertPasswordPolicy(password: string, email: string): void {
  const problems = passwordPolicyViolations(password, email);
  if (problems.length > 0) throw new DomainError('VALIDATION', `password ${problems.join('; ')}`, { problems });
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const ACCOUNT_LOCK_THRESHOLD = 5;
export const ACCOUNT_LOCK_MINUTES = 15;

/** Returns the lock expiry when a failed login reaches the threshold, else null. */
export function lockUntilAfterFailure(failedCount: number, now: Date): Date | null {
  if (failedCount < ACCOUNT_LOCK_THRESHOLD) return null;
  return new Date(now.getTime() + ACCOUNT_LOCK_MINUTES * 60 * 1000);
}

export interface Address {
  id: string;
  userId: string;
  label: string;
  recipientName: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: 'active' | 'disabled';
  createdAt: string;
}
