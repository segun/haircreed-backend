import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { AuthenticatedPrincipal, User } from '../types';
import { getJwtExpiresIn } from './jwt.config';
import {
  getLoginPolicy,
  LoginAttemptState,
  LoginRestriction,
  loginRestriction,
} from './login-lockout';

export interface AccessTokenResult {
  accessToken: string;
  expiresIn: number;
}

type LoginResult =
  | { kind: 'success'; user: Omit<User, 'passwordHash'> }
  | { kind: 'invalid'; remainingAttempts?: number }
  | LoginRestriction;

@Injectable()
export class AuthService {
  private readonly policy = getLoginPolicy();

  constructor(
    @Inject('MYSQL_POOL') private readonly pool: Pool,
    private readonly jwtService: JwtService,
  ) {}

  async validateUser(username: string, password: string): Promise<LoginResult> {
    if (
      typeof username !== 'string' || !username ||
      typeof password !== 'string' || !password
    ) {
      return { kind: 'invalid' };
    }

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await this.checkPassword(connection, username, password);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  private async checkPassword(
    connection: PoolConnection,
    username: string,
    password: string,
  ): Promise<LoginResult> {
    // Lock the user row first so simultaneous attempts share a count, even on the first failure.
    const [users] = await connection.execute<(RowDataPacket & User)[]>(
      `SELECT id, username, fullName, email, role, requiresPasswordReset, createdAt, updatedAt, passwordHash
       FROM Users WHERE username = ? FOR UPDATE`,
      [username],
    );
    if (!users.length) return { kind: 'invalid' };
    const { passwordHash, ...user } = users[0];

    const [states] = await connection.execute<(RowDataPacket & LoginAttemptState)[]>(
      'SELECT failedAttempts, cooldownUntil, lockedAt FROM UserLoginAttempts WHERE userId = ?',
      [user.id],
    );
    const state = states[0];
    const { cooldownAfter, cooldownSeconds, lockAfter } = this.policy;
    if (state) {
      const restriction = loginRestriction(state, lockAfter, Date.now());
      if (restriction) return restriction;
    }

    if (await bcrypt.compare(password, passwordHash)) {
      if (state) {
        await connection.execute('DELETE FROM UserLoginAttempts WHERE userId = ?', [user.id]);
      }
      return {
        kind: 'success',
        user: { ...user, requiresPasswordReset: Boolean(user.requiresPasswordReset) },
      };
    }

    const now = Date.now();
    const failedAttempts = (state?.failedAttempts ?? 0) + 1;
    const cooldownUntil = failedAttempts === cooldownAfter ? now + cooldownSeconds * 1000 : null;
    const lockedAt = failedAttempts >= lockAfter ? now : null;
    await connection.execute(
      `INSERT INTO UserLoginAttempts (userId, failedAttempts, cooldownUntil, lockedAt)
       VALUES (?, ?, ?, ?) AS attempt
       ON DUPLICATE KEY UPDATE failedAttempts = attempt.failedAttempts,
         cooldownUntil = attempt.cooldownUntil, lockedAt = attempt.lockedAt`,
      [user.id, failedAttempts, cooldownUntil, lockedAt],
    );

    return loginRestriction({ failedAttempts, cooldownUntil, lockedAt }, lockAfter, now) ?? {
      kind: 'invalid',
      remainingAttempts: failedAttempts > cooldownAfter ? lockAfter - failedAttempts : undefined,
    };
  }

  async findActivePrincipal(id: string): Promise<AuthenticatedPrincipal | undefined> {
    const [rows] = await this.pool.execute<(RowDataPacket & AuthenticatedPrincipal)[]>(
      `SELECT u.id, u.username, u.fullName, u.role FROM Users u
       LEFT JOIN UserLoginAttempts a ON a.userId = u.id
       WHERE u.id = ? AND a.lockedAt IS NULL`,
      [id],
    );
    return rows[0];
  }

  createAccessToken(user: AuthenticatedPrincipal): AccessTokenResult {
    const expiresIn = getJwtExpiresIn();
    return {
      accessToken: this.jwtService.sign({
        sub: user.id,
        username: user.username,
      }),
      expiresIn,
    };
  }
}
