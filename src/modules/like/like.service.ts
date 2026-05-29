import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class LikeService {
  constructor(private readonly prisma: PrismaService) {}

  // ⭐ LIKE A VIDEO (safe from duplicate taps)
  async likeVideo(videoId: string, userId: string) {
    try {
      return await this.prisma.like.create({
        data: { videoId, userId },
      });
    } catch {
      // Because of @@unique([userId, videoId])
      // If user already liked, Prisma throws error — we safely ignore
      return null;
    }
  }

  // ⭐ UNLIKE A VIDEO
  async unlikeVideo(videoId: string, userId: string) {
    return this.prisma.like.deleteMany({
      where: { videoId, userId },
    });
  }

  // ⭐ GET ALL LIKES FOR A VIDEO (ADMIN PANEL USE)
  async getLikes(videoId: string) {
    return this.prisma.like.findMany({
      where: { videoId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            role: true,
          },
        },
      },
    });
  }

  // ⭐ LIKE COUNT + IS LIKED (FOR REELS / MOBILE UI)
  async getLikeInfo(videoId: string, userId: string) {
    const count = await this.prisma.like.count({
      where: { videoId },
    });

    const isLiked = await this.prisma.like.findFirst({
      where: { videoId, userId },
    });

    return {
      count,
      isLiked: !!isLiked,
    };
  }
}
