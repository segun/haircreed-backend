import { Controller, Get, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtStrategy } from './jwt.strategy';
import { AuthService } from './auth.service';
import { LoginAttemptState } from './login-lockout';

@Controller('/protected-test')
class ProtectedTestController {
  @Get()
  read() {
    return { protected: true };
  }
}

describe('JWT authentication (HTTP)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  const originalEnv = process.env;
  const principal = { id: 'user-1', username: 'admin', fullName: 'Super Admin', role: 'SUPER_ADMIN' };
  let passwordHash: string;
  const connection = {
    beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(),
    release: jest.fn(), execute: jest.fn(),
  };
  const pool = { getConnection: jest.fn().mockResolvedValue(connection), execute: jest.fn() };

  function signIn(password: string, state?: LoginAttemptState) {
    connection.execute
      .mockResolvedValueOnce([[{ ...principal, passwordHash, requiresPasswordReset: 0 }]])
      .mockResolvedValueOnce([state ? [state] : []]);
    return request(app.getHttpServer()).post('/api/v1/auth/login').send({ username: 'admin', password });
  }

  beforeAll(async () => {
    process.env = { ...originalEnv, JWT_SECRET: 'integration-test-secret', JWT_EXPIRES_IN: '28800' };
    delete process.env.LOGIN_COOLDOWN_AFTER;
    delete process.env.LOGIN_COOLDOWN_SECONDS;
    delete process.env.LOGIN_LOCK_AFTER;
    passwordHash = await bcrypt.hash('password', 4);

    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: process.env.JWT_SECRET,
          signOptions: { expiresIn: 28800 },
        }),
      ],
      controllers: [AuthController, ProtectedTestController],
      providers: [
        AuthService,
        JwtStrategy,
        { provide: 'MYSQL_POOL', useValue: pool },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();

    app = module.createNestApplication();
    jwtService = module.get(JwtService);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    process.env = originalEnv;
  });

  it('logs in publicly and returns a signed access token', async () => {
    const response = await signIn('password').expect(200);

    expect(response.body).toMatchObject({
      id: 'user-1',
      username: 'admin',
      fullName: 'Super Admin',
      role: 'SUPER_ADMIN',
      expiresIn: 28800,
    });
    expect(response.body.passwordHash).toBeUndefined();
    expect(jwtService.verify(response.body.accessToken).sub).toBe('user-1');
  });

  it('rejects invalid login credentials', () => signIn('wrong').expect(401));

  it('returns a five-minute cooldown and two remaining attempts on the third failure by default', async () => {
    const response = await signIn('wrong', {
      failedAttempts: 2, cooldownUntil: null, lockedAt: null,
    }).expect(429);
    expect(response.headers['retry-after']).toBe('300');
    expect(response.body).toMatchObject({
      code: 'LOGIN_COOLDOWN', retryAfterSeconds: 300, remainingAttempts: 2,
    });
    expect(response.body.accessToken).toBeUndefined();
  });

  it('returns a permanent lock even when the password is correct', async () => {
    const response = await signIn('password', {
      failedAttempts: 5, cooldownUntil: null, lockedAt: Date.now() - 1,
    }).expect(423);
    expect(response.body.code).toBe('ACCOUNT_LOCKED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('rejects missing and tampered access tokens', async () => {
    await request(app.getHttpServer()).get('/protected-test').expect(401);
    await request(app.getHttpServer())
      .get('/protected-test')
      .set('Authorization', 'Bearer invalid.token.value')
      .expect(401);
  });

  it('rejects expired access tokens', () => {
    const token = jwtService.sign(
      { sub: principal.id, username: principal.username },
      { expiresIn: -1 },
    );
    return request(app.getHttpServer())
      .get('/protected-test')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('rejects an existing token when its account becomes unavailable', async () => {
    const token = jwtService.sign({
      sub: principal.id,
      username: principal.username,
    });
    pool.execute.mockResolvedValueOnce([[principal]]).mockResolvedValueOnce([[]]);

    await request(app.getHttpServer())
      .get('/protected-test')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/protected-test')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });
});
