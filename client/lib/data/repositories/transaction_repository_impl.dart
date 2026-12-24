// lib/data/repositories/transaction_repository_impl.dart
import 'dart:convert';

import 'package:dartz/dartz.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';
import '../../core/constants/enums.dart';
import '../../core/errors/exceptions.dart';
import '../../core/errors/failures.dart';
import '../../core/network/network_info.dart';
import '../../domain/entities/transaction_entity.dart';
import '../../domain/repositories/transaction_repository.dart';
import '../datasources/remote/transaction_remote_ds.dart';
import '../models/transaction_model.dart';
import '../models/transaction_item_model.dart';

class TransactionRepositoryImpl implements TransactionRepository {
  final TransactionRemoteDataSource remoteDataSource;
  final NetworkInfo networkInfo;

  TransactionRepositoryImpl({
    required this.remoteDataSource,
    required this.networkInfo,
  });

  @override
  String get tableName =>
      'transactions'; // Deprecated but keeping for interface

  @override
  Future<Either<Failure, List<TransactionEntity>>> getAllTransactions() async {
    try {
      final transactions = await remoteDataSource.getAllTransactions();
      return Right(transactions.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionEntity>> getTransactionById(
      String id) async {
    try {
      final transaction = await remoteDataSource.getTransactionById(id);
      return Right(transaction.toEntity());
    } catch (e) {
      if (e is NotFoundException) {
        return const Left(NotFoundFailure(message: 'Transaction not found'));
      }
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionModel>> getFullTransactionById(
      String id) async {
    try {
      final transaction = await remoteDataSource.getTransactionById(id);
      return Right(transaction);
    } catch (e) {
      if (e is NotFoundException) {
        return const Left(NotFoundFailure(message: 'Transaction not found'));
      }
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>> getTransactionsByType(
    TransactionType type,
  ) async {
    try {
      final transactions =
          await remoteDataSource.getAllTransactions(type: type);
      return Right(transactions.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>> getTransactionsByCustomer(
    String customerId,
  ) async {
    try {
      final transactions =
          await remoteDataSource.getTransactionsByCustomer(customerId);
      return Right(transactions.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>> getTransactionsByDateRange({
    required DateTime startDate,
    required DateTime endDate,
    TransactionType? type,
  }) async {
    try {
      final transactions = await remoteDataSource.getTransactionsByDateRange(
        startDate: startDate,
        endDate: endDate,
        type: type,
      );
      return Right(transactions.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>> getTodayTransactions({
    TransactionType? type,
  }) async {
    try {
      final transactions =
          await remoteDataSource.getTodayTransactions(type: type);
      return Right(transactions.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionEntity>> createBuyTransaction({
    String? clientId,
    required String customerId,
    required String companyId,
    required String createdById,
    required List<TransactionItemModel> items,
    double discount = 0,
    double paidAmount = 0,
    PaymentMethod? paymentMethod,
    String? notes,
    String? vehicleNumber,
    String? transactionNumber,
  }) async {
    try {
      // Use provided transactionNumber or let server generate it (empty string)
      final transaction = TransactionModel.createBuy(
        id: clientId ?? const Uuid().v4(),
        transactionNumber: transactionNumber ?? "",
        customerId: customerId,
        customerLocalId: null,
        customerName: "", // Server usually populates names from ID
        companyId: companyId,
        createdBy: createdById,
        items: items,
        discount: discount,
        paidAmount: paidAmount,
        paymentMethod: paymentMethod,
        notes: vehicleNumber == null || vehicleNumber.isEmpty
            ? notes
            : [vehicleNumber, if (notes != null) notes].join(' - '),
      );

      final created = await remoteDataSource.createTransaction(transaction);

      // We assume server handles stock updates and balance updates transactionally.

      return Right(created.toEntity());
    } catch (e) {
      if (e is ValidationException) {
        return Left(ValidationFailure(message: e.message));
      } else if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionEntity>> createSellTransaction({
    String? clientId,
    required String customerId,
    required String companyId,
    required String createdById,
    required List<TransactionItemModel> items,
    double discount = 0,
    double paidAmount = 0,
    PaymentMethod? paymentMethod,
    String? notes,
    String? vehicleNumber,
  }) async {
    try {
      final transaction = TransactionModel.createSell(
        id: clientId ?? const Uuid().v4(),
        transactionNumber: "",
        customerId: customerId,
        customerLocalId: null,
        customerName: "",
        companyId: companyId,
        createdBy: createdById,
        items: items,
        discount: discount,
        paidAmount: paidAmount,
        paymentMethod: paymentMethod,
        notes: vehicleNumber == null || vehicleNumber.isEmpty
            ? notes
            : [vehicleNumber, if (notes != null) notes].join(' - '),
      );

      final created = await remoteDataSource.createTransaction(transaction);
      return Right(created.toEntity());
    } catch (e) {
      if (e is ValidationException) {
        return Left(ValidationFailure(message: e.message));
      } else if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionEntity>> updateTransaction(
    TransactionModel transaction,
  ) async {
    try {
      final updated = await remoteDataSource.updateTransaction(transaction);
      return Right(updated.toEntity());
    } catch (e) {
      if (e is ValidationException) {
        return Left(ValidationFailure(message: e.message));
      } else if (e is NotFoundException) {
        return const Left(NotFoundFailure(message: 'Transaction not found'));
      } else if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, bool>> cancelTransaction(
      String id, String reason) async {
    try {
      final result = await remoteDataSource.cancelTransaction(id, reason);
      return Right(result);
    } catch (e) {
      if (e is ValidationException) {
        return Left(ValidationFailure(message: e.message));
      } else if (e is NotFoundException) {
        return const Left(NotFoundFailure(message: 'Transaction not found'));
      } else if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, bool>> deleteTransaction(String id) async {
    try {
      final result = await remoteDataSource.deleteTransaction(id);
      return Right(result);
    } catch (e) {
      if (e is NotFoundException) {
        return const Left(NotFoundFailure(message: 'Transaction not found'));
      } else if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionEntity>> addPayment({
    String? clientId,
    required String transactionId,
    required double amount,
    required PaymentMethod method,
    String? notes,
  }) async {
    try {
      final result = await remoteDataSource.addPayment(
        clientId: clientId,
        transactionId: transactionId,
        amount: amount,
        method: method,
        notes: notes,
      );
      return Right(result.toEntity());
    } catch (e) {
      if (e is ValidationException) {
        return Left(ValidationFailure(message: e.message));
      } else if (e is NotFoundException) {
        return const Left(NotFoundFailure(message: 'Transaction not found'));
      } else if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, Map<String, dynamic>>> getDailySummary(
      DateTime date) async {
    try {
      final result = await remoteDataSource.getDailySummary(date);
      return Right(result);
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, Map<String, dynamic>>> getMonthlySummary(
      int year, int month) async {
    try {
      final result = await remoteDataSource.getMonthlySummary(year, month);
      return Right(result);
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, Map<String, double>>> getTotalsByTypeForDateRange({
    required DateTime startDate,
    required DateTime endDate,
  }) async {
    // Requires specific endpoint or client side calc
    try {
      // Fallback to client side calc if no endpoint
      final transactions = await remoteDataSource.getTransactionsByDateRange(
          startDate: startDate, endDate: endDate);
      final Map<String, double> totals = {};
      for (var t in transactions) {
        totals[t.type.name] = (totals[t.type.name] ?? 0) + t.totalAmount;
      }
      return Right(totals);
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>> searchTransactions(
      String query) async {
    try {
      final result = await remoteDataSource.searchTransactions(query);
      return Right(result.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, int>> getTransactionsCount(
      {TransactionType? type}) async {
    return const Right(0); // Placeholder
  }

  @override
  Future<Either<Failure, String>> generateTransactionNumber(
      TransactionType type) async {
    // Return placeholder
    return const Right("AUTO-GEN");
  }

  @override
  Future<Either<Failure, void>> syncTransactions() async {
    return const Right(null);
  }

  @override
  Future<Either<Failure, List<TransactionModel>>>
      getUnsyncedTransactions() async {
    return const Right([]);
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>>
      getPendingTransactions() async {
    try {
      final result = await remoteDataSource.getPendingTransactions();
      return Right(result.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>>
      getTransactionsWithDue() async {
    try {
      // Filter locally for now
      final all = await remoteDataSource.getAllTransactions();
      final withDue = all.where((t) => t.dueAmount > 0).toList();
      return Right(withDue.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionEntity>> completeTransaction(
      String id) async {
    try {
      final result = await remoteDataSource.completeTransaction(id);
      return Right(result.toEntity());
    } catch (e) {
      if (e is ValidationException) {
        return Left(ValidationFailure(message: e.message));
      } else if (e is NotFoundException) {
        return const Left(NotFoundFailure(message: 'Transaction not found'));
      } else if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionEntity>>> getRecentTransactions({
    int limit = 10,
    TransactionType? type,
  }) async {
    try {
      final transactions =
          await remoteDataSource.getAllTransactions(limit: limit, type: type);
      return Right(transactions.map((t) => t.toEntity()).toList());
    } catch (e) {
      if (e is ServerException) {
        return Left(ServerFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, List<TransactionItemModel>>> getTransactionItems(
      String transactionId) async {
    try {
      final transaction =
          await remoteDataSource.getTransactionById(transactionId);
      return Right(transaction.items);
    } catch (e) {
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, TransactionEntity>> duplicateTransaction(
      String transactionId) async {
    try {
      final transaction =
          await remoteDataSource.getTransactionById(transactionId);
      // Create new model with cleared ID and dates
      final newTransaction = transaction.copyWith(
        id: '',
        transactionDate: DateTime.now(),
        transactionNumber: '', // Should regenerate
        status: TransactionStatus.pending,
      );
      // In real scenario, we might want to return this "draft" without saving,
      // or save it as draft. Interface implies returning an Entity.
      // Let's assume we return the draft entity without saving to remote yet,
      // or we save it. For "duplicate", saving is safer.
      final created = await remoteDataSource.createTransaction(newTransaction);
      return Right(created.toEntity());
    } catch (e) {
      return Left(failureOf(e));
    }
  }

  // Unfinished purchases stay on the phone, per farmer, until they are saved.
  static const _itemsKey = 'buy_draft_items_';
  static const _batchesKey = 'buy_draft_batches_';

  Future<Either<Failure, void>> _writeDraft(
      String key, List<Map<String, dynamic>> list) async {
    final prefs = await SharedPreferences.getInstance();
    list.isEmpty
        ? await prefs.remove(key)
        : await prefs.setString(key, jsonEncode(list));
    return const Right(null);
  }

  Future<Either<Failure, List<Map<String, dynamic>>>> _readDraft(
      String key) async {
    final prefs = await SharedPreferences.getInstance();
    try {
      final list = jsonDecode(prefs.getString(key) ?? '[]') as List;
      return Right(list.cast<Map<String, dynamic>>());
    } catch (_) {
      await prefs.remove(key);
      return const Right([]);
    }
  }

  @override
  Future<Either<Failure, void>> savePendingBuyItems(
          String customerId, List<Map<String, dynamic>> items) =>
      _writeDraft('$_itemsKey$customerId', items);

  @override
  Future<Either<Failure, List<Map<String, dynamic>>>> getPendingBuyItems(
          String customerId) =>
      _readDraft('$_itemsKey$customerId');

  @override
  Future<Either<Failure, void>> clearPendingBuyItems(String customerId) =>
      _writeDraft('$_itemsKey$customerId', const []);

  @override
  Future<Either<Failure, void>> saveSessionBatches(
          String customerId, List<Map<String, dynamic>> transactions) =>
      _writeDraft('$_batchesKey$customerId', transactions);

  @override
  Future<Either<Failure, List<Map<String, dynamic>>>> getSessionBatches(
          String customerId) =>
      _readDraft('$_batchesKey$customerId');

  @override
  Future<Either<Failure, void>> clearSessionBatches(String customerId) =>
      _writeDraft('$_batchesKey$customerId', const []);
}
