import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:uuid/uuid.dart';

import '../../../../core/constants/enums.dart';
import '../../../../core/constants/paddy_constants.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../../data/models/customer_model.dart';
import '../../../../data/models/stock_item_model.dart';
import '../../../../data/models/transaction_model.dart';
import '../../../../domain/repositories/auth_repository.dart';
import '../../../../domain/repositories/stock_repository.dart';
import '../../../../domain/repositories/transaction_repository.dart';
import 'buy_state.dart';

/// Buying paddy from one farmer: weigh bags (table 1), collect the batches
/// (table 2), then save everything as one bill.
///
/// Both tables are also kept on the phone per farmer, so closing the app in
/// the middle of weighing loses nothing.
class BuyCubit extends Cubit<BuyState> {
  final TransactionRepository _transactionRepository;
  final AuthRepository _authRepository;
  final StockRepository _stockRepository;
  final Uuid _uuid = const Uuid();

  /// Names the bill being saved. Kept until the server confirms it, so trying
  /// again after a lost answer cannot buy the same paddy twice.
  String? _billId;

  static const _empty = BuyState(
    paddyVarieties: PaddyConstants.paddyVarieties,
    riceVarieties: PaddyConstants.riceVarieties,
  );

  BuyCubit({
    required TransactionRepository transactionRepository,
    required AuthRepository authRepository,
    required StockRepository stockRepository,
  })  : _transactionRepository = transactionRepository,
        _authRepository = authRepository,
        _stockRepository = stockRepository,
        super(_empty);

  String get _companyId => _authRepository.cachedUser?.companyId ?? '';

  /// Load the stock list. What was entered stays as it is.
  Future<void> initialize() async {
    final result = await _stockRepository.getAllStockItems();
    result.fold(
      (failure) => emit(state.copyWith(errorMessage: failure.message)),
      (items) => emit(state.copyWith(
        stockItems:
            items.map((e) => StockItemModel.fromEntity(e, _companyId)).toList(),
      )),
    );
  }

  Future<void> selectCustomer(CustomerModel customer) async {
    if (state.isProcessing) return;
    _billId = null;
    // Another farmer's bags must never end up on this farmer's bill.
    emit(state.copyWith(
      status: BuyStatus.initial,
      selectedCustomer: customer,
      selectedItemType: ItemType.paddy, // Mill only buys paddy
      selectedVariety: PaddyConstants.paddyVarieties.first,
      currentStockItemId: _stockIdOf(PaddyConstants.paddyVarieties.first),
      currentStep: BuyStep.selectItem,
      currentWeight: 0.0,
      currentBags: 0,
      pricePerKg: 0.0,
      tempItems: [],
      totalPaddyWeight: 0.0,
      totalRiceWeight: 0.0,
      totalBags: 0,
      totalAmount: 0.0,
      sessionBatches: [],
      clearError: true,
    ));

    final items = (await _transactionRepository.getPendingBuyItems(customer.id))
        .fold((_) => <Map<String, dynamic>>[], (list) => list);
    final batches =
        (await _transactionRepository.getSessionBatches(customer.id))
            .fold((_) => <Map<String, dynamic>>[], (list) => list);
    if (state.selectedCustomer?.id != customer.id) return;
    if (batches.isNotEmpty) {
      emit(state.copyWith(
        sessionBatches: batches.map(TransactionModel.fromJson).toList(),
      ));
    }
    if (items.isNotEmpty) {
      final restored = items.map(TempBuyItem.fromJson).toList();
      emit(state.copyWith(
        pricePerKg: restored.last.pricePerKg,
        selectedVariety: restored.last.variety,
        currentStockItemId: _stockIdOf(restored.last.variety),
      ));
      _setTempItems(restored);
    }
  }

  /// Id of this paddy in the stock list, or empty for a new variety: the
  /// server then finds or creates it by name.
  String _stockIdOf(String variety) {
    for (final item in state.stockItems) {
      if (item.type == ItemType.paddy && item.variety == variety) {
        return item.id;
      }
    }
    return '';
  }

  void updateVariety(String variety) {
    if (state.selectedVariety == variety) return;
    emit(state.copyWith(
      selectedVariety: variety,
      currentStockItemId: _stockIdOf(variety),
      clearError: true,
    ));
  }

  void updateWeight(double weight) =>
      emit(state.copyWith(currentWeight: weight));

  void updateBags(int bags) => emit(state.copyWith(currentBags: bags));

  /// Price for the item being entered. Items already in the table keep the
  /// price they were added with.
  void setPricePerKg(double price) => emit(state.copyWith(pricePerKg: price));

  void clearCurrentBatch() =>
      emit(state.copyWith(currentWeight: 0.0, currentBags: 0));

