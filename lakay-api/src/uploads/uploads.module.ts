import { Body, Controller, Injectable, Module, Post, UseGuards } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { IsIn } from 'class-validator';
import { randomUUID } from 'crypto';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common/auth';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
const MAX_BYTES = 5 * 1024 * 1024;

export class PresignDto {
  @IsIn(Object.keys(EXT)) contentType: keyof typeof EXT;
}

@Injectable()
export class UploadsService {
  private s3 = new S3Client({
    region: process.env.S3_REGION ?? 'us-east-1',
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET_KEY! },
  });

  // Browser uploads straight to object storage; the API never handles image bytes.
  async presign(userId: string, contentType: keyof typeof EXT) {
    const key = `properties/${userId}/${randomUUID()}.${EXT[contentType]}`;
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: process.env.S3_BUCKET!,
      Key: key,
      Expires: 300,
      Fields: { 'Content-Type': contentType },
      Conditions: [['content-length-range', 1, MAX_BYTES], ['eq', '$Content-Type', contentType]],
    });
    return { url, fields, key, publicUrl: `${process.env.S3_PUBLIC_BASE_URL}/${key}` };
  }
}

@Controller('uploads')
@UseGuards(JwtAuthGuard)
export class UploadsController {
  constructor(private svc: UploadsService) {}
  @Post('presign') presign(@CurrentUser() u: AuthUser, @Body() dto: PresignDto) { return this.svc.presign(u.sub, dto.contentType); }
}

@Module({ controllers: [UploadsController], providers: [UploadsService] })
export class UploadsModule {}
