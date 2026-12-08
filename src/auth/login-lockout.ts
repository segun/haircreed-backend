export interface LoginAttemptState {
  failedAttempts: number;
  cooldownUntil: number | null;
  lockedAt: number | null;
}

export type LoginRestriction =
  | { kind: 'cooldown'; retryAfterSeconds: number; remainingAttempts: number }
  | { kind: 'locked' };

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 0xffffffff) {
    throw new Error(`${name} must be a positive 32-bit unsigned integer`);
  }
  return value;
}

export function getLoginPolicy() {
  const cooldownAfter = positiveInteger('LOGIN_COOLDOWN_AFTER', 3);
  const cooldownSeconds = positiveInteger('LOGIN_COOLDOWN_SECONDS', 300);
  const lockAfter = positiveInteger('LOGIN_LOCK_AFTER', 5);
  if (lockAfter <= cooldownAfter) {
    throw new Error('LOGIN_LOCK_AFTER must be greater than LOGIN_COOLDOWN_AFTER');
  }
  return { cooldownAfter, cooldownSeconds, lockAfter };
}

export function loginRestriction(
  state: LoginAttemptState,
  lockAfter: number,
  now: number,
): LoginRestriction | undefined {
  if (state.lockedAt !== null) return { kind: 'locked' };
  if (state.cooldownUntil !== null && state.cooldownUntil > now) {
    return {
      kind: 'cooldown',
      retryAfterSeconds: Math.ceil((state.cooldownUntil - now) / 1000),
      remainingAttempts: Math.max(1, lockAfter - state.failedAttempts),
    };
  }
}