  void _setTempItems(List<TempBuyItem> items, {bool clearCurrent = false}) {
    double weightOf(ItemType type) => items
        .where((item) => item.itemType == type)
        .fold(0.0, (sum, item) => sum + item.totalWeight);

    emit(state.copyWith(
      tempItems: items,
      currentWeight: clearCurrent ? 0.0 : null,
      currentBags: clearCurrent ? 0 : null,
      totalPaddyWeight: weightOf(ItemType.paddy),
      totalRiceWeight: weightOf(ItemType.rice),
      totalBags: items.fold<int>(0, (sum, item) => sum + item.bagsCount),
      totalAmount: items.fold<double>(0, (sum, item) => sum + item.totalPrice),
    ));
    _keepDraft();
  }

  void addToTempList() {
    if (!state.canAddItem) return;
    _billId = null;

    final bags = state.currentBags;
    _setTempItems([
      ...state.tempItems,
      TempBuyItem(
        id: _uuid.v4(),
        itemType: ItemType.paddy,
        variety: (state.selectedVariety ?? PaddyConstants.paddyVarieties.first)
            .trim(),
        stockItemId: state.currentStockItemId ?? '',
        bagWeights: List<double>.filled(bags, state.currentWeight / bags),
        totalWeight: state.currentWeight,
        pricePerKg: state.pricePerKg,
        totalPrice: _money(state.currentWeight * state.pricePerKg),
        isPriceSet: true,
      ),
    ], clearCurrent: true);
  }

  void removeTempItem(String id) {
    _billId = null;
    _setTempItems(state.tempItems.where((item) => item.id != id).toList());
  }

  void updateItemPrice(int index, double price) {
    if (index < 0 || index >= state.tempItems.length) return;
    _billId = null;
    final items = [...state.tempItems];
    items[index] = items[index].copyWith(
      pricePerKg: price,
      totalPrice: _money(items[index].totalWeight * price),
      isPriceSet: price > 0,
    );
    _setTempItems(items);
    cancelEditing();
  }

  void cancelEditing() => emit(state.copyWith(clearEditingItem: true));

  void backToAddingItems() =>
      emit(state.copyWith(status: BuyStatus.addingItems));

  void clearError() => emit(state.copyWith(clearError: true));

  /// Move table 1 into the list of batches (table 2)
  void addBatchToSession() {
    if (!state.canAddBatch) return;
    _billId = null;
    emit(state.copyWith(sessionBatches: [...state.sessionBatches, _batch()]));
    _setTempItems([]);
  }

  TransactionModel _batch() {
    final id = _uuid.v4();
    final now = DateTime.now();
    return TransactionModel(
      id: id,
      transactionNumber: '',
      type: TransactionType.buy,
      customerId: state.selectedCustomer!.id,
      companyId: _companyId,
      items: state.tempItems.map((item) => item.toTransactionItem(id)).toList(),
      subtotal: state.totalPaddyWeight + state.totalRiceWeight,
      totalAmount: state.totalAmount,
      createdBy: '',
      transactionDate: now,
      createdAt: now,
      updatedAt: now,
    );
  }

  /// Save all batches, and what is still in table 1, as one bill
  Future<void> finalizeSessionToStock() async {
    if (state.isProcessing || !state.canConfirmStock) return;
    final customerId = state.selectedCustomer!.id;
    final billId = _billId ??= _uuid.v4();
    emit(state.copyWith(status: BuyStatus.processing, clearError: true));

    final result = await _transactionRepository.createBuyTransaction(
      clientId: billId,
      customerId: customerId,
      companyId: _companyId,
      createdById: _authRepository.cachedUser?.id ?? '',
      items: [
        for (final batch in state.sessionBatches) ...batch.items,
        for (final item in state.tempItems) item.toTransactionItem(billId),
      ],
    );

    await result.fold(
      (failure) async => emit(state.copyWith(
        status: BuyStatus.error,
        errorMessage: failure.message,
      )),
      (_) async {
        _billId = null;
        await _dropDraft(customerId);
        emit(_empty.copyWith(
          status: BuyStatus.success,
          stockItems: state.stockItems,
          successMessage: SiStrings.stockUpdated,
        ));
      },
    );
  }

  /// Throw away what was entered and start again
  Future<void> resetForNewTransaction() async {
    final customer = state.selectedCustomer;
    _billId = null;
    emit(_empty.copyWith(stockItems: state.stockItems));
    if (customer != null) await _dropDraft(customer.id);
    await initialize();
  }

  /// Logout: clears the screen; the drafts stay with their farmers
  void reset() {
    _billId = null;
    emit(_empty);
  }

  void _keepDraft() {
    final customer = state.selectedCustomer;
    if (customer == null) return;
    _transactionRepository.savePendingBuyItems(
        customer.id, state.tempItems.map((e) => e.toJson()).toList());
    _transactionRepository.saveSessionBatches(
        customer.id, state.sessionBatches.map((e) => e.toJson()).toList());
  }

  Future<void> _dropDraft(String customerId) async {
    await _transactionRepository.clearPendingBuyItems(customerId);
    await _transactionRepository.clearSessionBatches(customerId);
  }

  static double _money(double value) => (value * 100).round() / 100;
}
