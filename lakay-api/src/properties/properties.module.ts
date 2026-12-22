import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsEnum, IsIn, IsInt, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ListingType, Prisma, PropertyType, RentalDurationType, ReviewDecision } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../common/auth';

export const DEPARTMENTS = ['Ouest', 'Nord', 'Sud', 'Artibonite', 'Centre', 'Grand’Anse', 'Nippes', 'Nord-Est', 'Nord-Ouest', 'Sud-Est'];

export class CreatePropertyDto {
  @IsString() @MaxLength(140) title: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsEnum(ListingType) listingType: ListingType;
  @IsEnum(PropertyType) propertyType: PropertyType;
  @IsInt() @Min(0) price: number;
  @IsIn(['USD', 'HTG']) currency: string;
  @IsOptional() @IsEnum(RentalDurationType) rentalDurationType?: RentalDurationType;
  @IsOptional() @IsInt() @Min(1) minimumStayDays?: number;
  @IsOptional() @IsInt() @Min(1) maximumStayDays?: number;
  @IsOptional() @IsInt() @Min(0) depositAmount?: number;
  @IsOptional() @Type(() => Date) @IsDate() availableFrom?: Date;
  @IsOptional() @IsInt() @Min(0) bedrooms?: number;
  @IsOptional() @IsInt() @Min(0) bathrooms?: number;
  @IsOptional() @IsNumber() @Min(0) areaSqm?: number;
  @IsOptional() @IsBoolean() furnished?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) amenities?: string[];
  @IsIn(DEPARTMENTS) department: string;
  @IsString() @MaxLength(80) commune: string;
  @IsOptional() @IsString() @MaxLength(80) neighborhood?: string;
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) imageKeys?: string[];
}
export class UpdatePropertyDto extends PartialType(CreatePropertyDto) {
  @IsOptional() @IsBoolean() available?: boolean;
}
export class ReviewDto {
  @IsIn(['APPROVE', 'REJECT']) decision: 'APPROVE' | 'REJECT';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class SearchDto {
  @IsOptional() @IsEnum(ListingType) listingType?: ListingType;
  @IsOptional() @IsEnum(PropertyType) propertyType?: PropertyType;
  @IsOptional() @IsEnum(RentalDurationType) rentalDurationType?: RentalDurationType;
  @IsOptional() @IsIn(DEPARTMENTS) department?: string;
  @IsOptional() @IsString() commune?: string;
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsIn(['USD', 'HTG']) currency?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) minPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) maxPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) bedrooms?: number;
  @IsOptional() @Transform(({ value }) => (value === undefined ? undefined : value === 'true' || value === true)) @IsBoolean() furnished?: boolean;
  @IsOptional() @IsIn(['new', 'priceAsc', 'priceDesc']) sort?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

const ci = (v: string) => ({ contains: v, mode: 'insensitive' as const });

@Injectable()
export class PropertiesService {
  constructor(private db: PrismaService) {}

  private include = {
    images: { orderBy: { position: 'asc' as const } },
    owner: { select: { id: true, firstName: true, lastName: true, role: true } },
  };

  private present(p: any) {
    const base = process.env.S3_PUBLIC_BASE_URL;
    return { ...p, images: p.images.map((i: any) => ({ id: i.id, url: `${base}/${i.key}` })) };
  }

  private checkKeys(ownerId: string, keys: string[]) {
    if (keys.some((k) => !k.startsWith(`properties/${ownerId}/`))) throw new BadRequestException('Invalid image key');
  }

  async search(q: SearchDto) {
    const where: Prisma.PropertyWhereInput = {
      status: 'ACTIVE',
      available: true,
      listingType: q.listingType,
      propertyType: q.propertyType,
      rentalDurationType: q.rentalDurationType,
      department: q.department,
      currency: q.currency,
      commune: q.commune ? ci(q.commune) : undefined,
      price: q.minPrice != null || q.maxPrice != null ? { gte: q.minPrice, lte: q.maxPrice } : undefined,
      bedrooms: q.bedrooms != null ? { gte: q.bedrooms } : undefined,
      furnished: q.furnished,
      OR: q.q
        ? [{ title: ci(q.q) }, { description: ci(q.q) }, { commune: ci(q.q) }, { neighborhood: ci(q.q) }, { department: ci(q.q) }]
        : undefined,
    };
    const orderBy: Prisma.PropertyOrderByWithRelationInput =
      q.sort === 'priceAsc' ? { price: 'asc' } : q.sort === 'priceDesc' ? { price: 'desc' } : { createdAt: 'desc' };
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const [items, total] = await this.db.$transaction([
      this.db.property.findMany({ where, orderBy, skip: (page - 1) * limit, take: limit, include: this.include }),
      this.db.property.count({ where }),
    ]);
    return { items: items.map((p) => this.present(p)), total, page, limit };
  }

  async get(id: string) {
    const p = await this.db.property.findFirst({ where: { id, status: 'ACTIVE' }, include: this.include });
    if (!p) throw new NotFoundException();
    return this.present(p);
  }

  async mine(userId: string) {
    const rows = await this.db.property.findMany({ where: { ownerId: userId }, orderBy: { createdAt: 'desc' }, include: this.include });
    return rows.map((p) => this.present(p));
  }

