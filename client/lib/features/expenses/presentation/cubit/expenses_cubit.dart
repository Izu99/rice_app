import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:uuid/uuid.dart';

import '../../../../core/constants/enums.dart';
import '../../../../domain/entities/expense_entity.dart';
import '../../../../domain/repositories/expense_repository.dart';
import 'expenses_state.dart';

class ExpensesCubit extends Cubit<ExpensesState> {
  final ExpenseRepository _repository;

  /// Names each expense until it is saved, so that trying again after a lost
  /// answer does not save it twice.
  final Map<String, String> _pendingIds = {};
  bool _saving = false;
  int _request = 0;

  ExpensesCubit({required ExpenseRepository repository})
      : _repository = repository,
        super(const ExpensesState());

  Future<void> loadExpenses() async {
    final request = ++_request;
    emit(state.copyWith(status: ExpensesStatus.loading));

    final now = DateTime.now();
    final (list, monthly) = await (
      _repository.getExpenses(category: state.filterCategory?.value),
      _repository.getExpenseSummary(startDate: DateTime(now.year, now.month)),
    ).wait;
    if (request != _request) return;

    final summary = monthly.fold((_) => null, (summary) => summary);
    emit(list.fold(
      (failure) => state.copyWith(
          status: ExpensesStatus.error, errorMessage: failure.message),
      (expenses) => state.copyWith(
        status: ExpensesStatus.loaded,
        expenses: expenses,
        totalMonthlyExpenses: (summary?['totalExpenses'] as num?)?.toDouble(),
        categoryBreakdown: summary == null
            ? null
            : {
                for (final row in summary['categoryBreakdown'] ?? const [])
                  row['_id'] as String: (row['totalAmount'] as num).toDouble()
              },
      ),
    ));
  }

  Future<void> addExpense({
    required String title,
    required ExpenseCategory category,
    required double amount,
    required DateTime date,
    String? notes,
  }) async {
    if (_saving) return;
    _saving = true;
    emit(state.copyWith(status: ExpensesStatus.submitting));

    final id = _pendingIds.putIfAbsent(
        '$title|$category|$amount|$date|$notes', () => const Uuid().v4());
    final result = await _repository.createExpense(ExpenseEntity(
      id: id,
      title: title,
      category: category,
      amount: amount,
      date: date,
      notes: notes,
    ));
    _saving = false;

    final failure = result.fold((failure) => failure, (_) => null);
    if (failure != null) {
      emit(state.copyWith(
          status: ExpensesStatus.error, errorMessage: failure.message));
      return;
    }
    _pendingIds.clear();
    emit(state.copyWith(status: ExpensesStatus.success));
    await loadExpenses();
  }

  void filterByCategory(ExpenseCategory? category) {
    emit(category == null
        ? state.copyWith(clearCategory: true)
        : state.copyWith(filterCategory: category));
    loadExpenses();
  }

  Future<void> deleteExpense(String id) async {
    final result = await _repository.deleteExpense(id);
    await result.fold(
      (failure) async => emit(state.copyWith(
          status: ExpensesStatus.error, errorMessage: failure.message)),
      (_) => loadExpenses(),
    );
  }

  /// Reset expenses (on logout)
  void reset() {
    _request++;
    _pendingIds.clear();
    emit(const ExpensesState());
  }
}
