import { Body, Controller, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { Public } from '../common/auth.types';

const COOKIE = 'tf_refresh';
const opts = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/api/v1/auth', maxAge: 7 * 24 * 3600 * 1000 };

@Public()
@Controller('api/v1/auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('register')
  async register(@Body() b: any, @Res({ passthrough: true }) res: Response) {
    const t = await this.auth.register(b.tenantName, b.email, b.password);
    res.cookie(COOKIE, t.refreshToken, opts);
    return { accessToken: t.accessToken };
  }

  @Post('login') @HttpCode(200)
  async login(@Body() b: any, @Res({ passthrough: true }) res: Response) {
    const t = await this.auth.login(b.email, b.password);
    res.cookie(COOKIE, t.refreshToken, opts);
    return { accessToken: t.accessToken };
  }

  @Post('refresh') @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tok = req.cookies?.[COOKIE];
    if (!tok) throw new UnauthorizedException();
    try {
      const t = await this.auth.refresh(tok);
      res.cookie(COOKIE, t.refreshToken, opts);
      return { accessToken: t.accessToken };
    } catch (e) { res.clearCookie(COOKIE, { path: opts.path }); throw e; }
  }

  @Post('logout') @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[COOKIE]);
    res.clearCookie(COOKIE, { path: opts.path });
  }
}
