import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/shared_widgets/app_page_scaffold.dart';
import '../../../../core/theme/app_dimensions.dart';
import '../../../../core/theme/app_text_styles.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../../core/shared_widgets/custom_button.dart';
import '../../../../core/shared_widgets/loading_overlay.dart';
import '../../../../data/models/stock_item_model.dart';
import '../cubit/milling_cubit.dart';
import '../../../../routes/route_names.dart';
import '../cubit/milling_state.dart';
import '../cubit/stock_cubit.dart';
import '../widgets/milling_calculator.dart';
import '../widgets/milling_confirmation_dialog.dart';

class MillingScreen extends StatefulWidget {
  const MillingScreen({super.key});

  @override
  State<MillingScreen> createState() => _MillingScreenState();
}

class _MillingScreenState extends State<MillingScreen>
    with WidgetsBindingObserver {
  final _inputWeightController = TextEditingController();
  final _inputBagsController = TextEditingController();
  final _outputRiceController = TextEditingController();
  final _brokenRiceController = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    context.read<MillingCubit>().loadAvailablePaddy();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _inputWeightController.dispose();
    _inputBagsController.dispose();
    _outputRiceController.dispose();
    _brokenRiceController.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      // Refresh milling data when app comes to foreground
      context.read<MillingCubit>().loadAvailablePaddy();
    }
  }

  @override
  Widget build(BuildContext context) {
    return AppPageScaffold(
      title: SiStrings.milling,
      subtitle: SiStrings.isSinhala ? 'Milling' : 'වී කෙටීම',
      onRefresh: () => context.read<MillingCubit>().loadAvailablePaddy(),
      actions: [
        IconButton(
          icon: const Icon(Icons.delete_sweep_rounded),
          onPressed: () {
            context.read<MillingCubit>().resetMilling();
            _clearControllers();
          },
          tooltip: tr('නැවත මුල සිට', 'Start again'),
        ),
      ],
      body: BlocConsumer<MillingCubit, MillingState>(
        listenWhen: (previous, current) => previous.status != current.status,
        listener: (context, state) {
          if (state.status == MillingStatus.success) {
            _clearControllers();
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(
                    tr('වී කෙටීම සාර්ථකව අවසන් කරන ලදී!', 'Milling finished!')),
                backgroundColor: AppColors.success,
              ),
            );
            context.read<StockCubit>().loadStock();
            context.go(RouteNames.stock);
          } else if (state.status == MillingStatus.error &&
              state.errorMessage != null) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(state.errorMessage!),
                backgroundColor: AppColors.error,
              ),
            );
            context.read<MillingCubit>().clearError();
          }
        },
        builder: (context, state) {
          return LoadingOverlay(
            isLoading: state.status == MillingStatus.processing,
            message: tr('සැකසෙමින් පවතී...', 'Working...'),
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(AppDimensions.paddingM),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Batch Info Card
                  _buildBatchInfoCard(),
                  const SizedBox(height: AppDimensions.paddingM),

                  // Select Paddy Section
                  _buildSectionTitle(tr('1. වී වර්ගය තෝරන්න',
                      '1. Choose the paddy')), // Select Paddy
                  const SizedBox(height: AppDimensions.paddingS),
                  _buildPaddySelector(state),
                  const SizedBox(height: AppDimensions.paddingL),

                  // Input Section
                  if (state.selectedPaddy != null) ...[
                    _buildSectionTitle(tr('2. ප්‍රමාණය ඇතුළත් කරන්න',
                        '2. Enter the quantity')), // Input Quantity
                    const SizedBox(height: AppDimensions.paddingS),
                    _buildInputSection(state),
                    const SizedBox(height: AppDimensions.paddingL),

                    // Milling Calculator
                    _buildSectionTitle(tr('3. ප්‍රතිදානය (සහල්)',
                        '3. Output (rice)')), // Milling Output
                    const SizedBox(height: AppDimensions.paddingS),
                    MillingCalculator(
                      inputPaddyKg: state.inputPaddyKg,
                      millingPercentage: state.millingPercentage,
                      expectedRiceKg: state.expectedRiceKg,
                      expectedBrokenRiceKg: state.expectedBrokenRiceKg,
                      expectedHuskKg: state.expectedHuskKg,
                      expectedWastageKg: state.expectedWastageKg,
                      onMillingPercentageChanged: (value) {
                        context
                            .read<MillingCubit>()
                            .updateMillingPercentage(value);
                      },
                    ),
                    const SizedBox(height: AppDimensions.paddingM),
                    _buildWeighedOutput(state),
                    const SizedBox(height: AppDimensions.paddingXL),

                    // Process Button
                    _buildProcessButton(state),
                  ],

                  const SizedBox(height: AppDimensions.paddingXL),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildBatchInfoCard() {
    return Container(
      padding: const EdgeInsets.all(AppDimensions.paddingM),
      decoration: BoxDecoration(
        color: AppColors.primary.withOpacity(0.1),
        borderRadius: BorderRadius.circular(AppDimensions.radiusM),
        border: Border.all(color: AppColors.primary.withOpacity(0.3)),
      ),
      child: Row(
        children: [
          const Icon(Icons.assignment, color: AppColors.primary),
          const SizedBox(width: AppDimensions.paddingM),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  tr('කාණ්ඩ අංකය', 'Batch number'), // Batch Number
                  style: TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 12,
                  ),
                ),
                Text(
                  SiStrings.givenWhenSaved,
                  style: AppTextStyles.bodyLarge.copyWith(
                    fontWeight: FontWeight.bold,
                    color: AppColors.primary,
                  ),
                ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                tr('දිනය', 'Date'), // Date
                style: TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 12,
                ),
              ),
              Text(
                _formatDate(DateTime.now()),
                style: AppTextStyles.bodyMedium.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildSectionTitle(String title) {
    return Text(
      title,
      style: AppTextStyles.titleMedium.copyWith(
        fontWeight: FontWeight.bold,
        color: AppColors.textPrimary,
      ),
    );
  }

  Widget _buildPaddySelector(MillingState state) {
    if (state.status == MillingStatus.loading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (state.availablePaddy.isEmpty) {
      return Container(
        padding: const EdgeInsets.all(AppDimensions.paddingL),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(AppDimensions.radiusM),
          border: Border.all(color: AppColors.grey300),
        ),
        child: Column(
          children: [
            const Icon(Icons.warning_amber_rounded,
                size: 48, color: AppColors.warning),
            const SizedBox(height: AppDimensions.paddingM),
            Text(
              tr('කෙටීම සඳහා වී තොග නොමැත',
                  'No paddy in stock to mill'), // No paddy available for milling
              style: AppTextStyles.bodyMedium,
            ),
            const SizedBox(height: AppDimensions.paddingM),
            CustomButton(
              label: tr('වී මිලදී ගන්න', 'Buy paddy'), // Buy Paddy
              onPressed: () => context.go('/buy'),
              variant: ButtonVariant.outline,
            ),
          ],
        ),
      );
    }

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(AppDimensions.radiusM),
        border: Border.all(color: AppColors.grey300),
      ),
      child: Column(
        children: state.availablePaddy.map((paddy) {
          final isSelected = state.selectedPaddy?.id == paddy.id;
          return _buildPaddyTile(paddy, isSelected);
        }).toList(),
      ),
    );
  }

  Widget _buildPaddyTile(StockItemModel paddy, bool isSelected) {
    return InkWell(
      onTap: () {
        _clearControllers();
        context.read<MillingCubit>().selectPaddy(paddy);
      },
      child: Container(
        padding: const EdgeInsets.all(AppDimensions.paddingM),
        decoration: BoxDecoration(
          color: isSelected ? AppColors.primary.withOpacity(0.1) : Colors.white,
          border: const Border(
            bottom: BorderSide(color: AppColors.grey200),
          ),
        ),
        child: Row(
          children: [
            Container(
              width: 24,
              height: 24,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: isSelected ? AppColors.primary : AppColors.grey400,
                  width: 2,
                ),
                color: isSelected ? AppColors.primary : Colors.transparent,
              ),
              child: isSelected
                  ? const Icon(Icons.check, size: 16, color: Colors.white)
                  : null,
            ),
            const SizedBox(width: AppDimensions.paddingM),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    paddy.name,
                    style: AppTextStyles.bodyLarge.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    tr('තොගය: ${paddy.totalWeightKg.toStringAsFixed(1)} kg (මලු ${paddy.totalBags})',
                        'Stock: ${paddy.totalWeightKg.toStringAsFixed(1)} kg (${paddy.totalBags} bags)'),
                    style: AppTextStyles.bodySmall.copyWith(
                      color: AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const Icon(
              Icons.grass,
              color: AppColors.paddyColor,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildInputSection(MillingState state) {
    return Container(
      padding: const EdgeInsets.all(AppDimensions.paddingM),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(AppDimensions.radiusM),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.05),
            blurRadius: 10,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        children: [
          // Selected Paddy Info
          Container(
            padding: const EdgeInsets.all(AppDimensions.paddingS),
            decoration: BoxDecoration(
              color: AppColors.paddyColor.withOpacity(0.1),
              borderRadius: BorderRadius.circular(AppDimensions.radiusS),
            ),
            child: Row(
              children: [
                const Icon(Icons.info_outline,
                    size: 20, color: AppColors.paddyColor),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    tr('තෝරාගත්: ${state.selectedPaddy!.name} - තොගය: ${state.selectedPaddy!.totalWeightKg.toStringAsFixed(1)} kg',
                        'Chosen: ${state.selectedPaddy!.name} - stock: ${state.selectedPaddy!.totalWeightKg.toStringAsFixed(1)} kg'),
                    style: AppTextStyles.bodySmall.copyWith(
                      color: AppColors.paddyColor,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AppDimensions.paddingM),

          // Weight Input
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _inputWeightController,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(
                    labelText: tr('බර (kg)', 'Weight (kg)'), // Weight (kg)
                    border: OutlineInputBorder(
                      borderRadius:
                          BorderRadius.circular(AppDimensions.radiusM),
                    ),
                    suffixText: 'kg',
                    errorText: state.isOverStock
                        ? SiStrings.onlyInStock(
                            state.selectedPaddy!.totalWeightKg)
                        : null,
                    errorMaxLines: 3,
                  ),
                  onChanged: (value) {
                    final weight = double.tryParse(value) ?? 0;
                    _setWeight(weight);
                  },
                ),
              ),
              const SizedBox(width: AppDimensions.paddingM),
              Expanded(
                child: TextField(
                  controller: _inputBagsController,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: tr('මලු ගණන', 'Number of bags'), // Bags
                    border: OutlineInputBorder(
                      borderRadius:
                          BorderRadius.circular(AppDimensions.radiusM),
                    ),
                    suffixText: 'bags',
                  ),
                  onChanged: (value) {
                    final bags = int.tryParse(value) ?? 0;
                    context.read<MillingCubit>().updateInputBags(bags);
                  },
                ),
              ),
            ],
          ),
          const SizedBox(height: AppDimensions.paddingM),

          // Quick Select Buttons
          Wrap(
            spacing: 8,
            children: [25, 50, 100, 500].map((kg) {
              return ActionChip(
                label: Text('$kg kg'),
                onPressed: () {
                  _inputWeightController.text = kg.toString();
                  _setWeight(kg.toDouble());
                },
              );
            }).toList(),
          ),
        ],
      ),
    );
  }

  void _setWeight(double kg) {
    final cubit = context.read<MillingCubit>()..updateInputWeight(kg);
    final bags = cubit.state.inputPaddyBags;
    _inputBagsController.text = bags > 0 ? '$bags' : '';
  }

  /// What the scale showed. Empty rice weight means the expected weight.
  Widget _buildWeighedOutput(MillingState state) {
    Widget field(TextEditingController controller, String label, String? hint,
            void Function(double) onChanged,
            {String? error}) =>
        Expanded(
          child: TextField(
            controller: controller,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: label,
              hintText: hint,
              floatingLabelBehavior: FloatingLabelBehavior.always,
              suffixText: 'kg',
              errorText: error,
              errorMaxLines: 3,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(AppDimensions.radiusM),
              ),
            ),
            onChanged: (value) => onChanged(double.tryParse(value) ?? 0),
          ),
        );

    final cubit = context.read<MillingCubit>();
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        field(
          _outputRiceController,
          SiStrings.weighedRice,
          state.expectedRiceKg.toStringAsFixed(1),
          (kg) => cubit.updateActualOutput(riceKg: kg),
          error: state.isOutputTooMuch ? SiStrings.outputTooMuch : null,
        ),
        const SizedBox(width: AppDimensions.paddingM),
        field(_brokenRiceController, SiStrings.weighedBrokenRice, '0',
            (kg) => cubit.updateActualOutput(brokenRiceKg: kg)),
      ],
    );
  }

  Widget _buildProcessButton(MillingState state) {
    return SizedBox(
      width: double.infinity,
      child: ElevatedButton(
        onPressed: state.canProcess ? _confirmAndProcess : null,
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.primary,
          padding: const EdgeInsets.symmetric(vertical: 16),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppDimensions.radiusM),
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.settings_suggest, color: Colors.white),
            const SizedBox(width: 8),
            Text(
              tr('වී කෙටීම ආරම්භ කරන්න', 'Start milling'), // Process Milling
              style: AppTextStyles.titleMedium.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.bold,
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _confirmAndProcess() {
    // Capture cubit before showing dialog to avoid context issues
    final cubit = context.read<MillingCubit>();

    showDialog(
      context: context,
      builder: (dialogContext) => MillingConfirmationDialog(
        title:
            tr('වී කෙටීම තහවුරු කරන්න', 'Confirm milling'), // Confirm Milling
        message: tr('මෙම කාණ්ඩය කෙටීම ආරම්භ කිරීමට අවශ්‍යද? ',
                'Do you want to start milling this batch? ') +
            tr('මෙමඟින් තොගයෙන් වී අඩු වී සහල් එක් වනු ඇත.',
                'Paddy leaves the stock and rice is added.'),
        confirmLabel: tr('තහවුරු කරන්න', 'Confirm'),
        onConfirm: () {
          Navigator.pop(dialogContext); // Pop the custom dialog
          // Defer the cubit call to the next frame to avoid Navigator locked issues
          WidgetsBinding.instance.addPostFrameCallback((_) {
            cubit.processMilling();
          });
        },
      ),
    );
  }

  void _clearControllers() {
    _inputWeightController.clear();
    _inputBagsController.clear();
    _outputRiceController.clear();
    _brokenRiceController.clear();
  }

  String _formatDate(DateTime date) {
    return '${date.day}/${date.month}/${date.year}';
  }
}
