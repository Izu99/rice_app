// lib/features/reports/presentation/screens/reports_screen.dart

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/utils/number_formatter.dart';
import '../../../../core/theme/app_text_styles.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../profile/presentation/cubit/profile_cubit.dart';
import '../../../../core/shared_widgets/loading_overlay.dart';
import '../../../../core/shared_widgets/h_app_bar.dart';
import '../../../../domain/repositories/report_repository.dart';
import '../../../../injection_container.dart';
import '../cubit/reports_cubit.dart';
import '../cubit/reports_state.dart';
import '../widgets/report_card.dart';

class ReportsScreen extends StatefulWidget {
  const ReportsScreen({super.key});

  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen>
    with WidgetsBindingObserver {
  DateTime? _startDate;
  DateTime? _endDate;
  bool _isLoadingRange = false;
  Map<String, dynamic> _range = const {};
  String? _rangeError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    context.read<ReportsCubit>().loadDashboardSummary();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      context.read<ReportsCubit>().loadDashboardSummary();
    }
  }

  @override
  Widget build(BuildContext context) {
    context.select((ProfileCubit c) => c.state.language);
    return BlocBuilder<ReportsCubit, ReportsState>(
      builder: (context, state) {
        return LoadingOverlay(
          isLoading: _isLoadingRange,
          child: Scaffold(
            backgroundColor: AppColors.background,
            appBar: HAppBar(
              title: SiStrings.reports,
              subtitle: SiStrings.isSinhala ? 'වාර්තා' : 'Reports',
              showBack: false,
              onRefresh: () =>
                  context.read<ReportsCubit>().loadDashboardSummary(),
            ),
            body: RefreshIndicator(
              onRefresh: () =>
                  context.read<ReportsCubit>().loadDashboardSummary(),
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _buildDateRangeSelector(),
                    const SizedBox(height: 20),
                    if (_startDate != null && _endDate != null)
                      _buildRangeData(),
                    const SizedBox(height: 20),
                    _buildQuickStats(state),
                    const SizedBox(height: 24),
                    Text(SiStrings.reports,
                        style: AppTextStyles.titleMedium.copyWith(
                            fontWeight: FontWeight.w600, fontSize: 18)),
                    const SizedBox(height: 12),
                    ReportCard(
                      title: SiStrings.dailyReportTitle,
                      icon: Icons.assessment,
                      color: AppColors.primary,
                      onTap: () => context.push('/reports/daily'),
                    ),
                    const SizedBox(height: 12),
                    ReportCard(
                      title: SiStrings.stockReport,
                      icon: Icons.inventory,
                      color: AppColors.warning,
                      onTap: () => context.push('/reports/stock'),
                    ),
                    const SizedBox(height: 12),
                    ReportCard(
                      title: SiStrings.customerReport,
                      icon: Icons.people,
                      color: AppColors.info,
                      onTap: () => context.push('/reports/customer'),
                    ),
                  ],
                ),
              ),
            ),
            bottomNavigationBar: _startDate != null && _endDate != null
                ? SafeArea(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: FilledButton.icon(
                        onPressed: () => context.push('/reports/daily',
                            extra: DateTimeRange(
                                start: _startDate!, end: _endDate!)),
                        icon: const Icon(Icons.description_rounded),
                        label: Text(SiStrings.fullReport),
                      ),
                    ),
                  )
                : null,
          ),
        );
      },
    );
  }

  Widget _buildDateRangeSelector() {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.divider.withOpacity(0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            SiStrings.reportPeriod,
            style:
                AppTextStyles.titleSmall.copyWith(fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: _buildDateField(
                  label: SiStrings.startDate,
                  date: _startDate,
                  onTap: _selectStartDate,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _buildDateField(
                  label: SiStrings.endDate,
                  date: _endDate,
                  onTap: _selectEndDate,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildDateField({
    required String label,
    required DateTime? date,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(
          color: Colors.grey.shade50,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: AppColors.divider.withOpacity(0.3)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: AppTextStyles.labelSmall,
            ),
            const SizedBox(height: 6),
            Text(
              date != null
                  ? '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}'
                  : SiStrings.selectDate,
              style: AppTextStyles.bodyMedium
                  .copyWith(fontWeight: FontWeight.w600),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRangeData() {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
            colors: [AppColors.primary, AppColors.primaryDark]),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            SiStrings.periodSummary,
            style: AppTextStyles.titleMedium.copyWith(color: AppColors.white),
          ),
          const SizedBox(height: 16),
          if (_rangeError != null)
            Text(_rangeError!,
                style:
                    AppTextStyles.bodyMedium.copyWith(color: AppColors.white))
          else
            Wrap(
              alignment: WrapAlignment.spaceAround,
              spacing: 20,
              runSpacing: 12,
              children: [
                _buildRangeStat(SiStrings.totalCount,
                    '${((_range['buyCount'] ?? 0) + (_range['sellCount'] ?? 0))}'),
                _buildRangeStat(
                    SiStrings.sell, 'Rs. ${_format(_range['sellAmount'])}'),
                _buildRangeStat(
                    SiStrings.buy, 'Rs. ${_format(_range['buyAmount'])}'),
                _buildRangeStat(
                    SiStrings.profit, 'Rs. ${_format(_range['profit'])}'),
              ],
            ),
        ],
      ),
    );
  }

  Widget _buildRangeStat(String label, String value) {
    return Column(
      children: [
        Text(label,
            style: AppTextStyles.bodySmall
                .copyWith(color: AppColors.white.withOpacity(0.8))),
        Text(value,
            style: AppTextStyles.titleSmall
                .copyWith(color: AppColors.white, fontWeight: FontWeight.bold)),
      ],
    );
  }

  Future<void> _selectStartDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _startDate ?? DateTime.now(),
      firstDate: DateTime(2020),
      lastDate: DateTime.now(),
    );
    if (picked != null) {
      setState(() {
        _startDate = picked;
        if (_endDate != null && _endDate!.isBefore(_startDate!)) {
          _endDate = null;
        }
      });
      if (_endDate != null) {
        await _loadRangeData();
      }
    }
  }

  Future<void> _selectEndDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _endDate ?? (_startDate ?? DateTime.now()),
      firstDate: _startDate ?? DateTime(2020),
      lastDate: DateTime.now(),
    );
    if (picked != null) {
      setState(() => _endDate = picked);
      await _loadRangeData();
    }
  }

  Future<void> _loadRangeData() async {
    if (_startDate == null || _endDate == null) return;

    setState(() => _isLoadingRange = true);
    final (start, end) = (_startDate!, _endDate!);
    final result = await sl<ReportRepository>().getStatistics(
      startDate: start,
      endDate: DateTime(end.year, end.month, end.day, 23, 59, 59, 999),
    );
    if (!mounted) return;
    setState(() {
      _isLoadingRange = false;
      _rangeError = result.fold((failure) => failure.message, (_) => null);
      _range = result.getOrElse(() => const {});
    });
  }

  Widget _buildQuickStats(ReportsState state) {
    final summary = state.dashboardSummary;
    final today = summary?['today'] ?? {};

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
            colors: [AppColors.primary, AppColors.primaryDark]),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(SiStrings.todaySummary,
              style:
                  AppTextStyles.titleMedium.copyWith(color: AppColors.white)),
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: [
              _buildStatItem(
                  SiStrings.sell,
                  'Rs. ${_format(today['sellAmount'] ?? 0)}',
                  Icons.trending_up),
              _buildStatItem(
                  SiStrings.buy,
                  'Rs. ${_format(today['buyAmount'] ?? 0)}',
                  Icons.trending_down),
              _buildStatItem(
                  SiStrings.profit,
                  'Rs. ${_format(today['profit'] ?? 0)}',
                  Icons.account_balance_wallet),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildStatItem(String label, String value, IconData icon) {
    return Expanded(
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: AppColors.white.withOpacity(0.15),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: AppColors.white, size: 20),
          ),
          const SizedBox(height: 8),
          Text(
            label,
            style: AppTextStyles.bodySmall.copyWith(
              color: AppColors.white.withOpacity(0.8),
              fontSize: 10,
            ),
          ),
          const SizedBox(height: 4),
          SizedBox(
            width: double.infinity,
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                value,
                style: AppTextStyles.titleSmall.copyWith(
                  color: AppColors.white,
                  fontWeight: FontWeight.bold,
                  letterSpacing: -0.2,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _format(dynamic value) {
    final v = (value as num?)?.toDouble() ?? 0;
    return NumberFormatter.formatInteger(v);
  }
}
