import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class RecommendationService {
  constructor(private readonly prisma: PrismaService) {}

  /* ---------------- TRENDING ---------------- */
  async trendingVideos(limit = 10) {
    return this.prisma.video.findMany({
      where: {
        status: { in: ['READY', 'APPROVED'] },
      },
      include: {
        _count: {
          select: {
            videoViews: true,
            likes: true,
            comments: true,
          },
        },
      },
      orderBy: [
        { videoViews: { _count: 'desc' } },
        { likes: { _count: 'desc' } },
        { createdAt: 'desc' },
      ],
      take: limit,
    });
  }

  /* ---------------- USER BASED ---------------- */
  async recommendedForUser(userId: string, limit = 10) {
    const watched = await this.prisma.watchHistory.findMany({
      where: { userId },
      select: { videoId: true },
    });

    const watchedIds = watched.map(w => w.videoId);

    return this.prisma.video.findMany({
      where: {
        status: { in: ['READY', 'APPROVED'] },
        ...(watchedIds.length && { id: { notIn: watchedIds } }),
      },
      include: {
        _count: {
          select: {
            videoViews: true,
            likes: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  /* ---------------- HOME ---------------- */
  async homeRecommendations(userId: string) {
    const watchedCount = await this.prisma.watchHistory.count({
      where: { userId },
    });

    return {
      recommended: watchedCount
        ? await this.recommendedForUser(userId, 10)
        : [],
      trending: await this.trendingVideos(10),
    };
  }
}
