import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../data/models/expense_model.dart';
import '../../../../data/models/transaction_model.dart';
import '../../../../domain/repositories/report_repository.dart';
import 'dashboard_state.dart';

/// The home screen's figures. The server counts them all in one call, so they
/// are the same numbers the reports show.
class DashboardCubit extends Cubit<DashboardState> {
  final ReportRepository _reportRepository;

  /// Only the newest answer counts, and none after a logout
  int _request = 0;

  DashboardCubit({required ReportRepository reportRepository})
      : _reportRepository = reportRepository,
        super(DashboardState.initial());

  Future<void> loadDashboard() async {
    final request = ++_request;
    // Only the first load covers the screen; later ones update the numbers.
    if (!state.isLoaded) {
      emit(state.copyWith(status: DashboardStatus.loading, clearError: true));
    }

    final result = await _reportRepository.getDashboardSummary();
    if (request != _request || isClosed) return;

    result.fold(
      (failure) => emit(state.copyWith(
        status: DashboardStatus.error,
        errorMessage: failure.message,
      )),
      _show,
    );
  }

  Future<void> refreshDashboard() => loadDashboard();

  void _show(Map<String, dynamic> summary) {
    Map<String, dynamic> part(String name) =>
        Map<String, dynamic>.from(summary[name] ?? const {});
    List<Map<String, dynamic>> rows(String name) => [
          for (final row in summary[name] ?? const [])
            Map<String, dynamic>.from(row)
        ];
    double amount(dynamic value) => (value as num?)?.toDouble() ?? 0;
    int count(dynamic value) => (value as num?)?.toInt() ?? 0;

    final today = part('today');
    final month = part('thisMonth');
    final stock = part('stock');
    final performance = part('performance');
    final trend = rows('weeklyTrend');

    emit(state.copyWith(
      status: DashboardStatus.loaded,
      clearError: true,
      todayPurchases: amount(today['buyAmount']),
      todaySales: amount(today['sellAmount']),
      todayExpenses: amount(today['operatingExpenses']),
      todayProfit: amount(today['profit']),
      todayBuyCount: count(today['buyTransactions']),
      todaySellCount: count(today['sellTransactions']),
      monthlyPurchases: amount(month['buyAmount']),
      monthlySales: amount(month['sellAmount']),
      monthlyExpenses: amount(month['operatingExpenses']),
      monthlyProfit: amount(month['profit']),
      monthlyBuyCount: count(month['buyTransactions']),
      monthlySellCount: count(month['sellTransactions']),
      totalPaddyStock: amount(stock['totalPaddyKg']),
      totalRiceStock: amount(stock['totalRiceKg']),
      totalStockValue: amount(stock['totalValue']),
      lowStockCount: count(stock['lowStockItems']),
      totalPaddyBoughtKg: amount(performance['totalPaddyBoughtKg']),
      totalRiceSoldKg: amount(performance['totalRiceSoldKg']),
      totalCustomers: count(summary['totalCustomers']),
      totalReceivables: amount(summary['totalReceivables']),
      totalPayables: amount(summary['totalPayables']),
      recentTransactions:
          rows('recentTransactions').map(TransactionModel.fromJson).toList(),
      recentExpenses:
          rows('recentExpenses').map(ExpenseModel.fromJson).toList(),
      weeklyTrend: trend,
      weeklyActivity: {
        for (final (i, day) in trend.indexed)
          i: {'buy': amount(day['buy']), 'sell': amount(day['sell'])}
      },
    ));
  }

  void clearError() => emit(state.copyWith(clearError: true));

  /// Reset dashboard state (on logout)
  void reset() {
    _request++;
    emit(DashboardState.initial());
  }
}
