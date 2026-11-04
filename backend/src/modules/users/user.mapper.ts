import { Address, BuyerProfile, SellerProfile, User } from '@prisma/client';

export type UserWithProfile = User & { addresses: Address[]; buyerProfile: BuyerProfile | null; sellerProfile: Pick<SellerProfile, 'id'> | null };

export const userInclude = {
  addresses: { orderBy: [{ isDefault: 'desc' as const }, { createdAt: 'asc' as const }] },
  buyerProfile: true,
  sellerProfile: { select: { id: true } },
};

export const toAddressDto = (a: Address) => ({
  id: a.id,
  label: a.label,
  fullName: a.fullName,
  phone: a.phone,
  region: a.region,
  city: a.city,
  street: a.street,
  gps: a.gps ?? undefined,
  isDefault: a.isDefault,
});

/** The signed-in user's own view of their account. Never includes hashes or token state. */
export function toMeDto(u: UserWithProfile) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    phone: u.phone ?? '',
    avatar: u.avatarUrl ?? undefined,
    role: u.role,
    sellerId: u.sellerProfile?.id,
    emailVerified: !!u.emailVerifiedAt,
    createdAt: u.createdAt.toISOString(),
    addresses: u.addresses.map(toAddressDto),
    notifications: {
      messages: u.notifyMessages,
      orderUpdates: u.notifyOrderUpdates,
      priceDrops: u.notifyPriceDrops,
      promotions: u.notifyPromotions,
      email: u.channelEmail,
      sms: u.channelSms,
    },
    preferences: {
      hideSoldOut: u.buyerProfile?.hideSoldOut ?? false,
      preferredDepartment: u.buyerProfile?.preferredDepartment ?? 'all',
    },
  };
}

export type MeDto = ReturnType<typeof toMeDto>;
