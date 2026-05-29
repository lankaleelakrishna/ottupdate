import { Process, Processor } from '@nestjs/bull';
import type { Job } from 'bull';
import { PrismaService } from '../../prisma/prisma.service';
import { supabase } from '../../config/supabase';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegPath from 'ffmpeg-static';
import ffprobePath from 'ffprobe-static';

import * as fs from 'node:fs';
import * as path from 'node:path';
import { encryptFile } from './utils/encryption';

ffmpeg.setFfmpegPath(ffmpegPath as string);
ffmpeg.setFfprobePath(ffprobePath.path);

@Processor('video')
export class VideoProcessor {
  constructor(private readonly prisma: PrismaService) {}

  private async uploadToSupabase(
    bucket: string,
    buffer: Buffer,
    mimeType: string,
    filePath: string,
  ) {
    const { error } = await supabase.storage.from(bucket).upload(filePath, buffer, {
      contentType: mimeType,
      upsert: true,
    });

    if (error) throw new Error(error.message);
    return supabase.storage.from(bucket).getPublicUrl(filePath).data.publicUrl;
  }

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

  // 🔥 NEW — Get video duration using ffprobe
  private getDuration(filePath: string): Promise<number> {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(filePath, (err, metadata) => {
        if (err) return reject(err);
        const duration = metadata.format.duration || 0;
        resolve(Math.floor(duration));
      });
    });
  }

  @Process('process-video')
  async handleVideoProcessing(job: Job<{ videoId: string; originalUrl: string }>) {
    const { videoId, originalUrl } = job.data;

    try {
      const tmpDir = `tmp/${videoId}`;
      fs.mkdirSync(tmpDir, { recursive: true });
      const originalPath = path.join(tmpDir, 'original.mp4');

      // 1️⃣ Download original from Supabase
      const response = await fetch(originalUrl);
      const buffer = Buffer.from(await response.arrayBuffer());
      fs.writeFileSync(originalPath, buffer);

      // 🔥🔥🔥 AUTO DETECT REEL vs LONG (MOST IMPORTANT)
      const duration = await this.getDuration(originalPath);
      const videoType = duration <= 50 ? 'REEL' : 'LONG';

      console.log('🎬 Video duration:', duration, 'seconds');
      console.log('📱 Detected video type:', videoType);

      await this.prisma.video.update({
        where: { id: videoId },
        data: {
          duration,
          videoType,
        },
      });
      // 🔥🔥🔥 END REELS LOGIC

      // 2️⃣ Convert to multiple qualities
      const qualities = [
        { h: 360, key: 'video360Url' },
        { h: 480, key: 'video480Url' },
        { h: 720, key: 'video720Url' },
        { h: 1080, key: 'video1080Url' },
      ];

      const urls: Record<string, string> = {};

      await Promise.all(
        qualities.map(async (q) => {
          const out = path.join(tmpDir, `${q.h}.mp4`);
          await this.convert(originalPath, out, q.h);

          urls[q.key] = await this.uploadToSupabase(
            'videos',
            fs.readFileSync(out),
            'video/mp4',
            `${videoId}/${q.h}p.mp4`,
          );

          const progress = Math.round((Object.keys(urls).length / qualities.length) * 50);
          job.progress(progress);
        }),
      );

      // 3️⃣ Generate HLS stream
      const hlsDir = path.join(tmpDir, 'hls');
      await this.generateHls(originalPath, hlsDir);

      for (const file of fs.readdirSync(hlsDir)) {
        await this.uploadToSupabase(
          'videos',
          fs.readFileSync(path.join(hlsDir, file)),
          'application/vnd.apple.mpegurl',
          `${videoId}/hls/${file}`,
        );
      }

      job.progress(75);

      // 4️⃣ Encrypt offline file
      const offlineDir = path.join(process.cwd(), 'secure-storage', videoId);
      fs.mkdirSync(offlineDir, { recursive: true });
      const offlineEncPath = path.join(offlineDir, 'offline.enc');
      const { iv: offlineIv } = encryptFile(originalPath, offlineEncPath);

      job.progress(85);

      // 5️⃣ Update DB final status
      await this.prisma.video.update({
        where: { id: videoId },
        data: {
          ...urls,
          status: 'READY',
          encryptionIv: offlineIv,
        },
      });

      job.progress(100);

      fs.rmSync(tmpDir, { recursive: true, force: true });

      return { message: 'Video processed successfully', videoId, offlineIv };
    } catch (error) {
      console.error(`Video processing failed for ${videoId}:`, error);
      await this.prisma.video.update({
        where: { id: videoId },
        data: { status: 'FAILED' },
      });
      throw error;
    }
  }
}
