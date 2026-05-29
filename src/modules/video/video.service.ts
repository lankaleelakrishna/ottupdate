import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { supabase } from '../../config/supabase';
import { v4 as uuid } from 'uuid';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { InjectQueue } from '@nestjs/bull';
import type { Queue } from 'bull';
import { createDecryptStream } from './utils/encryption';

ffmpeg.setFfmpegPath(ffmpegPath as string);

@Injectable()
export class VideoService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue('video') private readonly videoQueue: Queue,
  ) {}

  // ------------------- SUPABASE UPLOAD -------------------
  private async uploadToSupabase(bucket: string, buffer: Buffer, mimeType: string, filePath: string) {
    const { error } = await supabase.storage.from(bucket).upload(filePath, buffer, {
      contentType: mimeType,
      upsert: true,
    });

    if (error) throw new Error(error.message);
    return supabase.storage.from(bucket).getPublicUrl(filePath).data.publicUrl;
  }

  // ------------------- FFMPEG CONVERT -------------------
  private convert(input: string, output: string, height: number) {
    return new Promise<void>((resolve, reject) => {
      ffmpeg(input)
        .videoCodec('libx264')
        .size(`?x${height}`)
        .on('end', () => resolve())
        .on('error', reject)
        .save(output);
    });
  }

  // ------------------- GENERATE HLS -------------------
  private async generateHls(input: string, outputDir: string) {
    fs.mkdirSync(outputDir, { recursive: true });
    return new Promise<void>((resolve, reject) => {
      ffmpeg(input)
        .outputOptions([
          '-profile:v baseline',
          '-level 3.0',
          '-start_number 0',
          '-hls_time 10',
          '-hls_list_size 0',
          '-f hls',
        ])
        .output(path.join(outputDir, 'index.m3u8'))
        .on('end', () => resolve())
        .on('error', reject)
        .run();
    });
  }

  // ------------------- UPLOAD VIDEO -------------------
  async uploadVideo(data: { title: string; description?: string; file: Express.Multer.File }, user: any) {
    // 1️⃣ Create DB entry immediately (status = processing)
    const video = await this.prisma.video.create({
      data: {
        title: data.title,
        description: data.description,
        creatorId: user.id,
        status: 'PROCESSING',
        videoUrl: '',
      },
    });

    // 2️⃣ Upload ORIGINAL video only (fast)
    const originalUrl = await this.uploadToSupabase(
      'videos',
      data.file.buffer,
      data.file.mimetype,
      `${video.id}/original.mp4`,
    );

    // 3️⃣ Queue background processing job (doesn't block)
    await this.videoQueue.add(
      'process-video',
      {
        videoId: video.id,
        originalUrl,
      },
      {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: true,
      },
    );

    // 4️⃣ Respond immediately ⚡ (no waiting for FFmpeg)
    return {
      message: 'Video uploaded. Processing started in background.',
      videoId: video.id,
      status: 'processing',
    };
  }

  // ------------------- UPLOAD THUMBNAIL -------------------
  async uploadThumbnail(id: string, file: Express.Multer.File, user: any) {
    const video = await this.prisma.video.findUnique({ where: { id } });
    if (!video) throw new NotFoundException('Video not found');
    if (video.creatorId !== user.id) throw new ForbiddenException();

    const thumbnailUrl = await this.uploadToSupabase(
      'images',
      file.buffer,
      file.mimetype,
      `thumbnails/${id}/${uuid()}.jpg`,
    );

    return this.prisma.video.update({
      where: { id },
      data: { thumbnailUrl },
    });
  }

  // ------------------- UPDATE VIDEO -------------------
  async updateVideo(id: string, dto: { title?: string; description?: string }, user: any) {
    const video = await this.prisma.video.findUnique({ where: { id } });
    if (!video) throw new NotFoundException('Video not found');

    if (video.creatorId !== user.id && user.role !== 'ADMIN') {
      throw new ForbiddenException('Not authorized to update this video');
    }

    return this.prisma.video.update({
      where: { id },
      data: { title: dto.title ?? video.title, description: dto.description ?? video.description },
    });
  }

  // ------------------- ADMIN APPROVE -------------------
  async approveVideo(videoId: string, admin: any) {
    if (admin?.role !== 'ADMIN') throw new ForbiddenException('Only admin can approve');
    const video = await this.prisma.video.findUnique({ where: { id: videoId } });
    if (!video) throw new NotFoundException('Video not found');

    return this.prisma.video.update({
      where: { id: videoId },
      data: { status: 'APPROVED' },
    });
  }

  // ------------------- SECURE STREAM (HLS ONLY) -------------------
  async getSecureStream(videoId: string, user: any, quality = '720p') {
    const video = await this.prisma.video.findUnique({ where: { id: videoId } });
    if (!video) throw new NotFoundException('Video not found');
    if (video.status !== 'READY') throw new ForbiddenException('Video not ready');

    const qualityMap: any = {
      '360p': video.video360Url,
      '480p': video.video480Url,
      '720p': video.video720Url,
      '1080p': video.video1080Url,
    };

    return { url: qualityMap[quality] || video.video720Url, token: uuid() };
  }

  // ------------------- SECURE OFFLINE DOWNLOAD API (PRIVATE ACCESS ONLY) -------------------
  async getOfflineDownload(videoId: string, user: any, deviceId: string) {
    // ✅ 1️⃣ JWT + deviceId validation
    if (!deviceId) throw new ForbiddenException('Device ID required');

    const video = await this.prisma.video.findUnique({ where: { id: videoId } });
    if (!video) throw new NotFoundException('Video not found');
    if (video.status !== 'READY') throw new ForbiddenException('Video not ready');

    // ✅ 2️⃣ Check downloadLicense (userId + videoId + deviceId + expiry)
    const license = await this.prisma.downloadLicense.findFirst({
      where: {
        userId: user.id,
        videoId,
        deviceId,
        expiresAt: { gt: new Date() },
      },
    });

    if (!license) {
      throw new ForbiddenException('No valid download license for this device');
    }

    // ✅ 3️⃣ Get encryption IV from Video table (source of truth)
    // IV is stored when video processing completes
    const encryptionIv = (video as any).encryptionIv;

    if (!encryptionIv) {
      // Video processed but IV not found - processing incomplete
      throw new ForbiddenException('Video encryption metadata missing. Processing may be incomplete.');
    }

    // ✅ 4️⃣ Return metadata with IV (controller will stream the file)
    return {
      videoId,
      deviceId,
      encryptionIv,
      fileType: 'encrypted',
      message: 'File stream attached with X-Encryption-IV header',
    };
  }

  /**
   * Get filesystem path to encrypted offline file
   * Path: /secure-storage/{videoId}/offline.enc
   */
  getOfflineFilePath(videoId: string): string {
    return path.join(process.cwd(), 'secure-storage', videoId, 'offline.enc');
  }

  /**
   * Check if file exists
   */
  fileExists(filePath: string): boolean {
    return fs.existsSync(filePath);
  }

  // ------------------- COUNT VIEW -------------------
