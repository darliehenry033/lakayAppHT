import { Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { IsUUID } from 'class-validator';
import { PrismaService } from '../prisma/prisma.module';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common/auth';

export class AddFavoriteDto {
  @IsUUID() propertyId: string;
}

@Injectable()
export class FavoritesService {
  constructor(private db: PrismaService) {}

  async add(userId: string, propertyId: string) {
    const p = await this.db.property.findFirst({ where: { id: propertyId, status: 'ACTIVE' } });
    if (!p) throw new NotFoundException();
    return this.db.favorite.upsert({
      where: { userId_propertyId: { userId, propertyId } },
      update: {},
      create: { userId, propertyId },
    });
  }

  async list(userId: string) {
    const base = process.env.S3_PUBLIC_BASE_URL;
    const rows = await this.db.favorite.findMany({
      where: { userId, property: { status: 'ACTIVE' } },
      orderBy: { createdAt: 'desc' },
      include: { property: { include: { images: { orderBy: { position: 'asc' } } } } },
    });
    return rows.map((f) => ({
      ...f,
      property: { ...f.property, images: f.property.images.map((i) => ({ id: i.id, url: `${base}/${i.key}` })) },
    }));
  }

  async remove(userId: string, propertyId: string) {
    await this.db.favorite.deleteMany({ where: { userId, propertyId } });
    return { removed: true };
  }
}

@Controller('favorites')
@UseGuards(JwtAuthGuard)
export class FavoritesController {
  constructor(private svc: FavoritesService) {}
  @Post() add(@CurrentUser() u: AuthUser, @Body() dto: AddFavoriteDto) { return this.svc.add(u.sub, dto.propertyId); }
  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.list(u.sub); }
  @Delete(':propertyId') remove(@CurrentUser() u: AuthUser, @Param('propertyId', ParseUUIDPipe) id: string) { return this.svc.remove(u.sub, id); }
}

@Module({ controllers: [FavoritesController], providers: [FavoritesService] })
export class FavoritesModule {}
