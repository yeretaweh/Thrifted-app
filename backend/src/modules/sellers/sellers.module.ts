import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module';
import { SellersController } from './sellers.controller';
import { SellersService } from './sellers.service';

@Module({ imports: [MessagingModule], controllers: [SellersController], providers: [SellersService], exports: [SellersService] })
export class SellersModule {}
