import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { InquiryType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common/auth';

export class CreateInquiryDto {
  @IsUUID() propertyId: string;
  @IsEnum(InquiryType) type: InquiryType;
  @IsString() @MinLength(2) @MaxLength(2000) message: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
}
export class InquiryStatusDto {
  @IsIn(['READ', 'ARCHIVED']) status: 'READ' | 'ARCHIVED';
}

@Injectable()
export class InquiriesService {
  constructor(private db: PrismaService) {}

  async create(senderId: string, dto: CreateInquiryDto) {
    const p = await this.db.property.findFirst({ where: { id: dto.propertyId, status: 'ACTIVE' } });
    if (!p) throw new NotFoundException();
    if (p.ownerId === senderId) throw new BadRequestException('You cannot send an inquiry about your own listing');
    return this.db.inquiry.create({ data: { ...dto, senderId, recipientId: p.ownerId } });
  }

  sent(userId: string) {
    return this.db.inquiry.findMany({ where: { senderId: userId }, orderBy: { createdAt: 'desc' }, include: { property: { select: { id: true, title: true } } } });
  }

  received(userId: string) {
    return this.db.inquiry.findMany({
      where: { recipientId: userId },
      orderBy: { createdAt: 'desc' },
      include: { property: { select: { id: true, title: true } }, sender: { select: { id: true, firstName: true, lastName: true } } },
    });
  }

  async setStatus(userId: string, id: string, status: 'READ' | 'ARCHIVED') {
    const inq = await this.db.inquiry.findUnique({ where: { id } });
    if (!inq || inq.recipientId !== userId) throw new NotFoundException();
    return this.db.inquiry.update({ where: { id }, data: { status } });
  }
}

@Controller('inquiries')
@UseGuards(JwtAuthGuard)
export class InquiriesController {
  constructor(private svc: InquiriesService) {}
  @Post() create(@CurrentUser() u: AuthUser, @Body() dto: CreateInquiryDto) { return this.svc.create(u.sub, dto); }
  @Get('sent') sent(@CurrentUser() u: AuthUser) { return this.svc.sent(u.sub); }
  @Get('received') received(@CurrentUser() u: AuthUser) { return this.svc.received(u.sub); }
  @Patch(':id/status') status(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: InquiryStatusDto) { return this.svc.setStatus(u.sub, id, dto.status); }
}

@Module({ controllers: [InquiriesController], providers: [InquiriesService] })
export class InquiriesModule {}
