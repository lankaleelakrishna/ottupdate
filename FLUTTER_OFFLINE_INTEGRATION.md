# 📱 Flutter Offline Download Integration Guide

## 🔄 Complete Flow

```
1. User clicks "Download"
   ↓
2. Request: POST /video/download/{videoId}
   ← Response: DownloadLicense { expiresAt, ... }
   ↓
3. Request: GET /video/offline-download/{videoId}?deviceId=xxx
   ← Response: Encrypted file + Header[X-Encryption-IV]
   ↓
4. Local decryption (AES-256-CBC)
   ↓
5. Save to app's documents directory
   ↓
6. Show in offline videos list
   ↓
7. On playback: Read from local storage
   ↓
8. On logout: Delete all offline files
```

---

## 1️⃣ CREATE DOWNLOAD LICENSE

### Request
```dart
Future<DownloadLicense> createDownloadLicense(String videoId) async {
  final response = await http.post(
    Uri.parse('$API_BASE/video/download/$videoId'),
    headers: {
      'Authorization': 'Bearer $jwtToken',
      'Content-Type': 'application/json',
    },
    body: json.encode({
      'deviceId': deviceId,  // Unique device identifier
    }),
  );

  if (response.statusCode == 201) {
    return DownloadLicense.fromJson(json.decode(response.body));
  }
  throw Exception('Failed to create license');
}
```

### Response
```json
{
  "id": "license-uuid",
  "videoId": "video-uuid",
  "userId": "user-uuid",
  "deviceId": "device-unique-id",
  "expiresAt": "2026-02-14T10:30:00Z",
  "createdAt": "2026-02-07T10:30:00Z"
}
```

---

## 2️⃣ DOWNLOAD ENCRYPTED FILE

### Request
```dart
Future<Uint8List> downloadOfflineVideo(String videoId, String deviceId) async {
  final uri = Uri.parse(
    '$API_BASE/video/offline-download/$videoId?deviceId=$deviceId'
  );

  final request = http.Request('GET', uri)
    ..headers['Authorization'] = 'Bearer $jwtToken';

  final downloadableLength = 0;
  StreamedResponse response;

  try {
    response = await request.send();

    if (response.statusCode == 200) {
      // 🔐 Extract IV from response header
      final encryptionIv = response.headers['x-encryption-iv'] ?? '';
      
      // Save IV temporarily (for decryption)
      await _saveIvTemporarily(videoId, encryptionIv);

      // Collect encrypted bytes
      final encryptedBytes = await response.stream.toBytes();
      return encryptedBytes;
    } else {
      throw Exception('Download failed: ${response.statusCode}');
    }
  } catch (e) {
    throw Exception('Download error: $e');
  }
}
```

---

## 3️⃣ DECRYPT LOCALLY (AES-256-CBC)

### Add Dependencies
```yaml
dependencies:
  flutter:
    sdk: flutter
  pointycastle: ^3.7.0
  encrypt: ^5.1.0
```

### Decryption Implementation
```dart
import 'package:encrypt/encrypt.dart' as encrypt;
import 'dart:convert';

Future<void> decryptAndSaveVideo(
  String videoId,
  Uint8List encryptedData,
) async {
  try {
    // 1. Get stored IV
    final ivHex = await _getStoredIv(videoId);
    final iv = encrypt.IV.fromBase64(ivHex);  // Or fromHex, depending on format

    // 2. Create encryption key (must match backend ENCRYPTION_KEY)
    // ⚠️ IMPORTANT: This should be obtained from secure storage, not hardcoded
    final keyString = 'your-encryption-key-from-env-or-secure-storage';
    final key = encrypt.Key.fromUtf8(keyString.padRight(32));

    // 3. Decrypt
    final encrypter = encrypt.Encrypter(encrypt.AES(key, mode: encrypt.AESMode.cbc));
    final decrypted = encrypter.decryptBytes(
      encrypt.Encrypted(encryptedData),
      iv: iv,
    );

    // 4. Save to app documents directory
    final Directory appDocDir = await getApplicationDocumentsDirectory();
    final String offlineDir = '${appDocDir.path}/offline_videos';
    
    await Directory(offlineDir).create(recursive: true);
    
    final videoFile = File('$offlineDir/$videoId.mp4');
    await videoFile.writeAsBytes(decrypted);

    // 5. Update local database
    await _saveOfflineVideoMetadata(
      videoId,
      videoFile.path,
      DateTime.now().add(Duration(days: 7)),
    );

    print('✅ Video decrypted and saved: ${videoFile.path}');
  } catch (e) {
    print('❌ Decryption error: $e');
    throw Exception('Failed to decrypt video: $e');
  }
}
```

