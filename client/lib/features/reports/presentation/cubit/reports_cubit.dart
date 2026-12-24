import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../domain/repositories/report_repository.dart';
import 'reports_state.dart';

class ReportsCubit extends Cubit<ReportsState> {
  final ReportRepository _reportRepository;

  /// Goes up at logout, so a late answer cannot show the old company's figures
  int _session = 0;

  ReportsCubit({required ReportRepository reportRepository})
      : _reportRepository = reportRepository,
        super(const ReportsState());

  Future<void> loadDashboardSummary() => _load(
      _reportRepository.getDashboardSummary,
      (report) => state.copyWith(dashboardSummary: report));

  Future<void> loadStockReport() => _load(_reportRepository.getStockReport,
      (report) => state.copyWith(stockReport: report));

  Future<void> loadCustomerReport() => _load(
      _reportRepository.getCustomerReport,
      (report) => state.copyWith(customerReport: report));

  Future<void> _load(
    Future<Report> Function() request,
    ReportsState Function(Map<String, dynamic>) put,
  ) async {
    final session = _session;
    emit(state.copyWith(status: ReportsStatus.loading));
    final result = await request();
    if (session != _session || isClosed) return;
    emit(result.fold(
      (failure) => state.copyWith(
          status: ReportsStatus.error, errorMessage: failure.message),
      (report) => put(report).copyWith(status: ReportsStatus.loaded),
    ));
  }

  /// Reset reports state (on logout)
  void reset() {
    _session++;
    emit(const ReportsState());
  }
}
