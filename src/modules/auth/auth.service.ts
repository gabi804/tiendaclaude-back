import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { EmailsService } from '../emails/emails.service';
import { RefreshToken } from './entities/refresh-token.entity';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { User } from '../users/entities/user.entity';

const SALT_ROUNDS = 12;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private configService: ConfigService,
    private emailsService: EmailsService,
    @InjectRepository(RefreshToken)
    private refreshTokenRepo: Repository<RefreshToken>,
  ) { }

  async register(dto: RegisterDto): Promise<{ user: User; tokens: AuthTokens }> {
    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const user = await this.usersService.createCustomer({
      name: dto.name,
      email: dto.email,
      passwordHash,
      phone: dto.phone,
    });

    const tokens = await this.issueTokens(user);
    return { user, tokens };
  }

  async login(dto: LoginDto): Promise<{ user: User; tokens: AuthTokens }> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Cuenta desactivada');
    }

    const tokens = await this.issueTokens(user);
    return { user, tokens };
  }

  async refresh(userId: string, presentedRefreshToken: string): Promise<AuthTokens> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException('Usuario inválido');
    }

    const storedTokens = await this.refreshTokenRepo.find({
      where: { user: { id: userId }, revoked: false },
    });

    let matchedToken: RefreshToken | null = null;
    for (const stored of storedTokens) {
      if (await bcrypt.compare(presentedRefreshToken, stored.tokenHash)) {
        matchedToken = stored;
        break;
      }
    }

    if (!matchedToken || matchedToken.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }

    // Rotación: revocamos el token usado y emitimos uno nuevo
    matchedToken.revoked = true;
    await this.refreshTokenRepo.save(matchedToken);

    return this.issueTokens(user);
  }

  async logout(userId: string, presentedRefreshToken: string): Promise<void> {
    const storedTokens = await this.refreshTokenRepo.find({
      where: { user: { id: userId }, revoked: false },
    });

    for (const stored of storedTokens) {
      if (await bcrypt.compare(presentedRefreshToken, stored.tokenHash)) {
        stored.revoked = true;
        await this.refreshTokenRepo.save(stored);
        break;
      }
    }
  }

  /**
   * Por seguridad, esto SIEMPRE responde éxito, exista o no ese email en la base.
   * Si reveláramos "ese email no existe", cualquiera podría usar este endpoint
   * para averiguar qué emails están registrados.
   */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (!user) return;

    const expirationSeconds = this.configService.get<number>('passwordReset.expirationSeconds', 1800);

    const token = this.jwtService.sign(
      { sub: user.id, purpose: 'password-reset' },
      {
        secret: this.configService.getOrThrow<string>('passwordReset.secret'),
        expiresIn: expirationSeconds,
      },
    );

    const frontendUrl = this.configService.get<string>('frontendUrl');
    const resetUrl = `${frontendUrl}/reset-password?token=${token}`;

    await this.emailsService.sendPasswordReset(user.email, resetUrl, Math.floor(expirationSeconds / 60));
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    let payload: { sub: string; purpose: string };
    try {
      payload = this.jwtService.verify(token, {
        secret: this.configService.getOrThrow<string>('passwordReset.secret'),
      });
    } catch {
      throw new UnauthorizedException('El link para recuperar la contraseña es inválido o expiró');
    }

    if (payload.purpose !== 'password-reset') {
      throw new UnauthorizedException('Token inválido');
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user) throw new NotFoundException('Usuario no encontrado');

    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await this.usersService.setPasswordHash(user.id, passwordHash);

    // Al resetear la contraseña, revocamos todas las sesiones activas por seguridad
    // (si alguien más tenía acceso a la cuenta, esto lo saca).
    await this.refreshTokenRepo.update({ user: { id: user.id }, revoked: false }, { revoked: true });
  }
  /**
     * Uso interno: lo usa OrdersService para loguear automáticamente a un
     * comprador invitado justo después de crearle una cuenta liviana en el checkout.
     */
  async issueTokensForUser(user: User): Promise<AuthTokens> {
    return this.issueTokens(user);
  }

  private async issueTokens(user: User): Promise<AuthTokens> {
    const payload = { sub: user.id, email: user.email };

    const accessExpirationSeconds = this.configService.get<number>(
      'jwt.accessExpirationSeconds',
      900,
    );
    const refreshExpirationSeconds = this.configService.get<number>(
      'jwt.refreshExpirationSeconds',
      604800,
    );

    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.getOrThrow<string>('jwt.accessSecret'),
      expiresIn: accessExpirationSeconds,
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.getOrThrow<string>('jwt.refreshSecret'),
      expiresIn: refreshExpirationSeconds,
    });

    const refreshTokenHash = await bcrypt.hash(refreshToken, SALT_ROUNDS);
    const expiresAt = new Date(Date.now() + refreshExpirationSeconds * 1000);

    await this.refreshTokenRepo.save(
      this.refreshTokenRepo.create({
        user,
        tokenHash: refreshTokenHash,
        expiresAt,
        revoked: false,
      }),
    );

    return { accessToken, refreshToken };
  }
}
