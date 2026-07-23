import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsUUID } from 'class-validator';
import { ShippingMethod } from '../entities/order.entity';

export class CreateOrderDto {
  @ApiProperty({ description: 'ID de una dirección ya guardada del usuario' })
  @IsUUID()
  addressId!: string;

  @ApiProperty({ enum: ShippingMethod })
  @IsEnum(ShippingMethod)
  shippingMethod!: ShippingMethod;
}
