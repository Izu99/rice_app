import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:logger/logger.dart';
import 'package:rice_mill_erp/core/constants/api_endpoints.dart';
import 'package:rice_mill_erp/core/constants/si_strings.dart';
import 'package:rice_mill_erp/injection_container.dart' as di;
import 'package:shared_preferences/shared_preferences.dart';

/// These tests run the app's real code against the real server code:
///   node server/test/app-server.js 5055
///   flutter test --dart-define=API_URL=http://127.0.0.1:5055/api
/// Without that address they are skipped, so they can never reach live data.
final bool noServer = !ApiEndpoints.baseUrl.startsWith('http://127.0.0.1');

const password = 'Password123';

Future<void> startApp() async {
  debugPrint = (String? message, {int? wrapWidth}) {};
  Logger.level = Level.off;
  final binding = TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = null; // allow real requests
  SharedPreferences.setMockInitialValues({});
  FlutterSecureStorage.setMockInitialValues({});
  final messenger = binding.defaultBinaryMessenger;
  messenger.setMockMethodCallHandler(
      const MethodChannel('dev.fluttercommunity.plus/connectivity'),
      (_) async => 'wifi');
  messenger.setMockMethodCallHandler(
      const MethodChannel('dev.fluttercommunity.plus/connectivity_status'),
      (_) async => null);
  await di.initDependencies();
  await SiStrings.initialize();
}

/// Real fonts: the test font is far wider and would report false overflows.
Future<void> loadFonts() async {
  final manifest = jsonDecode(await rootBundle.loadString('FontManifest.json'));
  for (final family in manifest) {
    final loader = FontLoader(family['family']);
    for (final font in family['fonts']) {
      loader.addFont(rootBundle.load(font['asset']));
    }
    await loader.load();
  }
}
