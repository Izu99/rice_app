// lib/features/sell/presentation/cubit/sell_state.dart

import 'package:equatable/equatable.dart';
import '../../../../core/constants/enums.dart';
import '../../../../data/models/customer_model.dart';
import '../../../../data/models/stock_item_model.dart';

enum SellStatus { initial, loaded, processing, success, error }

class SellState extends Equatable {
  final SellStatus status;
  final CustomerModel? selectedCustomer;
  final List<StockItemModel> availableStock;
  final StockItemModel? selectedStockItem;
  final ItemType selectedItemType;
  final double inputQuantity;
  final double inputPrice;
  final String? errorMessage;

  /// Bill number the server gave
  final String? generatedInvoiceId;

  const SellState({
    this.status = SellStatus.initial,
    this.selectedCustomer,
    this.availableStock = const [],
    this.selectedStockItem,
    this.selectedItemType = ItemType.rice,
    this.inputQuantity = 0.0,
    this.inputPrice = 0.0,
    this.errorMessage,
    this.generatedInvoiceId,
  });

  double get total => inputQuantity * inputPrice;

  bool get isOverStock =>
      selectedStockItem != null &&
      inputQuantity > selectedStockItem!.currentQuantity;

  bool get canAddItem =>
      selectedStockItem != null &&
      inputQuantity > 0 &&
      inputPrice > 0 &&
      !isOverStock;

  /// Bags that leave with this weight. Paddy dries, so selling nearly all of
  /// the weight (97%) empties the store of its bags.
  int get bagsLeaving {
    final item = selectedStockItem;
    if (item == null || inputQuantity <= 0 || item.currentBags <= 0) return 0;
    if (inputQuantity >= item.currentQuantity * 0.97) return item.currentBags;
    return (inputQuantity / item.currentQuantity * item.currentBags)
        .round()
        .clamp(1, item.currentBags);
  }

  SellState copyWith({
    SellStatus? status,
    CustomerModel? selectedCustomer,
    bool clearSelectedCustomer = false,
    List<StockItemModel>? availableStock,
    StockItemModel? selectedStockItem,
    bool clearSelectedStockItem = false,
    ItemType? selectedItemType,
    double? inputQuantity,
    double? inputPrice,
    String? errorMessage,
    bool clearError = false,
    String? generatedInvoiceId,
    bool clearInvoiceId = false,
  }) {
    return SellState(
      status: status ?? this.status,
      selectedCustomer: clearSelectedCustomer
          ? null
          : (selectedCustomer ?? this.selectedCustomer),
      availableStock: availableStock ?? this.availableStock,
      selectedStockItem: clearSelectedStockItem
          ? null
          : (selectedStockItem ?? this.selectedStockItem),
      selectedItemType: selectedItemType ?? this.selectedItemType,
      inputQuantity: inputQuantity ?? this.inputQuantity,
      inputPrice: inputPrice ?? this.inputPrice,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      generatedInvoiceId: clearInvoiceId
          ? null
          : (generatedInvoiceId ?? this.generatedInvoiceId),
    );
  }

  @override
  List<Object?> get props => [
        status,
        selectedCustomer,
        availableStock,
        selectedStockItem,
        selectedItemType,
        inputQuantity,
        inputPrice,
        errorMessage,
        generatedInvoiceId,
      ];
}
