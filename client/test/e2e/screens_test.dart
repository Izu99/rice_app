import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rice_mill_erp/app.dart';
import 'package:rice_mill_erp/core/constants/si_strings.dart';
import 'package:rice_mill_erp/data/models/customer_model.dart';
import 'package:rice_mill_erp/domain/repositories/customer_repository.dart';
import 'package:rice_mill_erp/features/auth/presentation/cubit/auth_cubit.dart';
import 'package:rice_mill_erp/features/buy/presentation/cubit/buy_cubit.dart';
import 'package:rice_mill_erp/features/profile/presentation/cubit/profile_cubit.dart';
import 'package:rice_mill_erp/features/sell/presentation/cubit/sell_cubit.dart';
import 'package:rice_mill_erp/features/store/presentation/cubit/store_cubit.dart';
import 'package:rice_mill_erp/features/store/presentation/screens/add_listing_page.dart';
import 'package:rice_mill_erp/features/store/presentation/screens/store_home_page.dart';
import 'package:rice_mill_erp/injection_container.dart';
import 'package:rice_mill_erp/routes/app_router.dart';

import 'support.dart';

/// Opens every screen with real data and fails on any error or overflow.
/// One size per run: --dart-define=SIZE=small|phone|tablet
/// SHOTS=folder also saves a picture of each.
const _size = String.fromEnvironment('SIZE', defaultValue: 'phone');
const _languages = String.fromEnvironment('LANGS', defaultValue: 'si,en');
const _sizes = {
  'small': Size(320, 568),
  'phone': Size(384, 800),
  'tablet': Size(800, 1280),
};
final _shots = Platform.environment['SHOTS'];