  private validateRentalFields(data: { listingType?: ListingType; rentalDurationType?: RentalDurationType | null; minimumStayDays?: number | null; maximumStayDays?: number | null }) {
    if (data.listingType === 'SALE' && (data.rentalDurationType || data.minimumStayDays || data.maximumStayDays)) {
      throw new BadRequestException('Rental duration fields are only valid for rental listings');
    }
    if (data.minimumStayDays != null && data.maximumStayDays != null && data.minimumStayDays > data.maximumStayDays) {
      throw new BadRequestException('minimumStayDays cannot exceed maximumStayDays');
    }
  }

  async create(user: AuthUser, dto: CreatePropertyDto) {
    const { imageKeys = [], ...data } = dto;
    this.validateRentalFields(data);
    this.checkKeys(user.sub, imageKeys);
    const p = await this.db.property.create({
      data: { ...data, rentalDurationType: data.listingType === 'RENT' ? (data.rentalDurationType ?? 'MONTHLY') : null, ownerId: user.sub, status: 'PENDING', images: { create: imageKeys.map((key, position) => ({ key, position })) } },
      include: this.include,
    });
    return this.present(p);
  }

  private async owned(user: AuthUser, id: string) {
    const p = await this.db.property.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    if (user.role !== 'ADMIN' && p.ownerId !== user.sub) throw new ForbiddenException();
    return p;
  }

  async update(user: AuthUser, id: string, dto: UpdatePropertyDto) {
    const p = await this.owned(user, id);
    const { imageKeys, ...data } = dto;
    const merged = { ...p, ...data, ...(data.listingType === 'SALE' ? { rentalDurationType: null, minimumStayDays: null, maximumStayDays: null } : {}) };
    this.validateRentalFields(merged);
    if (imageKeys) this.checkKeys(p.ownerId, imageKeys);
    // Owners who change content send the listing back to review; availability toggles do not.
    const contentEdit = Object.keys(data).some((k) => k !== 'available') || !!imageKeys;
    const reset = user.role !== 'ADMIN' && contentEdit ? { status: 'PENDING' as const, verified: false } : {};
    const row = await this.db.$transaction(async (tx) => {
      if (imageKeys) await tx.propertyImage.deleteMany({ where: { propertyId: id } });
      return tx.property.update({
        where: { id },
        data: { ...data, ...(data.listingType === 'RENT' && !data.rentalDurationType ? { rentalDurationType: 'MONTHLY' as const } : {}), ...(data.listingType === 'SALE' ? { rentalDurationType: null, minimumStayDays: null, maximumStayDays: null } : {}), ...reset, ...(imageKeys ? { images: { create: imageKeys.map((key, position) => ({ key, position })) } } : {}) },
        include: this.include,
      });
    });
    return this.present(row);
  }

  async remove(user: AuthUser, id: string) {
    await this.owned(user, id);
    await this.db.property.delete({ where: { id } });
    return { deleted: true };
  }

  async pending() {
    const rows = await this.db.property.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, include: this.include });
    return rows.map((p) => this.present(p));
  }

  async review(id: string, reviewerId: string, dto: ReviewDto) {
    const approve = dto.decision === 'APPROVE';
    const row = await this.db.$transaction(async (tx) => {
      const updated = await tx.property.update({
        where: { id },
        data: {
          status: approve ? 'ACTIVE' : 'REJECTED',
          // Publication approval is not proof of identity or property ownership.
          verified: false,
          listingReviewedAt: new Date(),
          reviewNote: dto.note ?? null,
        },
        include: this.include,
      });
      await tx.propertyReview.create({
        data: {
          propertyId: id,
          reviewerId,
          decision: approve ? ReviewDecision.APPROVE : ReviewDecision.REJECT,
          note: dto.note ?? null,
        },
      });
      return updated;
    });
    return this.present(row);
  }
}

@Controller('properties')
export class PropertiesController {
  constructor(private svc: PropertiesService) {}
  @Get() search(@Query() q: SearchDto) { return this.svc.search(q); }
  @UseGuards(JwtAuthGuard) @Get('mine') mine(@CurrentUser() u: AuthUser) { return this.svc.mine(u.sub); }
  @Get(':id') one(@Param('id', ParseUUIDPipe) id: string) { return this.svc.get(id); }
  @UseGuards(JwtAuthGuard) @Post() create(@CurrentUser() u: AuthUser, @Body() dto: CreatePropertyDto) { return this.svc.create(u, dto); }
  @UseGuards(JwtAuthGuard) @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePropertyDto) { return this.svc.update(u, id, dto); }
  @UseGuards(JwtAuthGuard) @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.remove(u, id); }
}

@Controller('admin/properties')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminPropertiesController {
  constructor(private svc: PropertiesService) {}
  @Get('pending') pending() { return this.svc.pending(); }
  @Patch(':id/review') review(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDto) { return this.svc.review(id, u.sub, dto); }
}

@Module({ controllers: [PropertiesController, AdminPropertiesController], providers: [PropertiesService] })
export class PropertiesModule {}