---

## 4️⃣ PLAYBACK FROM LOCAL STORAGE

```dart
class OfflineVideoPlayer {
  Future<void> playOfflineVideo(String videoId) async {
    try {
      // Get video path from local DB
      final videoPath = await _getOfflineVideoPath(videoId);
      
      // Check if still valid (not expired)
      final license = await _getLicense(videoId);
      if (license.expiresAt.isBefore(DateTime.now())) {
        throw Exception('License expired');
      }

      // Play using VideoPlayer
      _videoController = VideoPlayerController.file(File(videoPath));
      await _videoController.initialize();
      await _videoController.play();
    } catch (e) {
      print('Error playing offline video: $e');
    }
  }

  // Clean up when done
  void disposeVideo() {
    _videoController.dispose();
  }
}
```

---

## 5️⃣ LOGOUT CLEANUP

```dart
Future<void> handleLogout() async {
  try {
    // 1. Delete all offline video files
    final Directory appDocDir = await getApplicationDocumentsDirectory();
    final String offlineDir = '${appDocDir.path}/offline_videos';
    final dir = Directory(offlineDir);
    
    if (dir.existsSync()) {
      dir.deleteSync(recursive: true);
      print('✅ Offline videos cleared');
    }

    // 2. Clear local offline metadata from Hive/SQLite
    await _clearOfflineVideoDatabase();

    // 3. Clear stored IVs
    await _clearStoredIvs();

    // 4. Clear JWT token
    await _tokenStorage.deleteToken();

    // 5. Navigate to login
    Get.offAllNamed('/login');
  } catch (e) {
    print('Error during logout cleanup: $e');
  }
}
```

---

## 6️⃣ LOCAL DATABASE SCHEMA (Hive/Sqflite)

### Model
```dart
@HiveType(typeId: 5)
class OfflineVideo {
  @HiveField(0)
  final String videoId;
  
  @HiveField(1)
  final String videoTitle;
  
  @HiveField(2)
  final String localFilePath;
  
  @HiveField(3)
  final String thumbnailUrl;
  
  @HiveField(4)
  final DateTime downloadedAt;
  
  @HiveField(5)
  final DateTime licenseExpiresAt;
  
  @HiveField(6)
  final String deviceId;

  OfflineVideo({
    required this.videoId,
    required this.videoTitle,
    required this.localFilePath,
    required this.thumbnailUrl,
    required this.downloadedAt,
    required this.licenseExpiresAt,
    required this.deviceId,
  });
}
```

### Save to Local DB
```dart
Future<void> _saveOfflineVideoMetadata(
  String videoId,
  String filePath,
  DateTime expiresAt,
) async {
  final box = Hive.box<OfflineVideo>('offline_videos');
  
  final offlineVideo = OfflineVideo(
    videoId: videoId,
    videoTitle: await _getVideoTitle(videoId),
    localFilePath: filePath,
    thumbnailUrl: await _getVideoThumbnail(videoId),
    downloadedAt: DateTime.now(),
    licenseExpiresAt: expiresAt,
    deviceId: deviceId,
  );

  await box.put(videoId, offlineVideo);
}
```

---

## 7️⃣ OFFLINE VIDEOS LIST PAGE

