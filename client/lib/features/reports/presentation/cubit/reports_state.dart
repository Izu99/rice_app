import 'package:equatable/equatable.dart';

enum ReportsStatus { initial, loading, loaded, error }

class ReportsState extends Equatable {
  final ReportsStatus status;
  final Map<String, dynamic>? dashboardSummary;
  final Map<String, dynamic>? stockReport;
  final Map<String, dynamic>? customerReport;
  final String? errorMessage;

  const ReportsState({
    this.status = ReportsStatus.initial,
    this.dashboardSummary,
    this.stockReport,
    this.customerReport,
    this.errorMessage,
  });

  /// The error message lasts for one state only
  ReportsState copyWith({
    ReportsStatus? status,
    Map<String, dynamic>? dashboardSummary,
    Map<String, dynamic>? stockReport,
    Map<String, dynamic>? customerReport,
    String? errorMessage,
  }) =>
      ReportsState(
        status: status ?? this.status,
        dashboardSummary: dashboardSummary ?? this.dashboardSummary,
        stockReport: stockReport ?? this.stockReport,
        customerReport: customerReport ?? this.customerReport,
        errorMessage: errorMessage,
      );

  @override
  List<Object?> get props =>
      [status, dashboardSummary, stockReport, customerReport, errorMessage];
}
