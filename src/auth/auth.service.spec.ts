import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Pool } from 'mysql2/promise';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const connection = {
    beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(),
    release: jest.fn(), execute: jest.fn(),
  };
  const pool = { getConnection: jest.fn().mockResolvedValue(connection) };
  const jwt = { sign: jest.fn() };
  const originalEnv = process.env;
  const policy = { cooldownAfter: 2, cooldownSeconds: 90, lockAfter: 4 };
  let service: AuthService;
  const now = 1_700_000_000_000;
  const publicUser = { id: '1', username: 'admin', fullName: 'Super Admin', role: 'SUPER_ADMIN' };
  let passwordHash: string;

  beforeAll(async () => {
    process.env = {
      ...originalEnv,
      LOGIN_COOLDOWN_AFTER: String(policy.cooldownAfter),
      LOGIN_COOLDOWN_SECONDS: String(policy.cooldownSeconds),
      LOGIN_LOCK_AFTER: String(policy.lockAfter),
      JWT_EXPIRES_IN: '28800',
    };
    service = new AuthService(pool as unknown as Pool, jwt as unknown as JwtService);
    passwordHash = await bcrypt.hash('correct', 4);
  });
  afterAll(() => { process.env = originalEnv; });
  beforeEach(() => {
    jest.clearAllMocks();
    connection.execute.mockReset();
    jest.spyOn(Date, 'now').mockReturnValue(now);
  });
  afterEach(() => jest.restoreAllMocks());

  function loadAccount(failures = 0, cooldownUntil: number | null = null, lockedAt: number | null = null) {
    connection.execute
      .mockResolvedValueOnce([[{ ...publicUser, passwordHash, requiresPasswordReset: 1 }]])
      .mockResolvedValueOnce([failures ? [{ failedAttempts: failures, cooldownUntil, lockedAt }] : []]);
  }

  it('signs standard subject and username claims', () => {
    jwt.sign.mockReturnValue('signed-token');
    expect(service.createAccessToken(publicUser)).toEqual({ accessToken: 'signed-token', expiresIn: 28800 });
    expect(jwt.sign).toHaveBeenCalledWith({ sub: publicUser.id, username: publicUser.username });
  });

  it('clears prior failures on a successful login and returns the public profile', async () => {
    loadAccount(policy.cooldownAfter, now);
    await expect(service.validateUser('admin', 'correct')).resolves.toEqual({
      kind: 'success', user: { ...publicUser, requiresPasswordReset: true },
    });
    expect(connection.execute).toHaveBeenLastCalledWith(expect.stringContaining('DELETE'), ['1']);
    expect(connection.commit).toHaveBeenCalled();
  });

  it('returns the same error for an unknown account and an initial wrong password', async () => {
    connection.execute.mockResolvedValueOnce([[]]);
    const unknown = await service.validateUser('missing', 'wrong');
    expect(connection.execute).toHaveBeenCalledTimes(1);
    loadAccount();
    await expect(service.validateUser('admin', 'wrong')).resolves.toEqual(unknown);
    expect(connection.execute).toHaveBeenLastCalledWith(expect.stringContaining('INSERT'), ['1', 1, null, null]);
  });

  it('commits a cooldown on the threshold attempt', async () => {
    loadAccount(policy.cooldownAfter - 1);
    await expect(service.validateUser('admin', 'wrong')).resolves.toEqual({
      kind: 'cooldown', retryAfterSeconds: policy.cooldownSeconds,
      remainingAttempts: policy.lockAfter - policy.cooldownAfter,
    });
    expect(connection.execute).toHaveBeenLastCalledWith(expect.stringContaining('INSERT'), [
      '1', policy.cooldownAfter, now + policy.cooldownSeconds * 1000, null,
    ]);
    expect(connection.commit).toHaveBeenCalled();
  });

  it.each(['correct', 'wrong'])('leaves an active cooldown intact for a %s password', async (password) => {
    loadAccount(policy.cooldownAfter, now + 1200);
    await expect(service.validateUser('admin', password)).resolves.toMatchObject({
      kind: 'cooldown', retryAfterSeconds: 2,
    });
    expect(connection.execute).toHaveBeenCalledTimes(2);
  });

  it('warns on the last remaining attempt after cooldown', async () => {
    loadAccount(policy.lockAfter - 2, now - 1);
    await expect(service.validateUser('admin', 'wrong')).resolves.toEqual({
      kind: 'invalid', remainingAttempts: 1,
    });
  });

  it('sets the permanent lock at the limit and keeps it even with the correct password later', async () => {
    loadAccount(policy.lockAfter - 1);
    await expect(service.validateUser('admin', 'wrong')).resolves.toEqual({ kind: 'locked' });
    expect(connection.execute).toHaveBeenLastCalledWith(expect.stringContaining('INSERT'), [
      '1', policy.lockAfter, null, now,
    ]);
    connection.execute.mockClear();
    loadAccount(policy.lockAfter, null, now - 365 * 86_400_000);
    await expect(service.validateUser('admin', 'correct')).resolves.toEqual({ kind: 'locked' });
    expect(connection.execute).toHaveBeenCalledTimes(2);
  });

  it('rolls back and releases the connection if an attempt cannot be stored', async () => {
    loadAccount();
    connection.execute.mockRejectedValueOnce(new Error('write failed'));
    await expect(service.validateUser('admin', 'wrong')).rejects.toThrow('write failed');
    expect(connection.rollback).toHaveBeenCalled();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalled();
  });
});
