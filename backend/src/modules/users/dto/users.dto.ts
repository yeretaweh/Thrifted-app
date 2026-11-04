import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { API_DEPARTMENTS } from '../../../common/enums';
import { Clean, Lower } from '../../../common/text';
import { GH_GPS, GH_PHONE, GHANA_REGIONS, normalisePhone } from '../../../common/validation';

export class UpdateProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Clean()
  @IsString()
  @Length(2, 80)
  name?: string;

  @ApiPropertyOptional({ description: 'Empty string clears it.' })
  @IsOptional()
  @Transform(({ value }) => normalisePhone(value))
  @Matches(new RegExp(`${GH_PHONE.source}|^$`), { message: 'Enter a Ghanaian mobile number, e.g. 024 123 4567.' })
  phone?: string;
}

export class ChangeEmailDto {
  @ApiProperty()
  @Lower()
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email: string;

  @ApiProperty()
  @IsString()
  @MaxLength(128)
  password: string;
}

export class NotificationPrefsDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() messages?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() orderUpdates?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() priceDrops?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() promotions?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() email?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() sms?: boolean;
}

export class PreferencesDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() hideSoldOut?: boolean;

  @ApiPropertyOptional({ enum: [...API_DEPARTMENTS, 'all'] })
  @IsOptional()
  @IsIn([...API_DEPARTMENTS, 'all'])
  preferredDepartment?: (typeof API_DEPARTMENTS)[number] | 'all';
}

export class AddressDto {
  @ApiProperty({ example: 'Home' })
  @Clean()
  @IsString()
  @Length(1, 40)
  label: string;

  @ApiProperty()
  @Clean()
  @IsString()
  @Length(3, 80)
  fullName: string;

  @ApiProperty({ example: '0241234567' })
  @Transform(({ value }) => normalisePhone(value))
  @Matches(GH_PHONE, { message: 'Enter a Ghanaian mobile number, e.g. 024 123 4567.' })
  phone: string;

  @ApiProperty({ enum: GHANA_REGIONS })
  @IsIn(GHANA_REGIONS as unknown as string[], { message: 'Choose a region of Ghana.' })
  region: string;

  @ApiProperty()
  @Clean()
  @IsString()
  @Length(2, 80)
  city: string;

  @ApiProperty()
  @Clean()
  @IsString()
  @Length(5, 200)
  street: string;

  @ApiPropertyOptional({ example: 'GA-000-0000' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() || undefined : value))
  @Matches(GH_GPS, { message: 'Use the Ghana Post GPS format, e.g. GA-123-4567.' })
  gps?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateAddressDto {
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(1, 40) label?: string;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(3, 80) fullName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => normalisePhone(value))
  @Matches(GH_PHONE, { message: 'Enter a Ghanaian mobile number, e.g. 024 123 4567.' })
  phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(GHANA_REGIONS as unknown as string[]) region?: string;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(2, 80) city?: string;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(5, 200) street?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(new RegExp(`${GH_GPS.source}|^$`), { message: 'Use the Ghana Post GPS format, e.g. GA-123-4567.' })
  gps?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean;
}
