import { Body, ConflictException, Controller, Get, Injectable, Module, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import * as bcrypt from 'bcryptjs';
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.module';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common/auth';

export class RegisterDto {
  @IsEmail() email: string;
  @IsString() @MinLength(8) @MaxLength(72) password: string;
  @IsString() @MaxLength(60) firstName: string;
  @IsString() @MaxLength(60) lastName: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsIn(['ht', 'fr', 'en']) language?: string;
}
export class LoginDto {
  @IsEmail() email: string;
  @IsString() password: string;
}
export class RefreshDto {
  @IsString() refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(private db: PrismaService, private jwt: JwtService) {}

  private safe(u: any) { const { passwordHash, ...rest } = u; return rest; }

  private tokens(u: { id: string; role: string }) {
    return {
      accessToken: this.jwt.sign({ sub: u.id, role: u.role }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m' }),
      refreshToken: this.jwt.sign({ sub: u.id }, { secret: process.env.JWT_REFRESH_SECRET, expiresIn: '30d' }),
    };
  }

  async register(dto: RegisterDto) {
    const { password, ...rest } = dto;
    const email = dto.email.toLowerCase();
    if (await this.db.user.findUnique({ where: { email } })) throw new ConflictException('Email already registered');
    const user = await this.db.user.create({ data: { ...rest, email, passwordHash: await bcrypt.hash(password, 10) } });
    return { ...this.tokens(user), user: this.safe(user) };
  }

  async login(dto: LoginDto) {
    const user = await this.db.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) throw new UnauthorizedException('Invalid credentials');
    return { ...this.tokens(user), user: this.safe(user) };
  }

  async refresh(token: string) {
    try {
      const payload = this.jwt.verify(token, { secret: process.env.JWT_REFRESH_SECRET });
      const user = await this.db.user.findUnique({ where: { id: payload.sub } });
      if (!user) throw new Error('gone');
      return this.tokens(user);
    } catch {
      throw new UnauthorizedException();
    }
  }

  async me(id: string) {
    return this.safe(await this.db.user.findUnique({ where: { id } }));
  }
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}
  @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Post('refresh') refresh(@Body() dto: RefreshDto) { return this.auth.refresh(dto.refreshToken); }
  @UseGuards(JwtAuthGuard) @Get('me') me(@CurrentUser() u: AuthUser) { return this.auth.me(u.sub); }
}

@Module({ controllers: [AuthController], providers: [AuthService] })
export class AuthModule {}
