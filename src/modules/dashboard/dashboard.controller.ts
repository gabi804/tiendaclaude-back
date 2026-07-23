import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DashboardService} from './dashboard.service';
import type { SalesRange } from './dashboard.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { RoleName } from '../users/entities/role.entity';

@ApiTags('dashboard')
@Controller('dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.ADMIN)
export class DashboardController {
  constructor(private dashboardService: DashboardService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Tarjetas resumen: ingresos, pedidos, clientes, productos' })
  getSummary() {
    return this.dashboardService.getSummary();
  }

  @Get('sales')
  @ApiOperation({ summary: 'Serie de ventas en el tiempo (week | month | year)' })
  getSales(@Query('range') range?: SalesRange) {
    return this.dashboardService.getSalesOverTime(range ?? 'month');
  }

  @Get('top-products')
  @ApiOperation({ summary: 'Productos más vendidos' })
  getTopProducts(@Query('limit') limit?: number) {
    return this.dashboardService.getTopProducts(Number(limit) || 5);
  }

  @Get('orders-by-status')
  @ApiOperation({ summary: 'Cantidad de pedidos agrupados por estado' })
  getOrdersByStatus() {
    return this.dashboardService.getOrdersByStatus();
  }

  @Get('low-stock')
  @ApiOperation({ summary: 'Variantes con stock bajo (alerta de reposición)' })
  getLowStock(@Query('threshold') threshold?: number) {
    return this.dashboardService.getLowStock(Number(threshold) || 5);
  }
}
