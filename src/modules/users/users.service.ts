import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from './entities/user.entity';
import { Role, RoleName } from './entities/role.entity';
import { Address } from './entities/address.entity';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreateAddressDto } from './dto/create-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { UpdateUserAdminDto } from './dto/update-user-admin.dto';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { randomBytes } from 'crypto';

const SALT_ROUNDS = 12;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private usersRepo: Repository<User>,
    @InjectRepository(Role) private rolesRepo: Repository<Role>,
    @InjectRepository(Address) private addressesRepo: Repository<Address>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepo.findOne({ where: { email }, relations: { role: true } });
  }

  findById(id: string): Promise<User | null> {
    return this.usersRepo.findOne({ where: { id }, relations: { role: true } });
  }

  async createCustomer(data: {
    name: string;
    email: string;
    passwordHash: string;
    phone?: string;
  }): Promise<User> {
    const existing = await this.findByEmail(data.email);
    if (existing) {
      throw new ConflictException('Ya existe una cuenta con ese email');
    }

    let role = await this.rolesRepo.findOne({ where: { name: RoleName.CUSTOMER } });
    if (!role) {
      role = await this.rolesRepo.save(this.rolesRepo.create({ name: RoleName.CUSTOMER }));
    }

    const user = this.usersRepo.create({
      name: data.name,
      email: data.email,
      passwordHash: data.passwordHash,
      phone: data.phone ?? null,
      role,
    });

    return this.usersRepo.save(user);
  }

  /**
   * Usado por el checkout de invitado: si ya existe una cuenta con ese email,
   * el pedido se asocia a esa cuenta existente (no se pisa nada de ella). Si no
   * existe, se crea una cuenta "liviana" con una contraseña aleatoria que nadie
   * conoce todavía — el comprador puede definir una propia más adelante usando
   * "Olvidé mi contraseña" con ese mismo email.
   */
  async findOrCreateGuest(data: { name: string; email: string; phone?: string }): Promise<User> {
    const existing = await this.findByEmail(data.email);
    if (existing) return existing;

    const randomPassword = randomBytes(32).toString('hex');
    const passwordHash = await bcrypt.hash(randomPassword, SALT_ROUNDS);

    return this.createCustomer({
      name: data.name,
      email: data.email,
      passwordHash,
      phone: data.phone,
    });
  }

  // ---------- Perfil propio ----------

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<User> {
    const user = await this.getOrThrow(userId);
    if (dto.name !== undefined) user.name = dto.name;
    if (dto.phone !== undefined) user.phone = dto.phone;
    return this.usersRepo.save(user);
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.getOrThrow(userId);

    const matches = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!matches) throw new UnauthorizedException('La contraseña actual no es correcta');

    user.passwordHash = await bcrypt.hash(dto.newPassword, SALT_ROUNDS);
    await this.usersRepo.save(user);
  }

  /** Usado por AuthService.resetPassword — no requiere la contraseña actual (viene de un token de email). */
  async setPasswordHash(userId: string, passwordHash: string): Promise<void> {
    await this.usersRepo.update({ id: userId }, { passwordHash });
  }

  // ---------- Direcciones ----------

  findMyAddresses(userId: string): Promise<Address[]> {
    return this.addressesRepo.find({
      where: { user: { id: userId } },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
  }

  async addAddress(userId: string, dto: CreateAddressDto): Promise<Address> {
    if (dto.isDefault) {
      await this.addressesRepo.update({ user: { id: userId } }, { isDefault: false });
    }

    const address = this.addressesRepo.create({
      user: { id: userId } as any,
      street: dto.street,
      number: dto.number ?? null,
      floorApt: dto.floorApt ?? null,
      city: dto.city,
      province: dto.province,
      postalCode: dto.postalCode,
      country: dto.country ?? 'Argentina',
      isDefault: dto.isDefault ?? false,
    });

    return this.addressesRepo.save(address);
  }

  async updateAddress(userId: string, addressId: string, dto: UpdateAddressDto): Promise<Address> {
    const address = await this.addressesRepo.findOne({
      where: { id: addressId, user: { id: userId } },
    });
    if (!address) throw new NotFoundException('Dirección no encontrada');

    if (dto.isDefault) {
      await this.addressesRepo.update({ user: { id: userId } }, { isDefault: false });
    }

    Object.assign(address, {
      ...(dto.street !== undefined && { street: dto.street }),
      ...(dto.number !== undefined && { number: dto.number }),
      ...(dto.floorApt !== undefined && { floorApt: dto.floorApt }),
      ...(dto.city !== undefined && { city: dto.city }),
      ...(dto.province !== undefined && { province: dto.province }),
      ...(dto.postalCode !== undefined && { postalCode: dto.postalCode }),
      ...(dto.country !== undefined && { country: dto.country }),
      ...(dto.isDefault !== undefined && { isDefault: dto.isDefault }),
    });

    return this.addressesRepo.save(address);
  }

  async removeAddress(userId: string, addressId: string): Promise<void> {
    const address = await this.addressesRepo.findOne({
      where: { id: addressId, user: { id: userId } },
    });
    if (!address) throw new NotFoundException('Dirección no encontrada');
    await this.addressesRepo.remove(address);
  }

  // ---------- Administración ----------

  async findAllPaginated(page = 1, limit = 20): Promise<PaginatedResult<User>> {
    const [data, total] = await this.usersRepo.findAndCount({
      relations: { role: true },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async updateAsAdmin(userId: string, dto: UpdateUserAdminDto): Promise<User> {
    const user = await this.getOrThrow(userId);

    if (dto.role) {
      let role = await this.rolesRepo.findOne({ where: { name: dto.role } });
      if (!role) role = await this.rolesRepo.save(this.rolesRepo.create({ name: dto.role }));
      user.role = role;
    }

    if (dto.isActive !== undefined) user.isActive = dto.isActive;

    return this.usersRepo.save(user);
  }

  async removeAsAdmin(userId: string): Promise<void> {
    const user = await this.getOrThrow(userId);
    if (user.role.name === RoleName.ADMIN) {
      const adminCount = await this.usersRepo.count({ where: { role: { name: RoleName.ADMIN } } });
      if (adminCount <= 1) {
        throw new BadRequestException('No podés eliminar al único administrador restante');
      }
    }
    await this.usersRepo.remove(user);
  }

  private async getOrThrow(userId: string): Promise<User> {
    const user = await this.findById(userId);
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return user;
  }
}

