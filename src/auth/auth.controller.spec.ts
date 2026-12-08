import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { UnauthorizedException } from '@nestjs/common';
import { Response } from 'express';

describe('AuthController', () => {
  let controller: AuthController;
  let service: AuthService;

  const mockAuthService = {
    validateUser: jest.fn(),
    createAccessToken: jest.fn(),
  };
  const response = { setHeader: jest.fn() } as unknown as Response;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: mockAuthService,
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('login', () => {
    it('should return a user object on successful login', async () => {
      const loginDto: LoginDto = { username: 'admin', password: 'password' };
      const user = { id: '1', username: 'admin', role: 'admin' };
      const token = { accessToken: 'signed-token', expiresIn: 28800 };
      mockAuthService.validateUser.mockResolvedValue({ kind: 'success', user });
      mockAuthService.createAccessToken.mockReturnValue(token);

      expect(await controller.login(loginDto, response)).toEqual({ ...user, ...token });
      expect(service.validateUser).toHaveBeenCalledWith(
        loginDto.username,
        loginDto.password,
      );
      expect(service.createAccessToken).toHaveBeenCalledWith(user);
    });

    it('should throw an UnauthorizedException on failed login', async () => {
      const loginDto: LoginDto = { username: 'admin', password: 'wrong' };
      mockAuthService.validateUser.mockResolvedValue({ kind: 'invalid' });

      await expect(controller.login(loginDto, response)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(service.validateUser).toHaveBeenCalledWith(
        loginDto.username,
        loginDto.password,
      );
    });
  });
});
