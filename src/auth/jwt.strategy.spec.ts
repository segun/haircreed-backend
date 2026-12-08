import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  const findActivePrincipal = jest.fn();
  let strategy: JwtStrategy;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    jest.clearAllMocks();
    strategy = new JwtStrategy({ findActivePrincipal } as unknown as AuthService);
  });

  it('returns a sanitized principal loaded from the database', async () => {
    findActivePrincipal.mockResolvedValue({
      id: 'user-1',
      username: 'admin',
      fullName: 'Super Admin',
      role: 'SUPER_ADMIN',
      passwordHash: 'must-not-leak',
    });

    await expect(
      strategy.validate({ sub: 'user-1', username: 'old-name' }),
    ).resolves.toEqual({
      id: 'user-1',
      username: 'admin',
      fullName: 'Super Admin',
      role: 'SUPER_ADMIN',
    });
    expect(findActivePrincipal).toHaveBeenCalledWith('user-1');
  });

  it('rejects a token when the account is unavailable', async () => {
    findActivePrincipal.mockResolvedValue(undefined);

    await expect(
      strategy.validate({ sub: 'deleted-user', username: 'admin' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
