import 'package:flutter_test/flutter_test.dart';
import 'package:rice_mill_erp/core/constants/enums.dart';
import 'package:rice_mill_erp/data/models/customer_model.dart';
import 'package:rice_mill_erp/domain/repositories/customer_repository.dart';
import 'package:rice_mill_erp/domain/repositories/transaction_repository.dart';
import 'package:rice_mill_erp/features/auth/presentation/cubit/auth_cubit.dart';
import 'package:rice_mill_erp/features/auth/presentation/cubit/auth_state.dart';
import 'package:rice_mill_erp/features/buy/presentation/cubit/buy_cubit.dart';
import 'package:rice_mill_erp/features/buy/presentation/cubit/buy_state.dart';
import 'package:rice_mill_erp/features/customers/presentation/cubit/customers_cubit.dart';
import 'package:rice_mill_erp/features/customers/presentation/cubit/customers_state.dart';
import 'package:rice_mill_erp/features/expenses/presentation/cubit/expenses_cubit.dart';
import 'package:rice_mill_erp/features/home/presentation/cubit/dashboard_cubit.dart';
import 'package:rice_mill_erp/features/reports/presentation/cubit/reports_cubit.dart';
import 'package:rice_mill_erp/features/sell/presentation/cubit/sell_cubit.dart';
import 'package:rice_mill_erp/features/sell/presentation/cubit/sell_state.dart';
import 'package:rice_mill_erp/features/stock/presentation/cubit/milling_cubit.dart';
import 'package:rice_mill_erp/features/stock/presentation/cubit/milling_state.dart';
import 'package:rice_mill_erp/features/stock/presentation/cubit/stock_cubit.dart';
import 'package:rice_mill_erp/injection_container.dart';

import 'support.dart';

