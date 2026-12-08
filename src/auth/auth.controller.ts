import {
  Controller,
  Post,
  Body,
  UnauthorizedException,
  HttpCode,
  HttpException,
  HttpStatus,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { Public } from './public.decorator';

@Controller('/api/v1/auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  @Public()
  @HttpCode(200)
  async login(@Body() loginDto: LoginDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.authService.validateUser(
      loginDto.username,
      loginDto.password,
    );
    switch (result.kind) {
      case 'success':
        return { ...result.user, ...this.authService.createAccessToken(result.user) };
      case 'cooldown':
        response.setHeader('Retry-After', result.retryAfterSeconds);
        throw new HttpException({
          code: 'LOGIN_COOLDOWN',
          message: 'Sign-in is temporarily paused after too many incorrect passwords.',
          retryAfterSeconds: result.retryAfterSeconds,
          remainingAttempts: result.remainingAttempts,
        }, HttpStatus.TOO_MANY_REQUESTS);
      case 'locked':
        throw new HttpException({
          code: 'ACCOUNT_LOCKED',
          message: 'This account is permanently locked. Contact your administrator for help.',
        }, 423);
      case 'invalid':
        throw new UnauthorizedException({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid username or password.',
          remainingAttempts: result.remainingAttempts,
        });
    }
  }
}
