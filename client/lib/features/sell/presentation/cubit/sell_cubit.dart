// lib/features/sell/presentation/cubit/sell_cubit.dart

import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:uuid/uuid.dart';
import '../../../../core/constants/enums.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../../data/models/customer_model.dart';
import '../../../../data/models/stock_item_model.dart';
import '../../../../data/models/transaction_item_model.dart';
import '../../../../domain/repositories/auth_repository.dart';
import '../../../../domain/repositories/stock_repository.dart';
import '../../../../domain/repositories/transaction_repository.dart';
import 'sell_state.dart';

/// Selling one stock item to one buyer
class SellCubit extends Cubit<SellState> {
  final StockRepository stockRepository;
  final TransactionRepository transactionRepository;
  final AuthRepository _authRepository;
  final Uuid _uuid = const Uuid();

  /// Names the sale being saved. The same sale sent again after a lost answer
  /// keeps its name, so the server saves it once.
  String? _saleId;

  SellCubit({
    required this.stockRepository,
    required this.transactionRepository,
    required AuthRepository authRepository,
  })  : _authRepository = authRepository,
        super(const SellState());

  String get _companyId => _authRepository.cachedUser?.companyId ?? '';

  Future<void> initialize() => loadAvailableStock();

  Future<void> loadAvailableStock() async {
    final result = await stockRepository.getAllStockItems();
    result.fold(
      (failure) => emit(state.copyWith(errorMessage: failure.message)),
      (stock) {
        final available = stock
            .where((item) =>
                item.currentQuantity > 0 && item.type == state.selectedItemType)
            .map((entity) => StockItemModel.fromEntity(entity, _companyId))
            .toList();
        final selected = available
            .where((item) => item.id == state.selectedStockItem?.id)
            .firstOrNull;
        emit(state.copyWith(
          availableStock: available,
          selectedStockItem: selected,
          clearSelectedStockItem: selected == null,
        ));
      },
    );
  }

  Future<void> updateItemType(ItemType type) async {
    if (type == state.selectedItemType) return;
    _saleId = null;
    emit(state.copyWith(
      selectedItemType: type,
      availableStock: [],
      clearSelectedStockItem: true,
      inputQuantity: 0.0,
      inputPrice: 0.0,
      clearError: true,
    ));
    await loadAvailableStock();
  }

  void selectCustomer(CustomerModel customer) {
    _saleId = null;
    emit(state.copyWith(
      status: SellStatus.loaded,
      selectedCustomer: customer,
      clearInvoiceId: true,
      clearError: true,
    ));
  }

  void clearCustomer() {
    _saleId = null;
    emit(state.copyWith(
      clearSelectedCustomer: true,
      clearSelectedStockItem: true,
      inputQuantity: 0.0,
      inputPrice: 0.0,
    ));
  }

  void selectStockItem(StockItemModel item) {
    _saleId = null;
    emit(state.copyWith(
      selectedStockItem: item,
      inputQuantity: 0.0,
      inputPrice: item.sellingPricePerKg ?? 0.0,
      clearError: true,
    ));
  }

  /// Exactly what was typed: too much is refused, never quietly lowered.
  void updateQuantity(double quantity) {
    _saleId = null;
    emit(state.copyWith(inputQuantity: quantity, clearError: true));
  }

  void updatePrice(double price) {
    _saleId = null;
    emit(state.copyWith(inputPrice: price, clearError: true));
  }

  Future<void> quickSell() async {
    if (state.status == SellStatus.processing) return;
    final item = state.selectedStockItem;
    if (state.selectedCustomer == null || item == null || !state.canAddItem) {
      emit(state.copyWith(
        errorMessage: state.isOverStock
            ? SiStrings.onlyInStock(item!.currentQuantity)
            : SiStrings.fillSaleDetails,
      ));
      return;
    }

    final saleId = _saleId ??= _uuid.v4();
    emit(state.copyWith(status: SellStatus.processing, clearError: true));

    final result = await transactionRepository.createSellTransaction(
      clientId: saleId,
      customerId: state.selectedCustomer!.id,
      companyId: _companyId,
      createdById: _authRepository.cachedUser?.id ?? '',
      items: [
        TransactionItemModel.create(
          transactionId: saleId,
          stockItemId: item.id,
          itemType: item.type,
          variety: item.variety,
          bags: state.bagsLeaving,
          quantity: state.inputQuantity,
          pricePerKg: state.inputPrice,
        ),
      ],
    );

    result.fold(
      (failure) => emit(state.copyWith(
        status: SellStatus.error,
        errorMessage: failure.message,
      )),
      (transaction) {
        _saleId = null;
        emit(state.copyWith(
          status: SellStatus.success,
          generatedInvoiceId: transaction.transactionNumber,
        ));
      },
    );
  }

  Future<void> resetForNewSale() async {
    reset();
    await initialize();
  }

  void clearError() => emit(state.copyWith(clearError: true));

  void reset() {
    _saleId = null;
    emit(const SellState());
  }
}
