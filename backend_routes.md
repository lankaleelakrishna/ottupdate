# Backend API Routes Documentation

**Total Routes:** 56

## 1. Authentication (`/auth`) - 9 Routes

- `POST /auth/register` - Register a new user
- `POST /auth/superadmin-register` - Register a superadmin (requires guard)
- `POST /auth/login` - Login (sends OTP)
- `POST /auth/verify` - Verify OTP
- `POST /auth/refresh-token` - Refresh JWT token
- `POST /auth/logout` - Logout user
- `POST /auth/forgot-password` - Request password reset
- `POST /auth/reset-password` - Reset password with token
- `GET /auth/me` - Get current user details

## 2. Users (`/user`) - 10 Routes

- `GET /user/profile` - Get user profile
- `PUT /user/profile/update` - Update user profile
- `POST /user/profile/photo` - Upload profile photo
- `PUT /user/profile/photo` - Update profile photo
- `GET /user/profile/photo` - Get profile photo
- `GET /user/all` - Get all users (Admin/SuperAdmin)
- `GET /user/:id` - Get specific user (Admin/SuperAdmin)
- `PUT /user/block/:id` - Block user (Admin/SuperAdmin)
- `PUT /user/unblock/:id` - Unblock user (Admin/SuperAdmin)
- `PUT /user/parental-control-toggle` - Toggle parental control (User)

## 3. Videos (`/video`) - 9 Routes

- `POST /video/upload` - Upload video (Producer)
- `POST /video/upload-thumbnail/:id` - Upload thumbnail (Producer)
- `PUT /video/update/:id` - Update video details
- `POST /video/approve/:id` - Approve video (Admin)
- `GET /video/secure-stream/:id` - Get secure stream URL
- `POST /video/view/:id` - Mark video as viewed
- `POST /video/download/:id` - Create download license
- `GET /video/:id` - Get video details
- `GET /video` - Get all videos (with pagination)

## 4. Comments (`/comments`) - 6 Routes

- `POST /comments` - Post a comment
- `POST /comments/reply` - Reply to a comment
- `GET /comments/:videoId/count` - Get comment count for video
- `GET /comments/:videoId` - Get threaded comments for video
- `DELETE /comments/:id` - Delete comment
- `GET /comments` - Get all comments (Admin)

## 5. Playlists (`/playlists`) - 5 Routes

- `POST /playlists` - Create playlist
- `POST /playlists/:id/add-video` - Add video to playlist
- `GET /playlists/:id` - Get playlist details
- `DELETE /playlists/remove-video/:playlistVideoId` - Remove video from playlist
- `GET /playlists/:playlistId/video/:videoId` - Get specific video in playlist

## 6. Roles (`/roles`) - 4 Routes

- `GET /roles` - Get all roles (SuperAdmin)
- `POST /roles/assign` - Assign role to user (SuperAdmin)
- `PUT /roles/update/:id` - Update user role (SuperAdmin)
- `DELETE /roles/reset/:id` - Reset user role (SuperAdmin)

## 7. Likes (`/likes`) - 4 Routes

- `GET /likes/:videoId/count` - Get like count & status
- `GET /likes/:videoId` - Get likes for video
- `POST /likes/:videoId` - Like a video
- `DELETE /likes/:videoId` - Unlike a video

## 8. Recommendations (`/recommendations`) - 3 Routes

- `GET /recommendations/for-you` - Get personalized recommendations
- `GET /recommendations/trending` - Get trending videos
- `GET /recommendations/home` - Get home screen recommendations

## 9. Watch History (`/watch-history`) - 3 Routes

- `POST /watch-history/track` - Track watch progress
- `GET /watch-history/continue-watching` - Get continue watching list
- `GET /watch-history` - Get full watch history

## 10. Albums (`/albums`) - 2 Routes

- `POST /albums` - Create album
- `GET /albums/:id` - Get album details

## 11. App (Root) - 1 Route

- `GET /` - Health check/Welcome message
