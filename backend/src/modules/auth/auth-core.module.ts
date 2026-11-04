import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PasswordService } from './password.service';

/** Token verification shared by the HTTP guard and the WebSocket gateway. */
@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [JwtAuthGuard, RolesGuard, PasswordService],
  exports: [JwtModule, JwtAuthGuard, RolesGuard, PasswordService],
})
export class AuthCoreModule {}