/// One working day at a mill, through the same code the screens call.
void main() {
  late CustomerModel farmer, shop;

  setUpAll(() async {
    if (!noServer) await startApp();
  });

  Future<CustomerModel> customer(String name) async {
    final all = await sl<CustomerRepository>().getAllCustomers();
    return CustomerModel.fromEntity(
        all.getOrElse(() => []).firstWhere((c) => c.name == name), '');
  }

  test('a wrong password is refused, the right one opens the app', () async {
    final auth = sl<AuthCubit>();
    await auth.login(identifier: 'company@flow.lk', password: 'wrong-password');
    expect(auth.state.authStatus, isNot(AuthStatus.authenticated));
    await auth.login(identifier: 'company@flow.lk', password: password);
    expect(auth.state.authStatus, AuthStatus.authenticated);
    farmer = await customer('Farmer');
    shop = await customer('Shop');
    final all = await sl<CustomerRepository>().getAllCustomers();
    expect(all.getOrElse(() => []), hasLength(62));
  }, skip: noServer);

  test('buying: two batches become one unpaid bill', () async {
    final buy = sl<BuyCubit>();
    await buy.initialize();
    await buy.selectCustomer(farmer);
    buy
      ..updateVariety('Samba')
      ..setPricePerKg(100)
      ..updateWeight(600)
      ..updateBags(12)
      ..addToTempList()
      ..addBatchToSession()
      ..updateWeight(400)
      ..updateBags(8)
      ..addToTempList();
    // A double tap on Save
    await Future.wait(
        [buy.finalizeSessionToStock(), buy.finalizeSessionToStock()]);
    expect(buy.state.errorMessage, isNull);
    expect(buy.state.status, BuyStatus.success);

    final stock = sl<StockCubit>();
    await stock.loadStock();
    expect(stock.state.totalPaddyKg, 1000);
    expect(stock.state.totalPaddyBags, 20);
    expect((await customer('Farmer')).balance, -100000);
  }, skip: noServer);

  test('milling: paddy leaves, weighed rice and broken rice come in', () async {
    final milling = sl<MillingCubit>();
    await milling.loadAvailablePaddy();
    milling
      ..selectPaddy(milling.state.availablePaddy.single)
      ..updateInputWeight(1200);
    await milling.processMilling();
    expect(milling.state.status, MillingStatus.error, reason: 'over stock');

    milling.updateInputWeight(500);
    expect(milling.state.inputPaddyBags, 10);
    milling.updateActualOutput(riceKg: 320, brokenRiceKg: 20);
    await Future.wait([milling.processMilling(), milling.processMilling()]);
    expect(milling.state.errorMessage, isNull);
    expect(milling.state.status, MillingStatus.success);

    final stock = sl<StockCubit>();
    await stock.loadStock();
    expect(stock.state.totalPaddyKg, 500);
    expect(stock.state.totalRiceKg, 340);
  }, skip: noServer);

  test('selling: too much is refused, a double tap sells once', () async {
    final sell = sl<SellCubit>();
    await sell.initialize();
    sell
      ..selectCustomer(shop)
      ..selectStockItem(
          sell.state.availableStock.firstWhere((i) => i.currentQuantity == 320))
      ..updatePrice(200)
      ..updateQuantity(321);
    await sell.quickSell();
    expect(sell.state.status, isNot(SellStatus.success));

    sell.updateQuantity(100);
    await Future.wait([sell.quickSell(), sell.quickSell()]);
    expect(sell.state.errorMessage, isNull);
    expect(sell.state.status, SellStatus.success);
    expect(sell.state.generatedInvoiceId, isNotEmpty);
    expect((await customer('Shop')).balance, 20000);
  }, skip: noServer);

  test('deleting: refused with an unpaid bill, else the customer goes',
      () async {
    final customers = sl<CustomersCubit>();
    await customers.loadCustomers();
    final before = customers.state.customers.length;
    expect(await customers.deleteCustomer(farmer.id), isFalse);
    expect(customers.state.formErrorMessage, isNotEmpty);
    expect(customers.state.customers, hasLength(before));

    final other = customers.state.customers
        .firstWhere((c) => c.id != farmer.id && c.id != shop.id);
    expect(await customers.deleteCustomer(other.id), isTrue);
    expect(customers.state.customers, hasLength(before - 1));
  }, skip: noServer);

  test('payments: a part, then too much, then the rest', () async {
    final customers = sl<CustomersCubit>();
    await customers.loadCustomerDetail(shop.id);
    final bill = customers.state.customerTransactions.single;
    Future<void> pay(double amount) => customers.addPayment(
        transactionId: bill['_id'], amount: amount, method: PaymentMethod.cash);

    await Future.wait([pay(5000), pay(5000)]);
    expect(customers.state.formStatus, CustomerFormStatus.success);
    expect(customers.state.selectedCustomer!.balance, 15000);
    await pay(15000.5);
    expect(customers.state.formStatus, CustomerFormStatus.failure);
    expect((await customer('Shop')).balance, 15000);
    await customers.payAllOutstanding();
    expect(customers.state.selectedCustomer!.balance, 0);
  }, skip: noServer);

  test('home, reports and expenses show the same figures', () async {
    final expenses = sl<ExpensesCubit>();
    final now = DateTime.now();
    Future<void> add() => expenses.addExpense(
        title: 'Diesel',
        category: ExpenseCategory.other,
        amount: 1000,
        date: now);
    await Future.wait([add(), add()]);
    expect(expenses.state.errorMessage, isNull);
    expect(expenses.state.totalMonthlyExpenses, 1000);

    final home = sl<DashboardCubit>();
    await home.loadDashboard();
    final s = home.state;
    expect(s.errorMessage, isNull);
    expect([s.todayPurchases, s.todaySales, s.todayExpenses],
        [100000, 20000, 1000]);
    expect([s.totalPaddyStock, s.totalRiceStock], [500, 240]);
    expect([s.totalReceivables, s.totalPayables], [0, 100000]);
    expect(s.recentTransactions.map((t) => t.customerName),
        containsAll(['Farmer', 'Shop']));
    expect(s.weeklyTrend, hasLength(7));
    expect(s.weeklyActivity[6], {'buy': 100000.0, 'sell': 20000.0});
    // Unsold stock is not a loss
    expect(s.todayProfit, greaterThan(0));

    final reports = sl<ReportsCubit>();
    await reports.loadStockReport();
    await reports.loadCustomerReport();
    expect(reports.state.stockReport!['items'], isNotEmpty);
    expect(reports.state.customerReport!['totalPayable'], 100000);

    final list = await sl<TransactionRepository>().getTransactionsByDateRange(
        startDate: DateTime(now.year, now.month, now.day), endDate: now);
    expect(list.getOrElse(() => []), hasLength(2));
  }, skip: noServer);

  test('logging out leaves nothing for the next company', () async {
    await sl<AuthCubit>().logout();
    expect(sl<DashboardCubit>().state.todaySales, 0);
    expect(sl<StockCubit>().state.allItems, isEmpty);
    expect(sl<CustomersCubit>().state.customers, isEmpty);
    expect(sl<ExpensesCubit>().state.expenses, isEmpty);
    expect(sl<ReportsCubit>().state.stockReport, isNull);

    await sl<AuthCubit>()
        .login(identifier: 'company@show.lk', password: password);
    await sl<DashboardCubit>().loadDashboard();
    expect(sl<DashboardCubit>().state.todaySales, 552000);
  }, skip: noServer);
}
