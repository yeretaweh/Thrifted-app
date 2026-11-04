import { Inject, Injectable, Logger } from '@nestjs/common';
import { Condition, Department, Prisma, ProductStatus, SizeSystem } from '@prisma/client';
import { AuthUser } from '../../common/decorators';
import { fromApi } from '../../common/enums';
import { Errors } from '../../common/errors';
import { slugify } from '../../common/ids';
import { formatCedis, toMinor } from '../../common/money';
import { Page } from '../../common/pagination';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ImagesService } from '../uploads/images.service';
import { CategoriesService } from './categories.service';
import { CreateProductDto, SellerProductsQueryDto, UpdateProductDto, VariantInputDto } from './dto/product.dto';
import { productInclude, ProductWithRelations, searchDocument, toProductDto } from './product.mapper';
import { colorHex, COLORS, SIZE_RANGES, specKey } from './taxonomy';

/** Public catalogue snapshot cap; past this, clients should page through /products instead. */
const CATALOG_LIMIT = 2000;
const LOW_STOCK = 2;

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: CategoriesService,
    private readonly images: ImagesService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ── Reading ─────────────────────────────────────────────────

  /** Live listings from active sellers. */
  private readonly publicWhere: Prisma.ProductWhereInput = { status: 'active', seller: { user: { status: 'active' } } };

  async catalog() {
    const rows = await this.prisma.product.findMany({ where: this.publicWhere, include: productInclude, orderBy: { listedAt: 'desc' }, take: CATALOG_LIMIT });
    return rows.map(toProductDto);
  }

  /** Anyone can see a live listing; paused, draft, archived or removed ones only their seller and admins. */
  async getVisible(id: string, viewer?: AuthUser) {
    const p = await this.prisma.product.findUnique({ where: { id }, include: { ...productInclude, seller: { include: { user: { select: { status: true } } } } } });
    if (!p) throw Errors.notFound('Product');
    const live = p.status === 'active' && p.seller.user.status === 'active';
    if (!live && !this.canManage(viewer, p.sellerId)) throw Errors.notFound('Product');
    return toProductDto(p);
  }

  async forSeller(sellerId: string, q: SellerProductsQueryDto) {
    const where: Prisma.ProductWhereInput = { sellerId };
    switch (q.status) {
      case 'active': case 'paused': case 'draft': case 'archived': case 'removed':
        where.status = q.status as ProductStatus; break;
      case 'sold-out': where.status = { in: ['active', 'paused'] }; where.totalStock = 0; break;
      case 'low': where.status = { in: ['active', 'paused'] }; where.totalStock = { gt: 0, lte: LOW_STOCK }; break;
      default: where.status = { notIn: ['archived'] };
    }
    if (q.q) where.searchText = { contains: q.q.toLowerCase() };
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({ where, include: productInclude, orderBy: { listedAt: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
      this.prisma.product.count({ where }),
    ]);
    return new Page(rows.map((p) => ({ ...toProductDto(p), paused: p.status === 'paused' })), total, q.page, q.limit);
  }

  async lowStock(sellerId: string) {
    const rows = await this.prisma.product.findMany({
      where: { sellerId, status: { in: ['active', 'paused'] }, totalStock: { lte: LOW_STOCK } },
      include: productInclude,
      orderBy: { totalStock: 'asc' },
      take: 50,
    });
    return rows.map(toProductDto);
  }

  // ── Writing ─────────────────────────────────────────────────

  async create(user: AuthUser, dto: CreateProductDto) {
    const sellerId = this.requireSeller(user);
    if (this.env.REQUIRE_EMAIL_VERIFICATION && !user.emailVerified) {
      throw Errors.forbidden('Please verify your email address before listing items.', 'EMAIL_NOT_VERIFIED');
    }
    const department = dto.department as Department;
    const sizeSystem = fromApi<SizeSystem>(dto.sizeSystem);
    this.checkSystem(department, sizeSystem);
    const { category, subs } = await this.categories.resolveForListing(department, dto.category, dto.subcategories ?? []);
    const variants = this.checkVariants(sizeSystem, dto.sizes);
    const colors = this.checkColors(dto.colors);
    const price = toMinor(dto.price);
    const compareAt = dto.originalPrice ? toMinor(dto.originalPrice) : null;
    if (compareAt !== null && compareAt <= price) throw Errors.badRequest('ORIGINAL_PRICE_INVALID', 'The original price must be higher than your price.');
    await this.checkImages(sellerId, dto.images.map((i) => i.storageKey));
    const specs = (dto.specs ?? []).filter((s) => s.label && s.value);
    const tags = [...new Set((dto.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))];
    const type = dto.type ?? subs[0]?.slug ?? category.slug;

    const id = await this.uniqueId(dto.title);
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.product.create({
        data: {
          id,
          sellerId,
          categoryId: category.id,
          department,
          title: dto.title,
          brand: dto.brand,
          model: dto.model || null,
          type,
          description: dto.description,
          material: dto.material || '',
          era: dto.era || null,
          condition: fromApi<Condition>(dto.condition),
          conditionNote: dto.conditionNote ?? '',
          priceMinor: price,
          compareAtMinor: compareAt,
          sizeSystem,
          optionLabel: department === 'tech' ? dto.optionLabel || 'Option' : 'Size',
          warranty: dto.warranty || null,
          tags,
          status: dto.status ?? 'active',
          totalStock: variants.reduce((s, v) => s + v.stock, 0),
          searchText: searchDocument({
            title: dto.title, brand: dto.brand, type, model: dto.model, categoryName: category.name, subcategoryNames: subs.map((s) => s.name),
            tags, colors, era: dto.era, material: dto.material ?? '', specs, description: dto.description,
          }),
          variants: { create: variants.map((v, i) => ({ label: v.label, stock: v.stock, position: i })) },
          colors: { create: colors.map((name, i) => ({ name, hex: colorHex(name), position: i })) },
          specs: { create: specs.map((s, i) => ({ label: s.label, value: s.value, key: specKey(s.label), position: i })) },
          subcategories: { create: subs.map((s) => ({ categoryId: s.id })) },
          images: {
            create: dto.images.map((img, i) => ({
              ...this.images.productImageUrls(img.storageKey),
              storageKey: img.storageKey,
              alt: img.alt || (i ? `${dto.title} — view ${i + 1}` : dto.title),
              position: i,
            })),
          },
        },
      });
      return tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
    });
    return toProductDto(created);
  }

  async update(user: AuthUser, id: string, dto: UpdateProductDto) {
    const before = await this.loadForEdit(user, id);
    if (before.status === 'removed' && user.role !== 'admin') throw Errors.forbidden('This listing was removed by moderators and can’t be edited.', 'LISTING_REMOVED');
    if (before.status === 'archived') throw Errors.badRequest('LISTING_ARCHIVED', 'Archived listings can’t be edited.');

    const department = (dto.department as Department | undefined) ?? before.department;
    const sizeSystem = dto.sizeSystem ? fromApi<SizeSystem>(dto.sizeSystem) : before.sizeSystem;
    this.checkSystem(department, sizeSystem);
    const needsCategory = dto.department !== undefined || dto.category !== undefined || dto.subcategories !== undefined;
    const resolved = needsCategory
      ? await this.categories.resolveForListing(department, dto.category ?? before.category.slug, dto.subcategories ?? before.subcategories.map((s) => s.category.slug))
      : { category: before.category, subs: before.subcategories.map((s) => s.category) };
    const price = dto.price !== undefined ? toMinor(dto.price) : before.priceMinor;
    const compareAt = dto.originalPrice === null ? null : dto.originalPrice !== undefined ? toMinor(dto.originalPrice) : before.compareAtMinor;
    if (compareAt !== null && compareAt <= price) throw Errors.badRequest('ORIGINAL_PRICE_INVALID', 'The "was" price must be higher than the current price.');
    const variants = dto.sizes ? this.checkVariants(sizeSystem, dto.sizes) : null;
    const colors = dto.colors ? this.checkColors(dto.colors) : null;
    if (dto.images) await this.checkImages(before.sellerId, dto.images.map((i) => i.storageKey), before.images.map((i) => i.storageKey));
    if (dto.stock) {
      for (const [label, qty] of Object.entries(dto.stock)) {
        if (!Number.isInteger(qty) || qty < 0 || qty > 10_000) throw Errors.badRequest('STOCK_INVALID', `Stock for ${label} must be a whole number.`);
        if (!before.variants.some((v) => v.label === label) && !variants?.some((v) => v.label === label)) {
          throw Errors.badRequest('STOCK_INVALID', `“${label}” is not an option on this listing.`);
        }
      }
    }
    if (dto.status === 'active' && before.status === 'removed') throw Errors.forbidden('Only moderators can restore a removed listing.');
    const specs = dto.specs?.filter((s) => s.label && s.value);
    const removedImages = dto.images ? before.images.filter((i) => i.storageKey && !dto.images!.some((n) => n.storageKey === i.storageKey)) : [];

    const after = await this.prisma.$transaction(async (tx) => {
      if (variants) {
        const keep = variants.map((v) => v.label);
        await tx.productVariant.deleteMany({ where: { productId: id, label: { notIn: keep } } });
        for (const [i, v] of variants.entries()) {
          await tx.productVariant.upsert({
            where: { productId_label: { productId: id, label: v.label } },
            create: { productId: id, label: v.label, stock: v.stock, position: i },
            update: { stock: v.stock, position: i },
          });
        }
      }
      for (const [label, qty] of Object.entries(dto.stock ?? {})) {
        await tx.productVariant.updateMany({ where: { productId: id, label }, data: { stock: qty } });
      }
      if (colors) {
        await tx.productColor.deleteMany({ where: { productId: id } });
        await tx.productColor.createMany({ data: colors.map((name, i) => ({ productId: id, name, hex: colorHex(name), position: i })) });
      }
      if (specs) {
        await tx.productSpec.deleteMany({ where: { productId: id } });
        await tx.productSpec.createMany({ data: specs.map((s, i) => ({ productId: id, label: s.label, value: s.value, key: specKey(s.label), position: i })) });
      }
      if (needsCategory) {
        await tx.productSubcategory.deleteMany({ where: { productId: id } });
        await tx.productSubcategory.createMany({ data: resolved.subs.map((s) => ({ productId: id, categoryId: s.id })) });
      }
      if (dto.images) {
        await tx.productImage.deleteMany({ where: { productId: id } });
        await tx.productImage.createMany({
          data: dto.images.map((img, i) => {
            const existing = before.images.find((x) => x.storageKey === img.storageKey);
            return {
              productId: id,
              ...(existing ? { url: existing.url, cardUrl: existing.cardUrl, thumbUrl: existing.thumbUrl } : this.images.productImageUrls(img.storageKey)),
              storageKey: img.storageKey,
              alt: img.alt || existing?.alt || (i ? `${dto.title ?? before.title} — view ${i + 1}` : (dto.title ?? before.title)),
              position: i,
            };
          }),
        });
      }
      const status: ProductStatus | undefined = dto.status;
      await tx.product.update({
        where: { id },
        data: {
          title: dto.title,
          brand: dto.brand,
          model: dto.model,
          department,
          categoryId: resolved.category.id,
          type: dto.type,
          description: dto.description,
          material: dto.material,
          era: dto.era,
          condition: dto.condition ? fromApi<Condition>(dto.condition) : undefined,
          conditionNote: dto.conditionNote,
          priceMinor: price,
          compareAtMinor: compareAt,
          sizeSystem,
          optionLabel: dto.optionLabel,
          warranty: dto.warranty,
          tags: dto.tags?.map((t) => t.trim().toLowerCase()).filter(Boolean),
          status,
        },
      });
      await this.refreshDerived(tx, id);
      return tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
    });

    await Promise.all(removedImages.map((i) => this.images.removeProductImage(i.storageKey!)));
    if (after.priceMinor < before.priceMinor && after.status === 'active') await this.notifyPriceDrop(after, before.priceMinor);
    return toProductDto(after);
  }

  async setStatus(user: AuthUser, id: string, status: 'active' | 'paused') {
    return this.update(user, id, { status });
  }

  /**
   * Listings that were never ordered are deleted outright (with their photos).
   * Ones with order history are archived instead, so past orders keep their
   * product reference and reviews stay attached.
   */
  async remove(user: AuthUser, id: string): Promise<{ deleted: boolean; archived: boolean }> {
    const p = await this.loadForEdit(user, id);
    const ordered = await this.prisma.orderItem.count({ where: { productId: id } });
    if (ordered) {
      await this.prisma.$transaction([
        this.prisma.product.update({ where: { id }, data: { status: 'archived' } }),
        this.prisma.cartItem.deleteMany({ where: { productId: id } }),
      ]);
      return { deleted: false, archived: true };
    }
    await this.prisma.product.delete({ where: { id } });
    await Promise.all(p.images.filter((i) => i.storageKey).map((i) => this.images.removeProductImage(i.storageKey!)));
    return { deleted: true, archived: false };
  }

  // ── Helpers ─────────────────────────────────────────────────

  canManage(user: AuthUser | undefined, sellerId: string): boolean {
    return !!user && (user.role === 'admin' || (user.role === 'seller' && user.sellerId === sellerId));
  }

  private requireSeller(user: AuthUser): string {
    if (user.role !== 'seller' || !user.sellerId) throw Errors.forbidden('Only seller accounts can create listings.', 'ROLE_FORBIDDEN');
    return user.sellerId;
  }

  private async loadForEdit(user: AuthUser, id: string): Promise<ProductWithRelations> {
    const p = await this.prisma.product.findUnique({ where: { id }, include: productInclude });
    if (!p) throw Errors.notFound('Product');
    if (!this.canManage(user, p.sellerId)) {
      // Hide the existence of other sellers' unpublished listings.
      if (p.status !== 'active') throw Errors.notFound('Product');
      throw Errors.forbidden('You can only edit your own listings.', 'NOT_OWNER');
    }
    return p;
  }

  private checkSystem(department: Department, system: SizeSystem): void {
    const tech = department === 'tech';
    if (tech && system !== 'variant' && system !== 'one_size') throw Errors.badRequest('SIZE_SYSTEM_INVALID', 'Electronics use options (variant) or one size.');
    if (!tech && system === 'variant') throw Errors.badRequest('SIZE_SYSTEM_INVALID', 'Fashion listings use clothing, waist, shoe or one-size sizing.');
  }

  private checkVariants(system: SizeSystem, sizes: VariantInputDto[]): VariantInputDto[] {
    const labels = sizes.map((s) => s.label);
    if (new Set(labels).size !== labels.length) throw Errors.badRequest('SIZES_DUPLICATE', 'Each size or option can only be listed once.');
    const allowed = SIZE_RANGES[system];
    const bad = allowed ? labels.filter((l) => !allowed.includes(l)) : [];
    if (bad.length) throw Errors.badRequest('SIZES_INVALID', `${bad.join(', ')} ${bad.length === 1 ? 'is' : 'are'} not valid for this size system.`);
    if (!sizes.some((s) => s.stock > 0)) throw Errors.badRequest('STOCK_REQUIRED', 'Add stock for at least one size or option.');
    return sizes;
  }

  private checkColors(names: string[]): string[] {
    const unique = [...new Set(names)];
    const bad = unique.filter((n) => !(n in COLORS));
    if (bad.length) throw Errors.badRequest('COLORS_INVALID', `Unknown colour: ${bad.join(', ')}.`);
    return unique;
  }

  /** Photos must have been uploaded by this seller (or already be on the listing). */
  private async checkImages(sellerId: string, keys: string[], existing: (string | null)[] = []): Promise<void> {
    if (new Set(keys).size !== keys.length) throw Errors.badRequest('IMAGES_DUPLICATE', 'The same photo was added twice.');
    for (const key of keys) {
      if (existing.includes(key)) continue;
      if (!(await this.images.ownsProductImage(sellerId, key))) throw Errors.badRequest('IMAGE_INVALID', 'One of the photos could not be found. Please upload it again.');
    }
  }

  private async uniqueId(title: string): Promise<string> {
    const base = slugify(title, 40);
    for (let i = 0; i < 5; i++) {
      const id = `${base}-${Math.random().toString(36).slice(2, 8)}`;
      if (!(await this.prisma.product.findUnique({ where: { id }, select: { id: true } }))) return id;
    }
    throw Errors.conflict('ID_COLLISION', 'Please try again.');
  }

  /** Recompute stock total and the search document after any change. */
  async refreshDerived(tx: Tx, id: string): Promise<void> {
    const p = await tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
    await tx.product.update({
      where: { id },
      data: {
        totalStock: p.variants.reduce((s, v) => s + v.stock, 0),
        searchText: searchDocument({
          title: p.title, brand: p.brand, type: p.type, model: p.model, categoryName: p.category.name,
          subcategoryNames: p.subcategories.map((s) => s.category.name), tags: p.tags, colors: p.colors.map((c) => c.name),
          era: p.era, material: p.material, specs: p.specs, description: p.description,
        }),
      },
    });
  }

  private async notifyPriceDrop(p: ProductWithRelations, oldMinor: number): Promise<void> {
    const savers = await this.prisma.wishlistItem.findMany({ where: { productId: p.id }, select: { userId: true } });
    await this.notifications.notifyMany(
      savers.map((s) => s.userId),
      {
        type: 'price',
        title: 'Price drop on your wishlist',
        body: `${p.brand} ${p.title} is now ${formatCedis(p.priceMinor)} (was ${formatCedis(oldMinor)}).`,
        link: `/products/${p.id}`,
      },
    );
  }
}
