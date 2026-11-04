import { Injectable } from '@nestjs/common';
import { Category, Department } from '@prisma/client';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../prisma/prisma.service';

/** Storefront navigation order. */
const DEPT_ORDER: Department[] = ['women', 'men', 'tech', 'unisex'];
const CACHE_MS = 60_000;

@Injectable()
export class CategoriesService {
  private cache: { at: number; rows: Category[] } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async all(): Promise<Category[]> {
    if (!this.cache || Date.now() - this.cache.at > CACHE_MS) {
      this.cache = { at: Date.now(), rows: await this.prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }) };
    }
    return this.cache.rows;
  }

  invalidate(): void {
    this.cache = null;
  }

  /** Departments → categories → subcategories, active only. */
  async tree() {
    const rows = (await this.all()).filter((c) => c.active);
    return DEPT_ORDER.map((department) => ({
      department,
      categories: rows
        .filter((c) => c.department === department && !c.parentId)
        .map((c) => ({
          id: c.id,
          slug: c.slug,
          name: c.name,
          subcategories: rows.filter((s) => s.parentId === c.id).map((s) => ({ id: s.id, slug: s.slug, name: s.name })),
        })),
    }));
  }

  /** Label for a category slug, preferring the department being browsed (as the storefront does). */
  async labels(): Promise<(slug: string, dept?: string) => string> {
    const rows = (await this.all()).filter((c) => !c.parentId);
    return (slug, dept) => {
      const inDept = rows.find((c) => c.slug === slug && c.department === dept);
      if (inDept) return inDept.name;
      for (const d of DEPT_ORDER) {
        const c = rows.find((x) => x.slug === slug && x.department === d);
        if (c) return c.name;
      }
      return slug;
    };
  }

  /** Resolve and validate a listing's category and subcategories. */
  async resolveForListing(department: Department, categorySlug: string, subSlugs: string[]) {
    const rows = await this.all();
    const category = rows.find((c) => c.department === department && c.slug === categorySlug && !c.parentId && c.active);
    if (!category) throw Errors.badRequest('CATEGORY_INVALID', `“${categorySlug}” is not a category in this department.`);
    const children = rows.filter((c) => c.parentId === category.id && c.active);
    const subs = [...new Set(subSlugs)].map((slug) => {
      const s = children.find((c) => c.slug === slug);
      if (!s) throw Errors.badRequest('SUBCATEGORY_INVALID', `“${slug}” is not a subcategory of ${category.name}.`);
      return s;
    });
    if (children.length && !subs.length) throw Errors.badRequest('SUBCATEGORY_REQUIRED', 'Pick at least one subcategory.');
    return { category, subs };
  }

  // ── Admin ───────────────────────────────────────────────────

  async create(input: { department: Department; slug: string; name: string; parentId?: number; sortOrder?: number }) {
    if (input.parentId) {
      const parent = await this.prisma.category.findUnique({ where: { id: input.parentId } });
      if (!parent || parent.department !== input.department || parent.parentId) {
        throw Errors.badRequest('PARENT_INVALID', 'Subcategories must sit under a top-level category in the same department.');
      }
    }
    const exists = await this.prisma.category.findUnique({ where: { department_slug: { department: input.department, slug: input.slug } } });
    if (exists) throw Errors.conflict('CATEGORY_EXISTS', 'A category with this slug already exists in that department.');
    const row = await this.prisma.category.create({ data: input });
    this.invalidate();
    return row;
  }

  async update(id: number, input: { name?: string; sortOrder?: number; active?: boolean }) {
    const row = await this.prisma.category.update({ where: { id }, data: input });
    this.invalidate();
    return row;
  }

  /** Categories in use can be deactivated but not deleted. */
  async remove(id: number): Promise<void> {
    const [products, subs, children] = await Promise.all([
      this.prisma.product.count({ where: { categoryId: id } }),
      this.prisma.productSubcategory.count({ where: { categoryId: id } }),
      this.prisma.category.count({ where: { parentId: id } }),
    ]);
    if (products || subs || children) throw Errors.conflict('CATEGORY_IN_USE', 'This category has listings or subcategories. Deactivate it instead.');
    await this.prisma.category.delete({ where: { id } });
    this.invalidate();
  }
}
