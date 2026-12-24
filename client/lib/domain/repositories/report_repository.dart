import 'package:dartz/dartz.dart';

import '../../core/errors/failures.dart';

typedef Report = Either<Failure, Map<String, dynamic>>;

/// Every figure is counted by the server over all records. The app never adds
/// up a list itself: its lists are cut to one page.
abstract class ReportRepository {
  Future<Report> getDashboardSummary();

  /// Purchases, sales, expenses and profit of a period
  Future<Report> getStatistics({
    required DateTime startDate,
    required DateTime endDate,
  });

  Future<Report> getStockReport();

  Future<Report> getCustomerReport();
}
