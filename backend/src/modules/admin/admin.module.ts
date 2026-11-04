import { Module } from '@nestjs/common';
import { CommerceModule } from '../orders/commerce.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({ imports: [CommerceModule], controllers: [AdminController], providers: [AdminService] })
export class AdminModule {}
