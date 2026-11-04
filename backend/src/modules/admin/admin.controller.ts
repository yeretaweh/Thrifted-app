import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, Roles } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { orderNumberParam } from '../orders/orders.controller';
import { ProductIdPipe } from '../catalog/product-id.pipe';
import { AdminCancelDto, AdminSearchDto, CreateCategoryDto, ModerateProductDto, PromotionDto, ResolveReportDto, UpdateCategoryDto, UserStatusDto, VerifySellerDto } from './admin.dto';
import { AdminService } from './admin.service';

@ApiTags('Admin')
@ApiBearerAuth()
@Roles('admin')
@Controller({ path: 'admin', version: '1' })
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Marketplace health: users, listings, GMV, pending payments, open reports, failed refunds' })
  overview() {
    return this.admin.overview();
  }

  @Get('users')
  users(@Query() q: AdminSearchDto) {
    return this.admin.users(q);
  }

  @Patch('users/:id/status')
  @ApiOperation({ summary: 'Suspend or reactivate an account (suspension signs it out everywhere at once)' })
  userStatus(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UserStatusDto) {
    return this.admin.setUserStatus(user, id, dto.status, dto.reason);
  }

  @Patch('sellers/:id/verification')
  verifySeller(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: VerifySellerDto) {
    if (!/^[a-z0-9-]{1,60}$/.test(id)) throw Errors.notFound('Shop');
    return this.admin.verifySeller(user, id, dto.verified);
  }

  @Get('products')
  products(@Query() q: AdminSearchDto) {
    return this.admin.products(q);
  }

  @Post('products/:id/moderate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove a listing from the marketplace, or restore it (as paused)' })
  moderate(@CurrentUser() user: AuthUser, @Param('id', ProductIdPipe) id: string, @Body() dto: ModerateProductDto) {
    return this.admin.moderateProduct(user, id, dto.action, dto.note);
  }

  @Get('orders')
  orders(@Query() q: AdminSearchDto) {
    return this.admin.orders(q);
  }

  @Get('orders/:number')
  order(@Param('number') number: string) {
    return this.admin.order(orderNumberParam(number));
  }

  @Post('orders/:number/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel any undelivered order; restocks and refunds' })
  cancel(@CurrentUser() user: AuthUser, @Param('number') number: string, @Body() dto: AdminCancelDto) {
    return this.admin.cancelOrder(user, orderNumberParam(number), dto.reason);
  }

  @Post('orders/:number/refund')
  @HttpCode(200)
  @ApiOperation({ summary: 'Retry failed refunds for a cancelled order' })
  refund(@CurrentUser() user: AuthUser, @Param('number') number: string) {
    return this.admin.retryRefunds(user, orderNumberParam(number));
  }

  @Get('payments')
  @ApiOperation({ summary: 'Transaction monitor (meta.totals by status)' })
  payments(@Query() q: AdminSearchDto) {
    return this.admin.payments(q);
  }

  @Get('payment-events')
  paymentEvents(@Query() q: AdminSearchDto) {
    return this.admin.paymentEvents(q);
  }

  @Get('reports')
  reports(@Query() q: AdminSearchDto) {
    return this.admin.reports(q);
  }

  @Patch('reports/:id')
  resolve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveReportDto) {
    return this.admin.resolveReport(user, id, dto.status, dto.resolutionNote);
  }

  @Post('categories')
  createCategory(@CurrentUser() user: AuthUser, @Body() dto: CreateCategoryDto) {
    return this.admin.createCategory(user, dto);
  }

  @Patch('categories/:id')
  updateCategory(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateCategoryDto) {
    return this.admin.updateCategory(user, id, dto);
  }

  @Delete('categories/:id')
  @HttpCode(204)
  async deleteCategory(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    await this.admin.deleteCategory(user, id);
  }

  @Get('promotions')
  promotions() {
    return this.admin.promotions();
  }

  @Post('promotions')
  createPromotion(@CurrentUser() user: AuthUser, @Body() dto: PromotionDto) {
    return this.admin.savePromotion(user, dto);
  }

  @Patch('promotions/:id')
  updatePromotion(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PromotionDto) {
    return this.admin.savePromotion(user, dto, id);
  }

  @Get('audit-logs')
  auditLogs(@Query() q: AdminSearchDto) {
    return this.admin.auditLogs(q);
  }
}
