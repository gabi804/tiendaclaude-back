import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CartService } from './cart.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';
import { ApplyCouponDto } from './dto/apply-coupon.dto';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GuestSessionToken } from '../../common/decorators/guest-session-token.decorator';
import { User } from '../users/entities/user.entity';

@ApiTags('cart')
@ApiHeader({
  name: 'x-session-token',
  required: false,
  description: 'Requerido solo para invitados sin sesión iniciada',
})
@Controller('cart')
@UseGuards(OptionalJwtAuthGuard)
export class CartController {
  constructor(private cartService: CartService) {}

  @Get()
  @ApiOperation({ summary: 'Obtener el carrito actual con totales' })
  getCart(@CurrentUser() user: User | null, @GuestSessionToken() sessionToken?: string) {
    return this.cartService
      .getOrCreateCart(user?.id ?? null, sessionToken)
      .then((cart) => this.cartService.getTotalsFor(cart.id));
  }

  @Post('items')
  @ApiOperation({ summary: 'Agregar un ítem al carrito' })
  addItem(
    @CurrentUser() user: User | null,
    @GuestSessionToken() sessionToken: string | undefined,
    @Body() dto: AddCartItemDto,
  ) {
    return this.cartService.addItem(user?.id ?? null, sessionToken, dto);
  }

  @Patch('items/:itemId')
  @ApiOperation({ summary: 'Actualizar la cantidad de un ítem' })
  updateItem(
    @CurrentUser() user: User | null,
    @GuestSessionToken() sessionToken: string | undefined,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.cartService.updateItemQuantity(user?.id ?? null, sessionToken, itemId, dto.quantity);
  }

  @Delete('items/:itemId')
  @ApiOperation({ summary: 'Eliminar un ítem del carrito' })
  removeItem(
    @CurrentUser() user: User | null,
    @GuestSessionToken() sessionToken: string | undefined,
    @Param('itemId') itemId: string,
  ) {
    return this.cartService.removeItem(user?.id ?? null, sessionToken, itemId);
  }

  @Delete()
  @ApiOperation({ summary: 'Vaciar el carrito' })
  clear(@CurrentUser() user: User | null, @GuestSessionToken() sessionToken?: string) {
    return this.cartService.clear(user?.id ?? null, sessionToken);
  }

  @Post('coupon')
  @ApiOperation({ summary: 'Aplicar un cupón al carrito' })
  applyCoupon(
    @CurrentUser() user: User | null,
    @GuestSessionToken() sessionToken: string | undefined,
    @Body() dto: ApplyCouponDto,
  ) {
    return this.cartService.applyCoupon(user?.id ?? null, sessionToken, dto.code);
  }

  @Delete('coupon')
  @ApiOperation({ summary: 'Quitar el cupón aplicado' })
  removeCoupon(@CurrentUser() user: User | null, @GuestSessionToken() sessionToken?: string) {
    return this.cartService.removeCoupon(user?.id ?? null, sessionToken);
  }

  @Post('merge')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Fusionar el carrito de invitado (por session token) con el del usuario recién logueado',
  })
  merge(@CurrentUser() user: User, @GuestSessionToken() sessionToken: string) {
    return this.cartService.mergeGuestCartIntoUser(user.id, sessionToken);
  }
}
