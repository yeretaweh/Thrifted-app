import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, CurrentUser, Roles } from '../../common/decorators';
import { Clean, CleanMultiline } from '../../common/text';
import { MessagingService } from './messaging.service';

class StartConversationDto {
  @ApiProperty({ example: 'sole-revival' }) @IsString() @Matches(/^[a-z0-9-]{1,60}$/) sellerId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[a-z0-9-]{1,80}$/) productId?: string;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @MaxLength(160) subject?: string;
  @ApiProperty() @CleanMultiline() @IsString() @Length(1, 2000) body: string;
}

class SendMessageDto {
  @ApiProperty() @CleanMultiline() @IsString() @Length(1, 2000) body: string;
}

class FindDto {
  @ApiProperty() @IsString() @Matches(/^[a-z0-9-]{1,60}$/) sellerId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[a-z0-9-]{1,80}$/) productId?: string;
}

class HistoryDto {
  @ApiPropertyOptional({ description: 'Load messages older than this ISO time' }) @IsOptional() @Type(() => Date) @IsDate() before?: Date;
  @ApiPropertyOptional({ default: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

@ApiTags('Messages')
@ApiBearerAuth()
@Roles('buyer', 'seller')
@Controller({ path: 'conversations', version: '1' })
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  @ApiOperation({ summary: 'My conversations, most recent first, with the last message and unread count' })
  list(@CurrentUser() user: AuthUser) {
    return this.messaging.list(user);
  }

  @Get('unread-count')
  async unread(@CurrentUser() user: AuthUser) {
    return { unread: await this.messaging.unreadCount(user) };
  }

  @Get('find')
  @Roles('buyer')
  @ApiOperation({ summary: 'My existing thread with a shop (about a product), or null' })
  find(@CurrentUser() user: AuthUser, @Query() q: FindDto) {
    return this.messaging.find(user, q.sellerId, q.productId);
  }

  @Post()
  @Roles('buyer')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Message a shop (creates or continues the thread)' })
  start(@CurrentUser() user: AuthUser, @Body() dto: StartConversationDto) {
    return this.messaging.start(user, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'A conversation with message history (paginate with ?before=)' })
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: HistoryDto) {
    return this.messaging.get(user, id, q);
  }

  @Post(':id/messages')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  send(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendMessageDto) {
    return this.messaging.send(user, id, dto.body);
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.messaging.markRead(user, id);
  }
}
