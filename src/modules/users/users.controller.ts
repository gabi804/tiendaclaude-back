import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { UsersService } from './users.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreateAddressDto } from './dto/create-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { UpdateUserAdminDto } from './dto/update-user-admin.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RoleName } from './entities/role.entity';
import { User } from './entities/user.entity';

@ApiTags('users')
@Controller()
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private usersService: UsersService) {}

  // ---------- Perfil propio ----------

  @Get('users/me')
  @ApiOperation({ summary: 'Obtener mi perfil' })
  getMe(@CurrentUser() user: User) {
    return plainToInstance(User, user);
  }

  @Patch('users/me')
  @ApiOperation({ summary: 'Actualizar mi perfil (nombre, teléfono)' })
  async updateMe(@CurrentUser() user: User, @Body() dto: UpdateProfileDto) {
    const updated = await this.usersService.updateProfile(user.id, dto);
    return plainToInstance(User, updated);
  }

  @Patch('users/me/password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cambiar mi contraseña' })
  changePassword(@CurrentUser() user: User, @Body() dto: ChangePasswordDto) {
    return this.usersService.changePassword(user.id, dto);
  }

  // ---------- Direcciones ----------

  @Get('users/me/addresses')
  @ApiOperation({ summary: 'Listar mis direcciones' })
  findMyAddresses(@CurrentUser() user: User) {
    return this.usersService.findMyAddresses(user.id);
  }

  @Post('users/me/addresses')
  @ApiOperation({ summary: 'Agregar una dirección' })
  addAddress(@CurrentUser() user: User, @Body() dto: CreateAddressDto) {
    return this.usersService.addAddress(user.id, dto);
  }

  @Patch('users/me/addresses/:id')
  @ApiOperation({ summary: 'Actualizar una dirección' })
  updateAddress(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.usersService.updateAddress(user.id, id, dto);
  }

  @Delete('users/me/addresses/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar una dirección' })
  removeAddress(@CurrentUser() user: User, @Param('id') id: string) {
    return this.usersService.removeAddress(user.id, id);
  }

  // ---------- Administración ----------

  @Get('admin/users')
  @UseGuards(RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Listar usuarios paginado (admin)' })
  findAll(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.usersService.findAllPaginated(Number(page) || 1, Number(limit) || 20);
  }

  @Patch('admin/users/:id')
  @UseGuards(RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Actualizar rol/estado de un usuario (admin)' })
  updateAsAdmin(@Param('id') id: string, @Body() dto: UpdateUserAdminDto) {
    return this.usersService.updateAsAdmin(id, dto);
  }

  @Delete('admin/users/:id')
  @UseGuards(RolesGuard)
  @Roles(RoleName.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar un usuario (admin)' })
  removeAsAdmin(@Param('id') id: string) {
    return this.usersService.removeAsAdmin(id);
  }
}