void main() {
  testWidgets('every screen fits: $_size', (tester) async {
    final size = _sizes[_size]!;
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = size;
    addTearDown(tester.view.reset);

    final problems = <String>{};
    var where = '';
    final before = FlutterError.onError;
    final printBefore = debugPrint;
    FlutterError.onError = (details) {
      final at = details
          .toString()
          .split('\n')
          .where((line) => line.contains('.dart:'))
          .take(2)
          .join(' ')
          .replaceAll(RegExp(r'\s+'), ' ');
      problems
          .add('$where: ${details.exceptionAsString().split('\n').first} $at');
    };

    await tester.runAsync(() async {
      await startApp();
      await loadFonts();
    });
    final boundary = GlobalKey();
    await tester
        .pumpWidget(RepaintBoundary(key: boundary, child: const RiceMillApp()));

    Future<void> settle() async {
      for (var i = 0; i < 6; i++) {
        await tester
            .runAsync(() => Future.delayed(const Duration(milliseconds: 60)));
        await tester.pump(const Duration(milliseconds: 250));
      }
    }

    Future<void> shoot(String path) async {
      if (_shots == null) return;
      await tester.runAsync(() async {
        final image = await (boundary.currentContext!.findRenderObject()
                as RenderRepaintBoundary)
            .toImage();
        final png = await image.toByteData(format: ui.ImageByteFormat.png);
        final name = path.replaceAll(RegExp(r'[^a-z]+'), '_');
        File('$_shots/${_size}_${SiStrings.code}$name.png')
            .writeAsBytesSync(png!.buffer.asUint8List());
      });
    }

    // Saving waits for the server, which is slower on a busy computer
    Future<void> formCloses(Finder save) async {
      for (var i = 0; i < 20 && save.evaluate().isNotEmpty; i++) {
        await settle();
      }
      expect(save, findsNothing, reason: 'the staff form did not save');
      await settle();
    }

    final router = sl<AppRouter>().router;
    Future<void> open(String path, {Widget? page}) async {
      where = '${SiStrings.code} $path';
      if (page == null) {
        router.go(path);
      } else {
        // The marketplace has no route of its own
        tester
            .state<NavigatorState>(find.byType(Navigator).first)
            .push(MaterialPageRoute<void>(builder: (_) => page));
      }
      await settle();
      // Overflows further down only show once they are scrolled in
      for (final list in find.byType(Scrollable).evaluate().toList()) {
        if (!list.mounted) continue;
        final position =
            ((list as StatefulElement).state as ScrollableState).position;
        if (position.axis != Axis.vertical || !position.hasContentDimensions) {
          continue;
        }
        for (var y = 0.0; y < position.maxScrollExtent; y += size.height / 2) {
          position.jumpTo(y);
          await tester.pump();
        }
        position.jumpTo(0);
        await tester.pump();
      }
      await shoot(path);
      if (page != null) {
        tester.state<NavigatorState>(find.byType(Navigator).first).pop();
        await settle();
      }
    }

    for (final language in _languages.split(',')) {
      await tester
          .runAsync(() async => sl<ProfileCubit>().changeLanguage(language));
      await settle();
      expect(SiStrings.code, language);
      for (final path in [
        '/login',
        '/register',
        '/terms',
        '/privacy',
        '/about',
        '/data-deletion',
      ]) {
        await open(path);
      }

      late CustomerModel customer;
      await tester.runAsync(() async {
        await sl<AuthCubit>()
            .login(identifier: 'company@show.lk', password: password);
        final all = await sl<CustomerRepository>().getAllCustomers();
        customer = CustomerModel.fromEntity(
            all
                .getOrElse(() => [])
                .firstWhere((c) => c.name.startsWith('New Sri Lanka')),
            '');
        await sl<BuyCubit>().initialize();
        await sl<BuyCubit>().selectCustomer(customer);
        sl<BuyCubit>()
          ..setPricePerKg(128.5)
          ..updateWeight(12500.5)
          ..updateBags(250)
          ..addToTempList()
          ..addBatchToSession()
          ..updateWeight(400)
          ..updateBags(8)
          ..addToTempList();
        await sl<SellCubit>().initialize();
        sl<SellCubit>()
          ..selectCustomer(customer)
          ..selectStockItem(sl<SellCubit>().state.availableStock.first)
          ..updatePrice(230)
          ..updateQuantity(250);
      });
      for (final path in [
        '/home',
        '/home/detailed-dashboard',
        '/buy',
        '/buy/process',
        '/buy/add-customer',
        '/sell',
        '/sell/process',
        '/stock',
        '/stock/milling',
        '/customers',
        '/customers/add',
        '/customers/detail/${customer.id}',
        '/customers/edit/${customer.id}',
        '/expenses',
        '/expenses/add',
        '/reports',
        '/reports/daily',
        '/reports/stock',
        '/reports/customer',
        '/prices',
        '/prices/add',
        '/prices/district/Polonnaruwa',
        '/profile',
        '/profile/staff',
      ]) {
        await open(path);
      }

      // The owner adds a staff login through the form, then turns it off
      if (language == _languages.split(',').first) {
        await open('/profile/staff');
        await tester.tap(find.byIcon(Icons.person_add_alt_1_rounded));
        await settle();
        await shoot('/profile/staff/form');
        final save = find.byType(FilledButton);
        await tester.ensureVisible(save);
        await tester.tap(save);
        await settle();
        expect(save, findsOneWidget, reason: 'an empty form must not save');
        final fields = find.byType(TextFormField);
        await tester.enterText(fields.at(0), 'Nimal Perera');
        await tester.enterText(fields.at(1), '0779876543');
        await tester.enterText(fields.at(2), password);
        await tester.ensureVisible(save);
        await tester.tap(save);
        await formCloses(save);

        // The new person is last, below the edge of a small phone
        final row = find.widgetWithText(ListTile, 'Nimal Perera');
        await tester.scrollUntilVisible(row, 100,
            scrollable: find.byType(Scrollable).last);
        await tester.ensureVisible(row);
        await tester.pump();
        await tester.tap(row);
        await settle();
        await tester.ensureVisible(find.byType(Switch));
        await tester.pump();
        await tester.tap(find.byType(Switch));
        await tester.pump();
        await tester.ensureVisible(save);
        await tester.tap(save);
        await formCloses(save);
        await tester.scrollUntilVisible(row, 100,
            scrollable: find.byType(Scrollable).last);
        expect(
            find.textContaining(tr('අක්‍රියයි', 'Turned off')), findsOneWidget);
      }
      await open('/store', page: const StoreHomePage());
      await open('/store/add',
          page: BlocProvider(
              create: (_) => sl<StoreCubit>(), child: const AddListingPage()));
      await tester.runAsync(sl<AuthCubit>().logout);
      await settle();

      await tester.runAsync(() => sl<AuthCubit>()
          .login(identifier: 'root@admin.lk', password: password));
      for (final path in [
        '/admin',
        '/admin/companies',
        '/admin/companies/add',
        '/admin/reports',
        '/admin/settings',
        '/admin/prices',
      ]) {
        await open(path);
      }
      await tester.runAsync(sl<AuthCubit>().logout);
      await settle();
    }

    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 5));
    FlutterError.onError = before;
    debugPrint = printBefore;
    expect(problems.toList(), isEmpty);
  }, skip: noServer, timeout: const Timeout(Duration(minutes: 4)));
}
