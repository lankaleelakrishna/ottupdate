import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class WatchHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async track(userId: string, videoId: string, watched: number, total: number) {
    // Sanitize inputs
    const safeWatched = Math.max(0, watched ?? 0);
    const safeTotal = Math.max(0, total ?? 0);
    
    // Calculate percent safely (avoid NaN)
    const safePercent =
      safeTotal > 0
        ? Math.min(100, (safeWatched / safeTotal) * 100)
        : 0;
    
    const completed = safePercent >= 90;

    /* ---------- RESUME (VideoProgress) ---------- */
    if (safeWatched > 0) {
      await this.prisma.videoProgress.upsert({
        where: {
          userId_videoId: {
            userId,
            videoId,
          },
        },
        update: {
          position: safeWatched,
        },
        create: {
          userId,
          videoId,
          position: safeWatched,
        },
      });
    }

    /* ---------- WATCH HISTORY ---------- */
    const history = await this.prisma.watchHistory.findUnique({
      where: {
        userId_videoId: { userId, videoId },
      },
    });
 
    if (history) {
      return this.prisma.watchHistory.update({
        where: { id: history.id },
        data: {
          watchSeconds: safeWatched,
          totalSeconds: safeTotal,
          watchPercent: safePercent,
          isCompleted: completed,
          lastWatchedAt: new Date(),
        },
      });
    }

    return this.prisma.watchHistory.create({
      data: {
        userId,
        videoId,
        watchSeconds: safeWatched,
        totalSeconds: safeTotal,
        watchPercent: safePercent,
        isCompleted: completed,
      },
    });
  }

  /* -------- CONTINUE WATCHING -------- */
  async continueWatching(userId: string, limit = 20) {
    // ✅ FIX: Select only needed fields to reduce query size
    // ✅ Add pagination limit to prevent large result sets
    return this.prisma.videoProgress.findMany({
      where: { userId },
      select: {
        id: true,
        videoId: true,
        position: true,
        updatedAt: true,
        video: {
          select: {
            id: true,
            title: true,
            thumbnailUrl: true,
            description: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit, // Limit results to prevent large queries
    });
  }

  /* -------- FULL WATCH HISTORY -------- */
  async userHistory(userId: string, limit = 50) {
    // ✅ FIX: Select only needed fields + pagination
    return this.prisma.watchHistory.findMany({
      where: { userId },
      select: {
        id: true,
        videoId: true,
        watchSeconds: true,
        totalSeconds: true,
        watchPercent: true,
        isCompleted: true,
        lastWatchedAt: true,
        video: {
          select: {
            id: true,
            title: true,
            thumbnailUrl: true,
            description: true,
          },
        },
      },
      orderBy: { lastWatchedAt: 'desc' },
      take: limit, // Limit results
    });
  }
}
