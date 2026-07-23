import { Body, Controller, Headers, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private paymentsService: PaymentsService) {}

  @Post('preference/:orderId')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Crear la preferencia de pago de Mercado Pago para un pedido' })
  createPreference(@CurrentUser() user: User, @Param('orderId') orderId: string) {
    return this.paymentsService.createPreference(user.id, orderId);
  }

  /**
   * Endpoint público: lo llama Mercado Pago, no el frontend.
   * No lleva JwtAuthGuard — la seguridad acá es la verificación de firma HMAC.
   */
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Webhook de Mercado Pago (uso interno de MP)' })
  async webhook(
    @Body() body: { type?: string; action?: string; data?: { id: string } },
    @Query('data.id') dataIdFromQuery: string | undefined,
    @Headers('x-signature') xSignature: string | undefined,
    @Headers('x-request-id') xRequestId: string | undefined,
  ) {
    const dataId = body.data?.id ?? dataIdFromQuery;
    const type = body.type;

    if (!dataId || !type) return { received: true };

    this.paymentsService.verifyWebhookSignature(xSignature, xRequestId, dataId);
    await this.paymentsService.handleWebhook(dataId, type);

    return { received: true };
  }
}
