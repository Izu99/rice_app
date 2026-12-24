import 'package:equatable/equatable.dart';
import '../../../../data/models/stock_item_model.dart';

enum StockStatus { initial, loading, loaded, error }

enum StockFilterType { all, paddy, rice }

class StockState extends Equatable {
  final StockStatus status;
  final List<StockItemModel> allItems;
  final StockFilterType filterType;
  final double totalPaddyKg;
  final double totalRiceKg;
  final int totalPaddyBags;
  final int totalRiceBags;
  final String? errorMessage;
  final bool isSynced;

  const StockState({
    this.status = StockStatus.initial,
    this.allItems = const [],
    this.filterType = StockFilterType.paddy,
    this.totalPaddyKg = 0.0,
    this.totalRiceKg = 0.0,
    this.totalPaddyBags = 0,
    this.totalRiceBags = 0,
    this.errorMessage,
    this.isSynced = true,
  });

  factory StockState.initial() => const StockState();

  StockState copyWith({
    StockStatus? status,
    List<StockItemModel>? allItems,
    StockFilterType? filterType,
    double? totalPaddyKg,
    double? totalRiceKg,
    int? totalPaddyBags,
    int? totalRiceBags,
    String? errorMessage,
    bool? isSynced,
  }) {
    return StockState(
      status: status ?? this.status,
      allItems: allItems ?? this.allItems,
      filterType: filterType ?? this.filterType,
      totalPaddyKg: totalPaddyKg ?? this.totalPaddyKg,
      totalRiceKg: totalRiceKg ?? this.totalRiceKg,
      totalPaddyBags: totalPaddyBags ?? this.totalPaddyBags,
      totalRiceBags: totalRiceBags ?? this.totalRiceBags,
      errorMessage: errorMessage,
      isSynced: isSynced ?? this.isSynced,
    );
  }

  @override
  List<Object?> get props => [
        status,
        allItems,
        filterType,
        totalPaddyKg,
        totalRiceKg,
        totalPaddyBags,
        totalRiceBags,
        errorMessage,
        isSynced,
      ];
}
