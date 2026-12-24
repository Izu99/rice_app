import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/constants/enums.dart';
import '../../../../data/models/stock_item_model.dart';
import '../../../../domain/repositories/auth_repository.dart';
import '../../../../domain/repositories/stock_repository.dart';
import 'stock_state.dart';

/// The stock list. Buying, selling and milling change the stock on the server;
/// this only shows it.
class StockCubit extends Cubit<StockState> {
  final StockRepository _stockRepository;
  final AuthRepository _authRepository;

  StockCubit({
    required StockRepository stockRepository,
    required AuthRepository authRepository,
  })  : _stockRepository = stockRepository,
        _authRepository = authRepository,
        super(const StockState());

  Future<void> loadStock() async {
    // Only the first load covers the screen; a refresh keeps the list visible.
    if (state.allItems.isEmpty) {
      emit(state.copyWith(status: StockStatus.loading));
    }

    final companyId = _authRepository.cachedUser?.companyId ?? '';
    final result = await _stockRepository.getAllStockItems();
    result.fold(
      (failure) => emit(state.copyWith(
        status: StockStatus.error,
        errorMessage: failure.message,
        isSynced: false,
      )),
      (entities) {
        final items = entities
            .map((entity) => StockItemModel.fromEntity(entity, companyId))
            .toList();
        Iterable<StockItemModel> of(ItemType type) =>
            items.where((item) => item.itemType == type);
        double kg(ItemType type) =>
            of(type).fold(0.0, (sum, item) => sum + item.totalWeightKg);
        int bags(ItemType type) =>
            of(type).fold(0, (sum, item) => sum + item.totalBags);

        emit(state.copyWith(
          status: StockStatus.loaded,
          allItems: items,
          totalPaddyKg: kg(ItemType.paddy),
          totalRiceKg: kg(ItemType.rice),
          totalPaddyBags: bags(ItemType.paddy),
          totalRiceBags: bags(ItemType.rice),
          isSynced: true,
        ));
      },
    );
  }

  void filterByType(StockFilterType type) =>
      emit(state.copyWith(filterType: type));

  void clearError() => emit(state.copyWith());

  /// Reset stock state (on logout)
  void reset() => emit(StockState.initial());
}