// ------------------- CONFIRM VIEW (WATCH TIME BASED) -------------------
async confirmView(videoId: string, user: any, watchTime: number) {
  const MIN_WATCH_TIME = 30; // seconds (change anytime)

  // ⛔ If watched less than 30 sec → ignore
  if (!watchTime || watchTime < MIN_WATCH_TIME) {
    return { message: 'Watch time too low, view not counted' };
  }

  // Check video exists
  const video = await this.prisma.video.findUnique({
    where: { id: videoId },
  });

  if (!video) throw new NotFoundException('Video not found');

  // Check if already counted for this user
  const exists = await this.prisma.videoView.findFirst({
    where: {
      videoId,
      userId: user.id,
    },
  });

  if (exists) {
    return { message: 'View already counted' };
  }

  // ✅ Count view (ONLY ONCE PER USER)
  await this.prisma.videoView.create({
    data: {
      videoId,
      userId: user.id,
    },
  });

  return { message: 'View counted successfully 🎉' };
}


  // ------------------- DOWNLOAD LICENSE -------------------
  async createDownloadLicense(videoId: string, user: any, deviceId: string) {
    if (!deviceId) throw new ForbiddenException('Device ID required');
    const video = await this.prisma.video.findUnique({ where: { id: videoId } });
    if (!video) throw new NotFoundException('Video not found');
    if (video.status !== 'READY') throw new ForbiddenException('Video not ready for download');

    // Check existing license
    const existing = await this.prisma.downloadLicense.findFirst({
      where: { userId: user.id, videoId, deviceId, expiresAt: { gt: new Date() } },
    });

    // If license already exists, also ensure offlineVideo entry exists
    if (existing) {
      const offlineVideoExists = await this.prisma.offlineVideo.findFirst({
        where: { userId: user.id, videoId, deviceId },
      });

      if (!offlineVideoExists) {
        // Get IV from Video table (source of truth)
        const encryptionIv = (video as any).encryptionIv;
        if (!encryptionIv) {
          throw new ForbiddenException('Video encryption metadata missing');
        }

        await this.prisma.offlineVideo.create({
          data: {
            userId: user.id,
            videoId,
            deviceId,
            quality: 'P720',
            encryptionIv,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          } as any,
        }).catch((err) => {
          console.error('Error creating offlineVideo:', err);
          // Silently fail - entry might already exist
        });
      }
      return existing;
    }

    // Create new license
    const license = await this.prisma.downloadLicense.create({
      data: {
        userId: user.id,
        videoId,
        deviceId,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    // ✅ FIX: Also create offlineVideo entry for offline availability with encryption IV
    // IV must exist in Video table (set during processing)
    const encryptionIv = (video as any).encryptionIv;
    if (!encryptionIv) {
      throw new ForbiddenException('Video encryption metadata missing');
    }

    await this.prisma.offlineVideo.create({
      data: {
        userId: user.id,
        videoId,
        deviceId,
        quality: 'P720',
        encryptionIv,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      } as any,
    }).catch((err) => {
      console.error('Error creating offlineVideo:', err);
      // Row might already exist
    });

    return license;
  }


// ------------------- GET VIDEO DETAILS -------------------
async getVideoDetails(videoId: string) {
  const video = await this.prisma.video.findUnique({
    where: { id: videoId },
  });

  if (!video) throw new NotFoundException('Video not found');

  const totalViews = await this.prisma.videoView.count({
    where: { videoId },
  });

  return {
    ...video,
    totalViews,
  };
}
// ------------------- GET ALL VIDEOS (WITH VIEWS + CURSOR PAGINATION) -------------------
async getAllVideos(cursor?: string, limit = 10) {
  const videos = await this.prisma.video.findMany({
    take: limit + 1,
    ...(cursor && {
      cursor: { id: cursor },
      skip: 1,
    }),
    where: {
      status: 'READY',
    },
    orderBy: {
      createdAt: 'desc',
    },
  });

  // Cursor logic
  let nextCursor: string | null = null;
  if (videos.length > limit) {
    const nextItem = videos.pop();
    nextCursor = nextItem?.id ?? null;
  }

  // 🔥 STEP 1: Collect all video IDs
  const videoIds = videos.map(video => video.id);

  // 🔥 STEP 2: Fetch views count in ONE DB query
  const viewsGrouped = await this.prisma.videoView.groupBy({
    by: ['videoId'],
    where: {
      videoId: { in: videoIds },
    },
    _count: {
      videoId: true,
    },
  });

  // 🔥 STEP 3: Convert to map → { videoId : viewsCount }
  const viewMap: Record<string, number> = {};
  viewsGrouped.forEach(v => {
    viewMap[v.videoId] = v._count.videoId;
  });

  // 🔥 STEP 4: Attach views to each video
  const videosWithViews = videos.map(video => ({
    ...video,
    totalViews: viewMap[video.id] ?? 0,
  }));

  return {
    data: videosWithViews,
    nextCursor,
  };
}


  // ------------------- GET OFFLINE VIDEOS -------------------
  async getOfflineVideos(userId: string, deviceId: string) {
    return this.prisma.offlineVideo.findMany({
      where: {
        userId,
        deviceId,
        expiresAt: { gt: new Date() },
      },
      include: {
        video: {
          select: {
            id: true,
            title: true,
            thumbnailUrl: true,
            description: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  // 📱 GET REELS FEED (Short videos ≤ 50s)
async getReels(cursor?: string, limit = 10) {
  const videos = await this.prisma.video.findMany({
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    where: {
      status: 'READY',
      videoType: 'REEL',
    },
    orderBy: { createdAt: 'desc' },
  });

  let nextCursor: string | null = null;
  if (videos.length > limit) {
    const next = videos.pop();
    nextCursor = next?.id ?? null;
  }

  return {
    data: videos,
    nextCursor,
  };
}
// 🎬 GET LONG VIDEOS (Movies / Episodes)
async getLongVideos(cursor?: string, limit = 10) {
  const videos = await this.prisma.video.findMany({
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    where: {
      status: 'READY',
      videoType: 'LONG',
    },
    orderBy: { createdAt: 'desc' },
  });

  let nextCursor: string | null = null;
  if (videos.length > limit) {
    const next = videos.pop();
    nextCursor = next?.id ?? null;
  }

  return {
    data: videos,
    nextCursor,
  };
}


}