```dart
class OfflineVideosPage extends StatefulWidget {
  @override
  _OfflineVideosPageState createState() => _OfflineVideosPageState();
}

class _OfflineVideosPageState extends State<OfflineVideosPage> {
  late Box<OfflineVideo> _offlineVideos;

  @override
  void initState() {
    super.initState();
    _offlineVideos = Hive.box<OfflineVideo>('offline_videos');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('Offline Videos')),
      body: ValueListenableBuilder(
        valueListenable: _offlineVideos.listenable(),
        builder: (context, Box<OfflineVideo> box, _) {
          final videos = box.values
              .where((v) => v.licenseExpiresAt.isAfter(DateTime.now()))
              .toList();

          if (videos.isEmpty) {
            return Center(child: Text('No offline videos'));
          }

          return ListView.builder(
            itemCount: videos.length,
            itemBuilder: (context, index) {
              final video = videos[index];
              return ListTile(
                leading: Image.network(video.thumbnailUrl),
                title: Text(video.videoTitle),
                subtitle: Text(
                  'Expires: ${video.licenseExpiresAt.toString()}',
                ),
                trailing: IconButton(
                  icon: Icon(Icons.play_arrow),
                  onPressed: () => _playVideo(video),
                ),
              );
            },
          );
        },
      ),
    );
  }

  void _playVideo(OfflineVideo video) {
    Get.to(() => VideoPlayerPage(
      videoPath: video.localFilePath,
      title: video.videoTitle,
    ));
  }
}
```

---

## ⚠️ SECURITY CONSIDERATIONS

### 1. ENCRYPTION KEY MANAGEMENT
```dart
// ❌ DON'T: Hardcode the key
const String KEY = 'abc123...';

// ✅ DO: Load from secure storage
final key = await FlutterSecureStorage().read(key: 'encryption_key');

// ✅ BETTER: Get from backend (but then why encrypt locally?)
```

### 2. DEVICE ID UNIQUENESS
```dart
Future<String> getUniqueDeviceId() async {
  final deviceInfo = DeviceInfoPlugin();
  if (Platform.isAndroid) {
    final androidInfo = await deviceInfo.androidInfo;
    return androidInfo.id;  // Hardware ID
  } else if (Platform.isIOS) {
    final iosInfo = await deviceInfo.iosInfo;
    return iosInfo.identifierForVendor ?? 'unknown';
  }
  return 'unknown';
}
```

### 3. FILE STORAGE PERMISSIONS
```dart
// Request permissions before saving
if (Platform.isAndroid) {
  final status = await Permission.storage.request();
  if (!status.isGranted) {
    throw Exception('Storage permission denied');
  }
}
```

### 4. LICENSE EXPIRY CHECK
```dart
// Before starting playback, always verify license
bool isLicenseValid(OfflineVideo video) {
  return video.licenseExpiresAt.isAfter(DateTime.now());
}
```

---

## 📊 USER EXPERIENCE FLOW

```
User Home
  ↓
Click "Download" button on video
  ↓
[Show progress dialog: "Requesting license..."]
  ↓
POST /video/download → Get license ✅
  ↓
[Show progress dialog: "Downloading..."]
  ↓
GET /video/offline-download → Get encrypted file (shows progress) ✅
  ↓
[Show progress dialog: "Decrypting..."]
  ↓
Decrypt locally (AES-256) ✅
  ↓
[Show success: "Downloaded! Available for 7 days"]
  ↓
Video appears in "Offline Videos" list
  ↓
User can play offline (no internet needed)
  ↓
On logout: All offline videos deleted
```

---

## 🐛 TROUBLESHOOTING

| Issue | Cause | Solution |
|-------|-------|----------|
| "No valid download license" | License expired or device mismatch | Recreate license |
| "Decryption failed" | Wrong encryption key | Check ENCRYPTION_KEY env var |
| "File not found" | IV not stored properly | Save IV before decrypting |
| "Storage permission denied" | Android R+ scoped storage | Use getApplicationDocumentsDirectory() |
| "Video won't play" | File corrupted during decryption | Retry download |

---

## ✅ CHECKLIST

- [ ] Add `encrypt` and `pointycastle` to pubspec.yaml
- [ ] Implement `createDownloadLicense()` function
- [ ] Implement `downloadOfflineVideo()` function
- [ ] Implement `decryptAndSaveVideo()` function
- [ ] Set up Hive for offline video metadata
- [ ] Create `OfflineVideosPage` widget
- [ ] Implement logout cleanup
- [ ] Test on physical device (not emulator)
- [ ] Test license expiry (create, wait 7+ days or mock)
- [ ] Test device binding (try different device)
- [ ] Verify encrypted files are actually deleted on logout

---

**Created:** 2026-02-07  
**Status:** Ready for Implementation  
**Est. Time:** 2-3 days for complete integration
