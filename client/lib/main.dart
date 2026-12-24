import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'app.dart';
import 'core/constants/si_strings.dart';
import 'core/utils/bloc_observer.dart';
import 'injection_container.dart' as di;

void main() {
  // Names, prices and errors must not end up in the log of a customer's phone.
  if (kReleaseMode) debugPrint = (String? message, {int? wrapWidth}) {};

  // An error after the start must not replace the running app.
  var appStarted = false;

  runZonedGuarded(
    () async {
      WidgetsFlutterBinding.ensureInitialized();

      if (!kIsWeb && (Platform.isAndroid || Platform.isIOS)) {
        await SystemChrome.setPreferredOrientations([
          DeviceOrientation.portraitUp,
          DeviceOrientation.portraitDown,
        ]);
      }

      SystemChrome.setSystemUIOverlayStyle(
        const SystemUiOverlayStyle(
          statusBarColor: Colors.transparent,
          statusBarIconBrightness: Brightness.dark,
          systemNavigationBarColor: Colors.white,
          systemNavigationBarIconBrightness: Brightness.dark,
        ),
      );

      await di.initDependencies();
      await SiStrings.initialize();
      if (kDebugMode) Bloc.observer = AppBlocObserver();

      runApp(const RiceMillApp());
      appStarted = true;
    },
    (Object error, StackTrace stack) {
      debugPrint('Unhandled error: $error\n$stack');
      if (!appStarted) runApp(const _StartupFailed());
    },
  );
}

class _StartupFailed extends StatelessWidget {
  const _StartupFailed();

  @override
  Widget build(BuildContext context) => const MaterialApp(
        home: Scaffold(
          body: Center(
            child: Padding(
              padding: EdgeInsets.all(32),
              child: Text(
                'යෙදුම ආරම්භ කළ නොහැකි විය. වසා නැවත විවෘත කරන්න.\n\n'
                'The app could not start. Close it and open it again.',
                textAlign: TextAlign.center,
              ),
            ),
          ),
        ),
      );
}
