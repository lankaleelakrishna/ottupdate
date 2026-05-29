import { Controller, Post, Put, Get, Param, Body, UploadedFile, UseInterceptors, UseGuards, Req, Query, Res } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import * as fs from 'fs';
import { VideoService } from './video.service';
import { JwtAuthGuard } from '../../common/guard/jwt-auth.guard';
import { RolesGuard } from '../../common/guard/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';

@Controller('video')
@UseGuards(JwtAuthGuard, RolesGuard)
export class VideoController {
  constructor(private readonly videoService: VideoService) {}

  @Post('upload')
  @Roles(Role.PRODUCER)
  @UseInterceptors(FileInterceptor('video'))
  uploadVideo(@UploadedFile() file: Express.Multer.File, @Body() body: any, @Req() req: any) {
    return this.videoService.uploadVideo({ title: body.title, description: body.description, file }, req.user);
  }

  @Post('upload-thumbnail/:id')
  @Roles(Role.PRODUCER)
  @UseInterceptors(FileInterceptor('thumbnail'))
  uploadThumbnail(@UploadedFile() file: Express.Multer.File, @Param('id') id: string, @Req() req: any) {
    return this.videoService.uploadThumbnail(id, file, req.user);
  }

  @Put('update/:id')
  updateVideo(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.videoService.updateVideo(id, { title: body.title, description: body.description }, req.user);
  }

  @Post('approve/:id')
  @Roles(Role.ADMIN)
  approveVideo(@Param('id') id: string, @Req() req: any) {
    return this.videoService.approveVideo(id, req.user);
  }

  @Get('secure-stream/:id')
  getSecureStream(@Param('id') id: string, @Query('quality') quality: string, @Req() req: any) {
    return this.videoService.getSecureStream(id, req.user, quality);
  }

// 🎬 Count view only after minimum watch time
@Post('view/:id')
markVideoViewed(
  @Param('id') id: string,
  @Body('watchTime') watchTime: number,
  @Req() req: any,
) {
  return this.videoService.confirmView(id, req.user, watchTime);
}


  @Post('download/:id')
  downloadVideo(@Param('id') id: string, @Body('deviceId') deviceId: string, @Req() req: any) {
    return this.videoService.createDownloadLicense(id, req.user, deviceId);
  }

  // ✅ SECURE OFFLINE DOWNLOAD ENDPOINT (JWT + License + DeviceId validated)
  // 🔐 Streams encrypted file directly - NO public URL, JWT mandatory
  @Get('offline-download/:id')
  @UseGuards(JwtAuthGuard)
  async offlineDownload(
    @Param('id') videoId: string,
    @Query('deviceId') deviceId: string,
    @Req() req: any,
    @Res() res: any,
  ) {
    try {
      // 1️⃣ Validate license + get metadata (includes IV)
      const metadata = await this.videoService.getOfflineDownload(videoId, req.user, deviceId);

      // 2️⃣ Get secure file path (stored on server filesystem)
      const filePath = this.videoService.getOfflineFilePath(videoId);

      // Check if file exists
      if (!this.videoService.fileExists(filePath)) {
        return res.status(404).json({ error: 'Offline file not found' });
      }

      // 3️⃣ Stream encrypted file with security headers
      res.set({
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="video-${videoId}.enc"`,
        'X-Encryption-IV': metadata.encryptionIv,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
      });

      // Stream file to client with proper Content-Length header
      const fileSize = fs.statSync(filePath).size;
      res.setHeader('Content-Length', fileSize);
      const stream = fs.createReadStream(filePath);
      stream.pipe(res);
    } catch (error: any) {
      return res.status(403).json({ error: error.message || 'Unauthorized' });
    }
  }

  @Get('offline')
  getOfflineVideos(@Query('deviceId') deviceId: string, @Req() req: any) {
    return this.videoService.getOfflineVideos(req.user.id, deviceId);
  }

  @Get(':id')
  getVideo(@Param('id') id: string) {
    return this.videoService.getVideoDetails(id);
  }

  @Get()
getAllVideos(
  @Query('cursor') cursor?: string,
  @Query('limit') limit?: string,
) {
  return this.videoService.getAllVideos(cursor, limit ? parseInt(limit) : 10);
}
@Get('reels')
getReels(
  @Query('cursor') cursor?: string,
  @Query('limit') limit?: string,
) {
  return this.videoService.getReels(cursor, limit ? parseInt(limit) : 10);
}
@Get('long-videos')
getLongVideos(
  @Query('cursor') cursor?: string,
  @Query('limit') limit?: string,
) {
  return this.videoService.getLongVideos(cursor, limit ? parseInt(limit) : 10);
}



}
