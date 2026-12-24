import 'package:dartz/dartz.dart';

import '../../core/constants/api_endpoints.dart';
import '../../core/errors/failures.dart';
import '../../core/network/api_service.dart';
import '../../domain/repositories/customer_repository.dart';
import '../../domain/repositories/report_repository.dart';

class ReportRepositoryImpl implements ReportRepository {
  final ApiService apiService;
  final CustomerRepository customerRepository;

  ReportRepositoryImpl({
    required this.apiService,
    required this.customerRepository,
  });

  Future<Report> _get(String path, [Map<String, dynamic>? query]) async {
    try {
      final result = await apiService.get(path, queryParameters: query);
      return result
          .map((response) => Map<String, dynamic>.from(response.data ?? {}));
    } catch (e) {
      return Left(failureOf(e));
    }
  }

  @override
  Future<Report> getDashboardSummary() => _get(ApiEndpoints.reportsDashboard);

  @override
  Future<Report> getStatistics({
    required DateTime startDate,
    required DateTime endDate,
  }) =>
      _get(ApiEndpoints.reportsStatistics, {
        'startDate': startDate.toUtc().toIso8601String(),
        'endDate': endDate.toUtc().toIso8601String(),
      });

  @override
  Future<Report> getStockReport() => _get(ApiEndpoints.stockReport);

  @override
  Future<Report> getCustomerReport() async {
    final result = await customerRepository.getAllCustomers();
    return result.map((customers) {
      double owed(bool toUs) => customers
          .where((c) => toUs ? c.balance > 0 : c.balance < 0)
          .fold(0.0, (sum, c) => sum + c.balance.abs());
      return {
        'customerCount': customers.length,
        'totalReceivable': owed(true),
        'totalPayable': owed(false),
        'customers': [
          for (final c in customers) {'name': c.name, 'balance': c.balance}
        ],
      };
    });
  }
}
