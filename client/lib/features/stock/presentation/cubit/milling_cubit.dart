import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:uuid/uuid.dart';

import '../../../../core/constants/enums.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../../data/models/stock_item_model.dart';
import '../../../../domain/repositories/stock_repository.dart';
import 'milling_state.dart';

/// Milling one batch: paddy leaves the stock, rice comes in
class MillingCubit extends Cubit<MillingState> {
  final StockRepository _stockRepository;
  final Uuid _uuid = const Uuid();

  /// Names the batch being saved. The same batch sent again after a lost
  /// answer keeps its name, so the paddy leaves the stock once.
  String? _batchId;

  MillingCubit({required StockRepository stockRepository})
      : _stockRepository = stockRepository,
        super(const MillingState());

  Future<void> loadAvailablePaddy() async {
    if (state.isProcessing) return;
    if (state.availablePaddy.isEmpty) {
      emit(state.copyWith(status: MillingStatus.loading));
    }
    final result = await _stockRepository.getStockByType(ItemType.paddy);
    if (state.isProcessing) return;

    result.fold(
      (failure) => emit(state.copyWith(
        status: MillingStatus.error,
        errorMessage: failure.message,
      )),
      (items) {
        final available = items
            .where((item) => item.currentQuantity > 0)
            .map((entity) => StockItemModel.fromEntity(entity, ''))
            .toList();
        final selected = available
            .where((item) => item.id == state.selectedPaddy?.id)
            .firstOrNull;
        emit(state.copyWith(
          status: MillingStatus.initial,
          availablePaddy: available,
          selectedPaddy: selected,
          clearSelectedPaddy: selected == null,
        ));
      },
    );
  }

  void _change(MillingState next) {
    _batchId = null;
    emit(next);
  }

  void selectPaddy(StockItemModel paddy) => _change(MillingState(
        availablePaddy: state.availablePaddy,
        selectedPaddy: paddy,
        millingPercentage: state.millingPercentage,
      ));

  /// The bags follow from the weight, by this paddy's own bag weight
  void updateInputWeight(double weightKg) {
    final paddy = state.selectedPaddy;
    if (paddy == null) return;
    final stockKg = paddy.currentQuantity;
    final bags = weightKg <= 0 || stockKg <= 0
        ? 0
        : weightKg >= stockKg
            ? paddy.currentBags
            : (weightKg / stockKg * paddy.currentBags).round();
    _change(state.copyWith(inputPaddyKg: weightKg, inputPaddyBags: bags));
  }

  void updateInputBags(int bags) =>
      _change(state.copyWith(inputPaddyBags: bags));

  void updateMillingPercentage(double percentage) =>
      _change(state.copyWith(millingPercentage: percentage));

  /// What really came out; 0 means "not weighed"
  void updateActualOutput({double? riceKg, double? brokenRiceKg}) =>
      _change(state.copyWith(outputRiceKg: riceKg, brokenRiceKg: brokenRiceKg));

  Future<void> processMilling() async {
    if (state.isProcessing) return;
    if (!state.canProcess) {
      emit(state.copyWith(
        status: MillingStatus.error,
        errorMessage: SiStrings.checkMilling,
      ));
      return;
    }

    final paddy = state.selectedPaddy!;
    final batchId = _batchId ??= _uuid.v4();
    emit(state.copyWith(status: MillingStatus.processing));

    final result = await _stockRepository.startMilling(
      clientId: batchId,
      paddyItemId: paddy.id,
      paddyQuantity: state.inputPaddyKg,
      paddyBags: state.inputPaddyBags,
      millingDate: DateTime.now(),
      outputRiceKg: state.riceKg,
      outputRiceBags: (state.riceKg / 50).ceil(),
      brokenRiceKg: state.brokenRiceKg,
      outputRiceName: 'Rice - ${paddy.variety}',
      status: 'completed',
    );

    result.fold(
      (failure) => emit(state.copyWith(
        status: MillingStatus.error,
        errorMessage: failure.message,
      )),
      (_) {
        _batchId = null;
        emit(const MillingState(status: MillingStatus.success));
      },
    );
  }

  /// Empty the form, keep the paddy list
  void resetMilling() =>
      _change(MillingState(availablePaddy: state.availablePaddy));

  void clearError() => emit(state.copyWith());

  /// Reset milling state (on logout)
  void reset() => _change(MillingState.initial());
}
