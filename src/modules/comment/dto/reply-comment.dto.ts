import { IsNotEmpty, IsString } from 'class-validator';

export class ReplyCommentDto {
  @IsNotEmpty()
  @IsString()
  content: string;

  @IsNotEmpty()
  @IsString()
  videoId: string;   // UUID

  @IsNotEmpty()
  @IsString()
  parentId: string;  // UUID
}
