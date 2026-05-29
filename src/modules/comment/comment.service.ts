import {
  Injectable,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class CommentService {
  constructor(private readonly prisma: PrismaService) {}

  // ⭐ CREATE top-level comment
  async addComment(userId: string, dto: any) {
    return this.prisma.comment.create({
      data: {
        content: dto.content,
        videoId: dto.videoId,
        userId,
        parentId: null,
      },
      include: {
        user: true,
        replies: true,
      },
    });
  }

  // ⭐ CREATE reply
  async replyComment(userId: string, dto: any) {
    const parent = await this.prisma.comment.findUnique({
      where: { id: dto.parentId },
    });

    if (!parent) throw new NotFoundException('Parent comment not found');

    if (parent.videoId !== dto.videoId) {
      throw new ForbiddenException('Reply must be in same video');
    }

    return this.prisma.comment.create({
      data: {
        content: dto.content,
        videoId: dto.videoId,
        userId,
        parentId: dto.parentId,
      },
      include: {
        user: true,
        replies: true,
      },
    });
  }

  // ⭐ FETCH threaded comments
  async getThreadedComments(videoId: string) {
    return this.prisma.comment.findMany({
      where: { videoId, parentId: null },
      include: {
        user: true,
        replies: {
          include: {
            user: true,
            replies: {
              include: {
                user: true,
                replies: {
                  include: { user: true },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  // ⭐ DELETE comment
  async deleteComment(user: any, id: string) {
    const comment = await this.prisma.comment.findUnique({
      where: { id },
    });

    if (!comment) throw new NotFoundException('Comment not found');

    if (user.role === 'USER' || user.role === 'PRODUCER') {
      if (comment.userId !== user.id) {
        throw new ForbiddenException('Cannot delete others comment');
      }
    }

    await this.prisma.comment.delete({ where: { id } });

    return { message: 'Deleted successfully' };
  }

  // ⭐ ADMIN get all
  async adminGetAll() {
    return this.prisma.comment.findMany({
      include: { user: true, video: true },
    });
  }
  // ⭐ COUNT all comments (including replies) for a video
async getCommentCount(videoId: string) {
  const count = await this.prisma.comment.count({
    where: { videoId },
  });

  return { count };
}

}
