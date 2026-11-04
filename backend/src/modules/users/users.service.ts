import { Injectable } from '@nestjs/common';
import { Department } from '@prisma/client';
import { Errors } from '../../common/errors';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import { ImagesService } from '../uploads/images.service';
import { AddressDto, ChangeEmailDto, NotificationPrefsDto, PreferencesDto, UpdateAddressDto, UpdateProfileDto } from './dto/users.dto';
import { toAddressDto, toMeDto, userInclude } from './user.mapper';

const MAX_ADDRESSES = 10;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly images: ImagesService,
  ) {}

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: userInclude });
    if (!user) throw Errors.notFound('Account');
    return toMeDto(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    await this.prisma.user.update({ where: { id: userId }, data: { name: dto.name, phone: dto.phone === '' ? null : dto.phone } });
    return this.me(userId);
  }

  /** Requires the current password; the new address must be verified again. */
  async changeEmail(userId: string, dto: ChangeEmailDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (dto.email === user.email) return this.me(userId);
    if (!(await this.passwords.verify(user.passwordHash, dto.password))) throw Errors.badRequest('WRONG_PASSWORD', 'Your current password is incorrect.');
    const taken = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (taken) throw Errors.conflict('EMAIL_TAKEN', 'That email is already in use.');
    await this.prisma.user.update({ where: { id: userId }, data: { email: dto.email, emailVerifiedAt: null } });
    return this.me(userId);
  }

  async setAvatar(userId: string, file: Express.Multer.File) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { sellerProfile: true } });
    const stored = await this.images.storeAvatar(userId, file);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { avatarUrl: stored.url } });
      // A seller's account photo is also their shop logo.
      if (user.sellerProfile) await tx.sellerProfile.update({ where: { id: user.sellerProfile.id }, data: { avatarUrl: stored.url } });
    });
    await this.images.removeByUrl(user.avatarUrl);
    return this.me(userId);
  }

  async removeAvatar(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { sellerProfile: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { avatarUrl: null } });
      if (user.sellerProfile) await tx.sellerProfile.update({ where: { id: user.sellerProfile.id }, data: { avatarUrl: null } });
    });
    await this.images.removeByUrl(user.avatarUrl);
    return this.me(userId);
  }

  async updateNotifications(userId: string, dto: NotificationPrefsDto) {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        notifyMessages: dto.messages,
        notifyOrderUpdates: dto.orderUpdates,
        notifyPriceDrops: dto.priceDrops,
        notifyPromotions: dto.promotions,
        channelEmail: dto.email,
        channelSms: dto.sms,
      },
    });
    return this.me(userId);
  }

  async updatePreferences(userId: string, dto: PreferencesDto) {
    const preferredDepartment = dto.preferredDepartment === undefined ? undefined : dto.preferredDepartment === 'all' ? null : (dto.preferredDepartment as Department);
    await this.prisma.buyerProfile.upsert({
      where: { userId },
      create: { userId, hideSoldOut: dto.hideSoldOut ?? false, preferredDepartment: preferredDepartment ?? null },
      update: { hideSoldOut: dto.hideSoldOut, preferredDepartment },
    });
    return this.me(userId);
  }

  // ── Addresses ───────────────────────────────────────────────

  async addresses(userId: string) {
    const list = await this.prisma.address.findMany({ where: { userId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
    return list.map(toAddressDto);
  }

  async createAddress(userId: string, dto: AddressDto) {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.address.count({ where: { userId } });
      if (count >= MAX_ADDRESSES) throw Errors.badRequest('ADDRESS_LIMIT', `You can save up to ${MAX_ADDRESSES} addresses.`);
      const makeDefault = dto.isDefault || count === 0;
      if (makeDefault) await tx.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      return toAddressDto(await tx.address.create({ data: { ...dto, userId, isDefault: makeDefault } }));
    });
  }

  async updateAddress(userId: string, id: string, dto: UpdateAddressDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.ownAddress(tx, userId, id);
      if (dto.isDefault) await tx.address.updateMany({ where: { userId, isDefault: true, NOT: { id } }, data: { isDefault: false } });
      const { isDefault, gps, ...rest } = dto;
      return toAddressDto(
        await tx.address.update({ where: { id }, data: { ...rest, ...(gps !== undefined ? { gps: gps || null } : {}), ...(isDefault ? { isDefault: true } : {}) } }),
      );
    });
  }

  async deleteAddress(userId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const a = await this.ownAddress(tx, userId, id);
      await tx.address.delete({ where: { id } });
      if (a.isDefault) {
        const next = await tx.address.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } });
        if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    });
  }

  async setDefaultAddress(userId: string, id: string) {
    await this.updateAddress(userId, id, { isDefault: true });
    return this.addresses(userId);
  }

  /** 404 (not 403) for other users' addresses so ids can't be probed. */
  private async ownAddress(tx: Tx, userId: string, id: string) {
    const a = await tx.address.findFirst({ where: { id, userId } });
    if (!a) throw Errors.notFound('Address');
    return a;
  }
}
