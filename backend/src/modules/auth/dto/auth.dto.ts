import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { Clean, Lower } from '../../../common/text';
import { GH_PHONE, normalisePhone, PASSWORD, PASSWORD_MESSAGE } from '../../../common/validation';

export class ShopInputDto {
  @ApiProperty({ example: 'Sole Revival' })
  @Clean()
  @IsString()
  @Length(3, 60)
  name: string;

  @ApiProperty({ example: 'Osu, Accra' })
  @Clean()
  @IsString()
  @Length(3, 80)
  location: string;

  @ApiProperty({ example: 'Sneakers & streetwear' })
  @Clean()
  @IsString()
  @Length(3, 80)
  specialty: string;

  @ApiProperty({ enum: ['fashion', 'tech'] })
  @IsIn(['fashion', 'tech'])
  focus: 'fashion' | 'tech';
}

export class RegisterDto {
  @ApiProperty({ example: 'Demo Buyer' })
  @Clean()
  @IsString()
  @Length(2, 80)
  name: string;

  @ApiProperty({ example: 'ama@example.com' })
  @Lower()
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'DemoPassword123', description: PASSWORD_MESSAGE })
  @IsString()
  @Matches(PASSWORD, { message: PASSWORD_MESSAGE })
  password: string;

  @ApiPropertyOptional({ example: '0241234567' })
  @IsOptional()
  @Transform(({ value }) => normalisePhone(value) || undefined)
  @Matches(GH_PHONE, { message: 'Enter a Ghanaian mobile number, e.g. 024 123 4567.' })
  phone?: string;

  @ApiProperty({ enum: ['buyer', 'seller'], description: 'Admin accounts cannot be self-registered.' })
  @IsIn(['buyer', 'seller'])
  role: 'buyer' | 'seller';

  @ApiPropertyOptional({ type: ShopInputDto, description: 'Required for sellers.' })
  @ValidateIf((o: RegisterDto) => o.role === 'seller')
  @ValidateNested()
  @Type(() => ShopInputDto)
  shop?: ShopInputDto;
}

export class LoginDto {
  @ApiProperty()
  @Lower()
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ default: true, description: 'Keep me signed in for 30 days (otherwise until the browser closes, max 12 h).' })
  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

export class ForgotPasswordDto {
  @ApiProperty()
  @Lower()
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @Lower()
  @IsEmail()
  email: string;

  @ApiProperty({ example: '123456' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from the email.' })
  code: string;

  @ApiProperty()
  @IsString()
  @Matches(PASSWORD, { message: PASSWORD_MESSAGE })
  password: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MaxLength(128)
  current: string;

  @ApiProperty()
  @IsString()
  @Matches(PASSWORD, { message: PASSWORD_MESSAGE })
  next: string;
}

export class VerifyEmailDto {
  @ApiProperty()
  @IsString()
  @Length(20, 200)
  token: string;
}
