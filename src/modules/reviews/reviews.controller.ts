import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RoleName } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';

@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private reviewsService: ReviewsService) {}

  @Get('products/:productId/reviews')
  @ApiOperation({ summary: 'Listar reseñas aprobadas de un producto' })
  findByProduct(
    @Param('productId') productId: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.reviewsService.findByProduct(productId, Number(page) || 1, Number(limit) || 10);
  }

  @Get('products/:productId/reviews/summary')
  @ApiOperation({ summary: 'Promedio y cantidad de reseñas de un producto' })
  getSummary(@Param('productId') productId: string) {
    return this.reviewsService.getAverageRating(productId);
  }

  @Post('products/:productId/reviews')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Dejar una reseña (requiere haber comprado el producto)' })
  create(
    @CurrentUser() user: User,
    @Param('productId') productId: string,
    @Body() dto: CreateReviewDto,
  ) {
    return this.reviewsService.create(user.id, productId, dto);
  }

  @Delete('reviews/:id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Eliminar mi propia reseña' })
  removeOwn(@CurrentUser() user: User, @Param('id') id: string) {
    return this.reviewsService.removeOwn(user.id, id);
  }

  // ---------- Admin ----------

  @Get('admin/reviews/pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Listar reseñas pendientes de moderación (admin)' })
  findPending() {
    return this.reviewsService.findPending();
  }

  @Patch('admin/reviews/:id/approval')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Aprobar o rechazar una reseña (admin)' })
  setApproval(@Param('id') id: string, @Body('isApproved') isApproved: boolean) {
    return this.reviewsService.setApproval(id, isApproved);
  }

  @Delete('admin/reviews/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Eliminar cualquier reseña (admin)' })
  removeAsAdmin(@Param('id') id: string) {
    return this.reviewsService.removeAsAdmin(id);
  }
}
