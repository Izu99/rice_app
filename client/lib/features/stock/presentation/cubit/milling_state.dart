import 'package:equatable/equatable.dart';
import '../../../../data/models/stock_item_model.dart';

enum MillingStatus { initial, loading, processing, success, error }

class MillingState extends Equatable {
  final MillingStatus status;
  final List<StockItemModel> availablePaddy;
  final StockItemModel? selectedPaddy;
  final double inputPaddyKg;
  final int inputPaddyBags;
  final double outputRiceKg;
  final double millingPercentage;
  final double brokenRiceKg;
  final String? errorMessage;

  const MillingState({
    this.status = MillingStatus.initial,
    this.availablePaddy = const [],
    this.selectedPaddy,
    this.inputPaddyKg = 0.0,
    this.inputPaddyBags = 0,
    this.outputRiceKg = 0.0,
    this.millingPercentage = 65.0, // Default milling percentage
    this.brokenRiceKg = 0.0,
    this.errorMessage,
  });

  factory MillingState.initial() => const MillingState();

  double get expectedRiceKg => inputPaddyKg * millingPercentage / 100;

  /// The weighed rice, or the expected rice when it was not weighed
  double get riceKg => outputRiceKg > 0
      ? outputRiceKg
      : (expectedRiceKg * 100).roundToDouble() / 100;

  // What is not rice is usually 8 parts broken rice, 20 husk and 7 dust.
  double get _rest => inputPaddyKg - expectedRiceKg;
  double get expectedBrokenRiceKg => _rest * 8 / 35;
  double get expectedHuskKg => _rest * 20 / 35;
  double get expectedWastageKg => _rest * 7 / 35;

  bool get isProcessing => status == MillingStatus.processing;

  bool get isOverStock =>
      selectedPaddy != null && inputPaddyKg > selectedPaddy!.totalWeightKg;

  bool get isOutputTooMuch => riceKg + brokenRiceKg > inputPaddyKg;

  bool get canProcess =>
      selectedPaddy != null &&
      inputPaddyKg > 0 &&
      !isOverStock &&
      inputPaddyBags <= selectedPaddy!.totalBags &&
      !isOutputTooMuch;

  MillingState copyWith({
    MillingStatus? status,
    List<StockItemModel>? availablePaddy,
    StockItemModel? selectedPaddy,
    double? inputPaddyKg,
    int? inputPaddyBags,
    double? outputRiceKg,
    double? millingPercentage,
    double? brokenRiceKg,
    String? errorMessage,
    bool clearSelectedPaddy = false,
  }) {
    return MillingState(
      status: status ?? this.status,
      availablePaddy: availablePaddy ?? this.availablePaddy,
      selectedPaddy:
          clearSelectedPaddy ? null : (selectedPaddy ?? this.selectedPaddy),
      inputPaddyKg: inputPaddyKg ?? this.inputPaddyKg,
      inputPaddyBags: inputPaddyBags ?? this.inputPaddyBags,
      outputRiceKg: outputRiceKg ?? this.outputRiceKg,
      millingPercentage: millingPercentage ?? this.millingPercentage,
      brokenRiceKg: brokenRiceKg ?? this.brokenRiceKg,
      errorMessage: errorMessage,
    );
  }

  @override
  List<Object?> get props => [
        status,
        availablePaddy,
        selectedPaddy,
        inputPaddyKg,
        inputPaddyBags,
        outputRiceKg,
        millingPercentage,
        brokenRiceKg,
        errorMessage,
      ];
}
