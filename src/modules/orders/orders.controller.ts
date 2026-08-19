import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { QueryOrdersDto } from './dto/query-orders.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RoleName } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { CreateGuestOrderDto } from './dto/create-guest-order.dto';

@ApiTags('orders')
@Controller('orders')
// OJO: el guard NO va acá a nivel de clase — si no, "guest" (que tiene que ser
// público) también quedaría exigiendo sesión, sin poder evitarlo por método.
export class OrdersController {
  constructor(private ordersService: OrdersService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Crear pedido a partir del carrito actual (checkout con sesión iniciada)' })
  create(@CurrentUser() user: User, @Body() dto: CreateOrderDto) {
    return this.ordersService.createFromCart(user.id, dto);
  }

  @Post('guest')
  @ApiOperation({ summary: 'Checkout sin registro previo (crea una cuenta liviana y loguea automáticamente)' })
  createGuest(
    @Headers('x-session-token') sessionToken: string,
    @Body() dto: CreateGuestOrderDto,
  ) {
    return this.ordersService.createGuestOrder(sessionToken, dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Listar mis pedidos' })
  findMine(@CurrentUser() user: User, @Query() query: QueryOrdersDto) {
    return this.ordersService.findMine(user.id, query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Detalle de uno de mis pedidos' })
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.ordersService.findOneForUser(user.id, id);
  }

  // ---------- Administración ----------

  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Listar todos los pedidos, con filtro por estado (admin)' })
  findAllAdmin(@Query() query: QueryOrdersDto) {
    return this.ordersService.findAllForAdmin(query);
  }

  @Get('admin/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Detalle de cualquier pedido (admin)' })
  findOneAdmin(@Param('id') id: string) {
    return this.ordersService.findOneForAdmin(id);
  }

  @Patch('admin/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Actualizar estado y/o tracking de un pedido (admin)' })
  updateStatus(@Param('id') id: string, @Body() dto: UpdateOrderStatusDto) {
    return this.ordersService.updateStatus(id, dto.status, dto.trackingNumber);
  }
}
