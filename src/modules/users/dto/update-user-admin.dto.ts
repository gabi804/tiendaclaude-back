import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { RoleName } from '../entities/role.entity';

export class UpdateUserAdminDto {
  @ApiProperty({ enum: RoleName, required: false })
  @IsOptional()
  @IsEnum(RoleName)
  role?: RoleName;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
