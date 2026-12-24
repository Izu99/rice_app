import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_text_styles.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../../core/constants/enums.dart';
import '../../../../core/shared_widgets/h_app_bar.dart';
import '../../../../core/shared_widgets/confirmation_dialog.dart';
import '../../../../core/shared_widgets/loading_overlay.dart';
import '../../../../routes/route_names.dart';
import '../../../../data/models/customer_model.dart';
import '../../../../domain/entities/customer_entity.dart';
import '../../../../domain/entities/transaction_entity.dart';
import '../cubit/customers_cubit.dart';
import '../cubit/customers_state.dart';
import '../../../buy/presentation/cubit/buy_cubit.dart';
import '../../../sell/presentation/cubit/sell_cubit.dart';

class CustomerDetailScreen extends StatefulWidget {
  final String customerId;

  const CustomerDetailScreen({
    super.key,
    required this.customerId,
  });

  @override
  State<CustomerDetailScreen> createState() => _CustomerDetailScreenState();
}

class _CustomerDetailScreenState extends State<CustomerDetailScreen>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  late TabController _tabController;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _tabController = TabController(length: 2, vsync: this);

    // Load customer detail
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<CustomersCubit>().loadCustomerDetail(widget.customerId);
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _tabController.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      context.read<CustomersCubit>().loadCustomerDetail(widget.customerId);
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<CustomersCubit, CustomersState>(
      listenWhen: (previous, current) =>
          previous.formStatus != current.formStatus ||
          previous.detailStatus != current.detailStatus,
      listener: (context, state) {
        if (state.formStatus == CustomerFormStatus.success) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.formSuccessMessage ?? tr('සාර්ථකයි', 'Done')),
              backgroundColor: AppColors.success,
              behavior: SnackBarBehavior.floating,
            ),
          );
        } else if (state.formStatus == CustomerFormStatus.failure) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.formErrorMessage ??
                  tr('ගෙවීම අසාර්ථකයි', 'The payment failed')),
              backgroundColor: AppColors.error,
              behavior: SnackBarBehavior.floating,
            ),
          );
        }
      },
      builder: (context, state) {
        if (state.detailStatus == CustomerDetailStatus.loading) {
          return const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          );
        }

        if (state.detailStatus == CustomerDetailStatus.error ||
            state.selectedCustomer == null) {
          return Scaffold(
            appBar:
                AppBar(title: Text(tr('ගනුදෙනුකරු', 'Customer'))), // Customer
            body: Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(
                    Icons.error_outline,
                    size: 64,
                    color: AppColors.error,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    state.errorMessage ??
                        tr('ගනුදෙනුකරු හමු නොවීය',
                            'Customer not found'), // Customer not found
                    style: AppTextStyles.bodyLarge,
                  ),
                  const SizedBox(height: 24),
                  ElevatedButton(
                    onPressed: () {
                      if (GoRouter.of(context).canPop()) {
                        context.pop();
                      } else {
                        context.go(RouteNames.customers);
                      }
                    },
                    child: Text(tr('ආපසු යන්න', 'Go back')), // Go Back
                  ),
                ],
              ),
            ),
          );
        }

        final customer = state.selectedCustomer!;
        final outstandingBalance = state.selectedCustomer?.balance ?? 0;

        return LoadingOverlay(
          isLoading: state.formStatus == CustomerFormStatus.submitting,
          child: Scaffold(
            backgroundColor: const Color(0xFFF4F6FA),
            body: NestedScrollView(
              headerSliverBuilder: (context, innerBoxIsScrolled) => [
                _buildAppBar(customer),
                _buildQuickStats(customer, outstandingBalance),
                _buildTabBar(),
              ],
              body: TabBarView(
                controller: _tabController,
                children: [
                  _buildInfoTab(customer),
                  _buildTransactionsTab(state),
                ],
              ),
            ),
            bottomNavigationBar:
                _buildBottomActions(customer, outstandingBalance),
          ),
        );
      },
    );
  }

  Widget _buildAppBar(CustomerEntity customer) {
    return HSliverAppBar(
      title: customer.name,
      subtitle: tr(
          customer.customerType.sinhalaName, customer.customerType.displayName),
      onRefresh: () =>
          context.read<CustomersCubit>().loadCustomerDetail(customer.id),
      actions: [
        IconButton(
          icon: const Icon(Icons.edit_rounded, color: Colors.white, size: 20),
          onPressed: () => _editCustomer(customer),
          tooltip: tr('සංස්කරණය', 'Edit'),
        ),
        IconButton(
          icon: const Icon(Icons.delete_outline_rounded,
              color: Colors.white, size: 20),
          onPressed: () => _deleteCustomer(customer),
          tooltip: tr('මකා දමන්න', 'Delete'),
        ),
      ],
    );
  }

  Widget _buildQuickStats(CustomerEntity customer, double balance) {
    return SliverToBoxAdapter(
      child: Container(
        margin: const EdgeInsets.all(16),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(24),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withOpacity(0.04),
              blurRadius: 16,
              offset: const Offset(0, 4),
            ),
          ],
          border: Border.all(color: const Color(0xFFE8E8EE), width: 1),
        ),
        child: Row(
          children: [
            Expanded(
              child: _buildStatItem(
                icon: Icons.account_balance_wallet_rounded,
                label: tr('ශේෂය (Balance)', 'Balance'),
                value: _formatBalance(balance),
                valueColor:
                    balance == 0 ? AppColors.success : const Color(0xFFE53935),
              ),
            ),
            const SizedBox(width: 8),
            Container(
              width: 1,
              height: 32,
              color: const Color(0xFFF0F0F5),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _buildStatItem(
                icon: Icons.insights_rounded,
                label: tr('තත්ත්වය (Status)', 'Status'),
                value: _getSinhalaBalanceStatus(balance),
                valueColor: _getBalanceStatusColor(balance),
              ),
            ),
            if (balance != 0) ...[
              const SizedBox(width: 12),
              _buildPayActionBtn(
                label: balance < 0
                    ? tr('ගෙවන්න', 'Pay')
                    : tr('ලබාගන්න', 'Receive'),
                icon: balance < 0
                    ? Icons.payments_rounded
                    : Icons.move_to_inbox_rounded,
                color: const Color(
                    0xFF4CAF50), // Green for Pay money (any direction)
                onTap: () => _handlePayAll(context),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildPayActionBtn({
    required String label,
    required IconData icon,
    required Color color,
    required VoidCallback onTap,
  }) {
    return Material(
      color: color,
      borderRadius: BorderRadius.circular(16),
      elevation: 4,
      shadowColor: color.withOpacity(0.4),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, color: Colors.white, size: 20),
              const SizedBox(height: 4),
              Text(
                label,
                style: const TextStyle(
                  color: Colors.white,
                  fontWeight: FontWeight.bold,
                  fontSize: 10,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  String _getSinhalaBalanceStatus(double balance) {
    if (balance > 0) return tr('ලැබිය යුතුයි', 'To receive');
    if (balance < 0) return tr('ගෙවිය යුතුයි', 'To pay');
    return tr('ශේෂයක් නැත', 'No balance');
  }

  Widget _buildStatItem({
    required IconData icon,
    required String label,
    required String value,
    Color? valueColor,
  }) {
    return Column(
      children: [
        Icon(icon, color: const Color(0xFF8E8E93), size: 20),
        const SizedBox(height: 8),
        FittedBox(
          child: Text(
            value,
            style: TextStyle(
              fontWeight: FontWeight.bold,
              fontSize: 16,
              color: valueColor ?? AppColors.textPrimary,
            ),
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: const TextStyle(
            color: Color(0xFF8E8E93),
            fontSize: 10,
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    );
  }

  Widget _buildTabBar() {
    return SliverPersistentHeader(
      pinned: true,
      delegate: _TabBarDelegate(
        child: Container(
          color: const Color(0xFFF4F6FA),
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: TabBar(
            controller: _tabController,
            labelColor: Colors.white,
            unselectedLabelColor: const Color(0xFF8E8E93),
            indicatorSize: TabBarIndicatorSize.tab,
            indicator: BoxDecoration(
              borderRadius: BorderRadius.circular(12),
              color: AppColors.primary,
            ),
            dividerColor: Colors.transparent,
            tabs: [
              Tab(
                  child: Text(tr('විස්තර', 'Details'),
                      style: TextStyle(
                          fontWeight: FontWeight.w600, fontSize: 13))), // Info
              Tab(
                  child: Text(tr('ගනුදෙනු ඉතිහාසය', 'Transaction history'),
                      style: TextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 13))), // History
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildInfoTab(CustomerEntity customer) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _buildInfoCard(
          title: tr('සම්බන්ධ කර ගැනීමට', 'Contact'), // Contact Details
          icon: Icons.contact_phone,
          children: [
            _buildInfoRow(
              icon: Icons.phone,
              label: tr('දුරකථන අංකය', 'Phone number'),
              value: customer.formattedPhone,
              onTap: () => _callCustomer(customer.phone),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    icon: const Icon(Icons.call, color: AppColors.success),
                    onPressed: () => _callCustomer(customer.phone),
                    iconSize: 20,
                  ),
                  IconButton(
                    icon: const Icon(Icons.message, color: AppColors.info),
                    onPressed: () => _messageCustomer(customer.phone),
                    iconSize: 20,
                  ),
                ],
              ),
            ),
            if (customer.secondaryPhone != null &&
                customer.secondaryPhone!.isNotEmpty)
              _buildInfoRow(
                icon: Icons.phone_android,
                label: tr('අමතර දුරකථන අංකය', 'Second phone number'),
                value: customer.secondaryPhone!,
              ),
            if (customer.email != null && customer.email!.isNotEmpty)
              _buildInfoRow(
                icon: Icons.email_outlined,
                label: tr('විද්‍යුත් තැපෑල', 'Email'),
                value: customer.email!,
              ),
          ],
        ),
        const SizedBox(height: 16),
        _buildInfoCard(
          title: tr('ලිපිනය', 'Address'), // Location
          icon: Icons.location_on,
          children: [
            if (customer.address != null && customer.address!.isNotEmpty)
              _buildInfoRow(
                icon: Icons.map_outlined,
                label: tr('ලිපිනය', 'Address'),
                value: customer.address!,
                onTap: () => _copyToClipboard(customer.address!),
              ),
            if (customer.city != null && customer.city!.isNotEmpty)
              _buildInfoRow(
                icon: Icons.location_city,
                label: tr('නගරය', 'City'),
                value: customer.city!,
              ),
          ],
        ),
        const SizedBox(height: 16),
        _buildInfoCard(
          title: tr('ගිණුමේ තොරතුරු', 'Account details'), // Account Settings
          icon: Icons.settings_outlined,
          children: [
            _buildInfoRow(
              icon: Icons.category_outlined,
              label: tr('භූමිකාව', 'Role'),
              value: tr(customer.customerType.sinhalaName,
                  customer.customerType.displayName),
              valueColor: AppColors.primary,
            ),
          ],
        ),
        const SizedBox(height: 16),
        if (customer.notes != null && customer.notes!.isNotEmpty) ...[
          _buildInfoCard(
            title: tr('සටහන්', 'Notes'), // Internal Notes
            icon: Icons.note_outlined,
            children: [
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(customer.notes!, style: AppTextStyles.bodyMedium),
              ),
            ],
          ),
          const SizedBox(height: 16),
        ],
        const SizedBox(height: 100),
      ],
    );
  }

  Widget _buildInfoCard({
    required String title,
    required IconData icon,
    required List<Widget> children,
  }) {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.white,
        borderRadius: BorderRadius.circular(16),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.05),
            blurRadius: 10,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: Row(
              children: [
                Icon(icon, color: AppColors.primary, size: 20),
                const SizedBox(width: 8),
                Text(
                  title,
                  style: AppTextStyles.titleSmall.copyWith(
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          ...children,
        ],
      ),
    );
  }

  Widget _buildInfoRow({
    required IconData icon,
    required String label,
    required String value,
    Color? valueColor,
    VoidCallback? onTap,
    Widget? trailing,
  }) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(
          children: [
            Icon(icon, color: AppColors.textSecondary, size: 18),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    style: AppTextStyles.labelSmall.copyWith(
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    value,
                    style: AppTextStyles.bodyMedium.copyWith(
                      color: valueColor ?? AppColors.textPrimary,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
            if (trailing != null) trailing,
          ],
        ),
      ),
    );
  }

  Widget _buildTransactionsTab(CustomersState state) {
    if (state.customerTransactions.isEmpty) {
      return Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: AppColors.primary.withOpacity(0.05),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.receipt_long_rounded,
                color: AppColors.primary,
                size: 48,
              ),
            ),
            const SizedBox(height: 16),
            Text(
              tr('ගනුදෙනු ඉතිහාසය හමු නොවීය',
                  'No transactions found'), // No transactions found
              style: TextStyle(
                color: AppColors.textPrimary,
                fontWeight: FontWeight.w600,
                fontSize: 16,
              ),
            ),
          ],
        ),
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: state.customerTransactions.length,
      itemBuilder: (context, index) {
        final txn = state.customerTransactions[index];
        final type = txn['type']?.toString().toLowerCase() ?? 'buy';
        final isBuy = type == 'buy';
        final color = isBuy ? const Color(0xFFE53935) : const Color(0xFF4CAF50);
        final balance = (txn['balance'] as num?)?.toDouble() ?? 0.0;
        final hasBalance = balance > 0;
        final totalAmount = (txn['total_amount'] ?? txn['totalAmount'] ?? 0.0)
            .toString(); // Handle potential null or different keys

        return Container(
          margin: const EdgeInsets.only(bottom: 12),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: const Color(0xFFE8E8EE), width: 1),
          ),
          child: Column(
            children: [
              ListTile(
                onTap: () => _showTransactionDetail(context, txn),
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                leading: Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    color: color.withOpacity(0.1),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Icon(
                    isBuy
                        ? Icons.call_received_rounded
                        : Icons.call_made_rounded,
                    color: color,
                    size: 24,
                  ),
                ),
                title: Text(
                  isBuy
                      ? tr('මිලදී ගැනීම', 'Purchase')
                      : tr('විකිණීම', 'Sale'), // Purchase / Sale
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    color: AppColors.textPrimary,
                    fontSize: 15,
                  ),
                ),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SizedBox(height: 4),
                    Text(
                      DateFormat('yyyy MMM dd').format(DateTime.parse(
                          txn['date'] ??
                              txn['transactionDate'] ??
                              DateTime.now().toIso8601String())),
                      style: const TextStyle(
                        color: Color(0xFF8E8E93),
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 4),
                    if (hasBalance)
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: AppColors.error.withOpacity(0.1),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          tr('හිඟ: Rs. $balance', 'Due: Rs. $balance'),
                          style: const TextStyle(
                            color: AppColors.error,
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      )
                    else
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: AppColors.success.withOpacity(0.1),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          tr('ගෙවා ඇත', 'Paid'), // Paid
                          style: TextStyle(
                            color: AppColors.success,
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                  ],
                ),
                trailing: Text(
                  'Rs. $totalAmount',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: hasBalance ? color : AppColors.success,
                    fontSize: 16,
                  ),
                ),
              ),
              if (hasBalance)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                  child: SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () => _showPaymentDialog(context, txn),
                      icon: Icon(
                          isBuy
                              ? Icons.payments_rounded
                              : Icons.move_to_inbox_rounded,
                          size: 16),
                      label: Text(isBuy
                          ? tr('ගෙවන්න', 'Pay')
                          : tr('ලබාගන්න', 'Receive')), // Pay / Receive
                      style: OutlinedButton.styleFrom(
                        foregroundColor:
                            isBuy ? AppColors.error : AppColors.success,
                        side: BorderSide(
                            color: isBuy ? AppColors.error : AppColors.success),
                        padding: const EdgeInsets.symmetric(
                            horizontal: 12, vertical: 10),
                        minimumSize: const Size(0, 40),
                        shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8)),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }

  void _showTransactionDetail(BuildContext context, Map<String, dynamic> txn) {
    final transactionId = (txn['id'] ?? txn['_id'])?.toString();
    if (transactionId == null) return;

    // Keep a reference to the screen's own (long-lived) context. The sheet's
    // context gets deactivated the instant it's popped, so it can't be used
    // afterwards to open the payment dialog or read the cubit.
    final rootContext = context;
    final cubit = context.read<CustomersCubit>();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) {
        return DraggableScrollableSheet(
          initialChildSize: 0.7,
          minChildSize: 0.4,
          maxChildSize: 0.92,
          expand: false,
          builder: (context, scrollController) {
            return FutureBuilder<TransactionEntity?>(
              future: cubit.getTransactionDetail(transactionId),
              builder: (context, snapshot) {
                return Container(
                  decoration: const BoxDecoration(
                    color: Colors.white,
                    borderRadius:
                        BorderRadius.vertical(top: Radius.circular(24)),
                  ),
                  child: snapshot.connectionState == ConnectionState.waiting
                      ? const Center(child: CircularProgressIndicator())
                      : snapshot.data == null
                          ? Center(
                              child: Text(
                                tr('ගනුදෙනු විස්තර හමු නොවීය',
                                    'Transaction details not found'),
                                style: AppTextStyles.bodyLarge,
                              ),
                            )
                          : _buildTransactionDetailContent(
                              context,
                              rootContext,
                              scrollController,
                              snapshot.data!,
                            ),
                );
              },
            );
          },
        );
      },
    );
  }

  Widget _buildTransactionDetailContent(
    BuildContext context,
    BuildContext rootContext,
    ScrollController scrollController,
    TransactionEntity txn,
  ) {
    final isBuy = txn.isBuyTransaction;
    final color = isBuy ? const Color(0xFFE53935) : const Color(0xFF4CAF50);
    final hasBalance = txn.dueAmount > 0;

    return Column(
      children: [
        Container(
          margin: const EdgeInsets.only(top: 10),
          width: 40,
          height: 4,
          decoration: BoxDecoration(
            color: const Color(0xFFE0E0E0),
            borderRadius: BorderRadius.circular(2),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  isBuy
                      ? tr('මිලදී ගැනීමේ විස්තර', 'Purchase details')
                      : tr('විකිණීමේ විස්තර', 'Sale details'),
                  style: AppTextStyles.titleMedium
                      .copyWith(fontWeight: FontWeight.bold),
                ),
              ),
              Text(
                txn.transactionNumber,
                style: const TextStyle(
                  color: Color(0xFF8E8E93),
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: ListView(
            controller: scrollController,
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
            children: [
              Text(
                txn.formattedDateTime,
                style: const TextStyle(color: Color(0xFF8E8E93), fontSize: 12),
              ),
              const SizedBox(height: 16),
              Container(
                decoration: BoxDecoration(
                  border: Border.all(color: const Color(0xFFE8E8EE)),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 8),
                      decoration: const BoxDecoration(
                        color: Color(0xFFF4F6FA),
                        borderRadius:
                            BorderRadius.vertical(top: Radius.circular(12)),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                              flex: 3,
                              child: Text(tr('වර්ගය', 'Type'),
                                  style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 12))),
                          Expanded(
                              flex: 2,
                              child: Text(tr('බර', 'Weight'),
                                  style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 12))),
                          Expanded(
                              flex: 2,
                              child: Text(tr('මිල', 'Price'),
                                  style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 12))),
                          Expanded(
                              flex: 3,
                              child: Text(tr('මුදල', 'Amount'),
                                  textAlign: TextAlign.end,
                                  style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 12))),
                        ],
                      ),
                    ),
                    ...txn.items.map((item) => Padding(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 10),
                          child: Row(
                            children: [
                              Expanded(
                                  flex: 3,
                                  child: Text(item.displayName,
                                      style: const TextStyle(fontSize: 13))),
                              Expanded(
                                  flex: 2,
                                  child: Padding(
                                    padding: const EdgeInsets.only(right: 6),
                                    child: Text(item.formattedWeight,
                                        style: const TextStyle(fontSize: 13)),
                                  )),
                              Expanded(
                                  flex: 2,
                                  child: Padding(
                                    padding: const EdgeInsets.only(right: 6),
                                    child: Text(
                                        'Rs. ${item.pricePerKg.toStringAsFixed(0)}',
                                        style: const TextStyle(fontSize: 13)),
                                  )),
                              Expanded(
                                  flex: 3,
                                  child: Text(item.formattedTotalPrice,
                                      textAlign: TextAlign.end,
                                      style: const TextStyle(
                                          fontSize: 13,
                                          fontWeight: FontWeight.bold))),
                            ],
                          ),
                        )),
                    if (txn.items.isEmpty)
                      Padding(
                        padding: EdgeInsets.all(16),
                        child: Text(tr('අයිතම හමු නොවීය', 'No items found'),
                            style: TextStyle(color: Color(0xFF8E8E93))),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xFFF4F6FA),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  children: [
                    _buildDetailRow(
                        tr('ගනුදෙනුකරු', 'Customer'), txn.customerName),
                    _buildDetailRow(tr('මුළු බර', 'Total weight'),
                        txn.formattedTotalWeight),
                    _buildDetailRow(tr('ගෙවූ මුදල', 'Amount paid'),
                        txn.formattedPaidAmount),
                    const Divider(height: 20),
                    _buildDetailRow(
                      tr('මුළු මුදල', 'Total amount'),
                      txn.formattedTotalAmount,
                      valueStyle: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 16,
                          color: hasBalance ? color : AppColors.success),
                    ),
                    if (hasBalance)
                      _buildDetailRow(
                        tr('හිඟ මුදල', 'Amount due'),
                        txn.formattedDueAmount,
                        valueStyle: const TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 16,
                            color: AppColors.error),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
            child: SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: () {
                  Navigator.pop(context);
                  if (hasBalance) {
                    _showPaymentDialog(rootContext, {
                      'id': txn.id,
                      'balance': txn.dueAmount,
                      'type': txn.type.name,
                      'transactionNumber': txn.transactionNumber,
                    });
                  }
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor:
                      hasBalance ? AppColors.success : const Color(0xFF8E8E93),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12)),
                ),
                child: Text(
                  hasBalance
                      ? (isBuy
                          ? tr('හිඟ මුදල ගෙවන්න', 'Pay amount due')
                          : tr('හිඟ මුදල ලබාගන්න', 'Receive amount due'))
                      : tr('වසන්න', 'Close'),
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildDetailRow(String label, String value, {TextStyle? valueStyle}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label,
              style: const TextStyle(color: Color(0xFF8E8E93), fontSize: 13)),
          Text(value,
              style: valueStyle ??
                  const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
        ],
      ),
    );
  }

  Widget _buildBottomActions(CustomerEntity customer, double balance) {
    final hasPayableBalance = balance < 0;
    final hasReceivableBalance = balance > 0;
    final hasBalance = hasPayableBalance || hasReceivableBalance;

    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
      decoration: BoxDecoration(
        color: Colors.white,
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.06),
            blurRadius: 12,
            offset: const Offset(0, -3),
          ),
        ],
      ),
      child: SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (hasBalance) ...[
              _buildActionBtn(
                label: hasPayableBalance
                    ? tr('හිඟ මුදල ගෙවන්න', 'Pay amount due')
                    : tr('හිඟ මුදල ලබාගන්න', 'Receive amount due'),
                icon: hasPayableBalance
                    ? Icons.payments_rounded
                    : Icons.move_to_inbox_rounded,
                color: hasPayableBalance ? AppColors.error : AppColors.success,
                onTap: () => _handlePayAll(context),
              ),
              const SizedBox(height: 8),
            ],
            Row(
              children: [
                if (customer.customerType.canBuy)
                  Expanded(
                    child: _buildActionBtn(
                      label: tr('මිලදී ගැනීම', 'Purchase'),
                      icon: Icons.shopping_bag_rounded,
                      color: const Color(0xFF4CAF50),
                      onTap: () => _continueToBuy(customer),
                    ),
                  ),
                if (customer.customerType.canBuy &&
                    customer.customerType.canSell)
                  const SizedBox(width: 8),
                if (customer.customerType.canSell)
                  Expanded(
                    child: _buildActionBtn(
                      label: tr('විකිණීම', 'Sale'),
                      icon: Icons.sell_rounded,
                      color: const Color(0xFF2196F3),
                      onTap: () => _continueToSell(customer),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }

  void _handlePayAll(BuildContext context) {
    final cubit = context.read<CustomersCubit>();
    final txnsWithBalance = cubit.state.customerTransactions
        .where((t) => ((t['balance'] as num?)?.toDouble() ?? 0.0) > 0)
        .toList();

    if (txnsWithBalance.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
            content: Text(tr('ගෙවීමට හිඟ ගනුදෙනු කිසිවක් නැත',
                'No transactions with an amount due'))),
      );
      return;
    }

    final totalBalance = txnsWithBalance.fold<double>(
        0.0, (sum, t) => sum + ((t['balance'] as num?)?.toDouble() ?? 0.0));
    final isBuy =
        (txnsWithBalance.first['type']?.toString().toLowerCase() ?? 'buy') ==
            'buy';
    final formattedTotal =
        'Rs. ${totalBalance.toStringAsFixed(2).replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',')}';

    showDialog(
      context: context,
      builder: (dialogContext) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Text(isBuy
            ? tr('සියලුම හිඟ මුදල් ගෙවන්න', 'Pay everything due')
            : tr('සියලුම හිඟ මුදල් ලබාගන්න', 'Receive everything due')),
        content: Text(
          tr('${txnsWithBalance.length} ගනුදෙනු සඳහා $formattedTotal ${isBuy ? 'ගෙවීමට' : 'ලබාගැනීමට'} සූදානම්ද?',
              '${isBuy ? 'Pay' : 'Receive'} $formattedTotal for ${txnsWithBalance.length} transactions?'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: Text(tr('නැත', 'No')),
          ),
          ElevatedButton(
            onPressed: () {
              Navigator.pop(dialogContext);
              cubit.payAllOutstanding();
            },
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.success,
              foregroundColor: Colors.white,
            ),
            child: Text(isBuy
                ? tr('ඔව්, ගෙවන්න', 'Yes, pay')
                : tr('ඔව්, ලබාගන්න', 'Yes, receive')),
          ),
        ],
      ),
    );
  }

  void _showPaymentDialog(BuildContext context, Map<String, dynamic> txn) {
    final balance = (txn['balance'] as num?)?.toDouble() ?? 0.0;
    final type = txn['type']?.toString().toLowerCase() ?? 'buy';
    final isBuy = type == 'buy';
    final transactionId = txn['id'] ?? txn['_id'];
    final txnNumber =
        txn['transactionNumber'] ?? txn['transaction_number'] ?? 'N/A';
    final formattedBalance =
        'Rs. ${balance.toStringAsFixed(2).replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',')}';

    // Often only a part is paid, so the full amount is just the suggestion.
    final amountController =
        TextEditingController(text: balance.toStringAsFixed(2));

    showDialog(
      context: context,
      builder: (dialogContext) => AlertDialog(
        scrollable: true,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        contentPadding: EdgeInsets.zero,
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Header
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 20),
              decoration: BoxDecoration(
                color: AppColors.success.withOpacity(0.08),
                borderRadius:
                    const BorderRadius.vertical(top: Radius.circular(20)),
              ),
              child: Center(
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: AppColors.success.withOpacity(0.15),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(Icons.payments_rounded,
                      size: 32, color: AppColors.success),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 20),
              child: Column(
                children: [
                  Text(
                    isBuy
                        ? tr('ගෙවීම් තහවුරු කරන්න', 'Confirm payment')
                        : tr('ලැබීම් තහවුරු කරන්න', 'Confirm receipt'),
                    style: const TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF1C1C2E)),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF4F6FA),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Column(
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(tr('ගනුදෙනු අංකය', 'Transaction number'),
                                style: TextStyle(
                                    color: Color(0xFF8E8E93), fontSize: 13)),
                            Text(txnNumber,
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600, fontSize: 13)),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(tr('හිඟ මුදල', 'Amount due'),
                                style: TextStyle(
                                    color: Color(0xFF8E8E93), fontSize: 13)),
                            Text(
                              formattedBalance,
                              style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 16,
                                  color: isBuy
                                      ? AppColors.error
                                      : AppColors.success),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: amountController,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(
                      labelText:
                          isBuy ? SiStrings.payingNow : SiStrings.receivingNow,
                      prefixText: 'Rs. ',
                      border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        actionsAlignment: MainAxisAlignment.center,
        actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        actions: [
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () => Navigator.pop(dialogContext),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12)),
                  ),
                  child: Text(tr('නැත', 'No')),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: ElevatedButton(
                  onPressed: () {
                    final amount =
                        double.tryParse(amountController.text.trim()) ?? 0;
                    if (amount <= 0 || amount > balance) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(SiStrings.checkAmount(balance)),
                          backgroundColor: AppColors.error,
                        ),
                      );
                      return;
                    }
                    Navigator.pop(dialogContext);
                    context.read<CustomersCubit>().addPayment(
                          transactionId: transactionId,
                          amount: amount,
                          method: PaymentMethod.cash,
                          notes: null,
                        );
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.success,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12)),
                    elevation: 0,
                  ),
                  child: Text(tr('ඔව්, ගෙවන්න', 'Yes, pay'),
                      style: TextStyle(fontWeight: FontWeight.bold)),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildActionBtn({
    required String label,
    required IconData icon,
    required Color color,
    required VoidCallback onTap,
  }) {
    return Material(
      color: color,
      borderRadius: BorderRadius.circular(14),
      elevation: 2,
      shadowColor: color.withOpacity(0.35),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          height: 46,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, color: Colors.white, size: 18),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  label,
                  style: const TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // Helper methods
  Color _getBalanceStatusColor(double balance) {
    if (balance > 0) return AppColors.success;
    if (balance < 0) return AppColors.error;
    return AppColors.textSecondary;
  }

  String _formatBalance(double balance) {
    final prefix = balance >= 0 ? '' : '-';
    return '${prefix}Rs. ${balance.abs().toStringAsFixed(2)}';
  }

  void _callCustomer(String phone) {
    _launchUrl('tel:$phone');
  }

  void _messageCustomer(String phone) {
    _launchUrl('sms:$phone');
  }

  Future<void> _launchUrl(String urlString) async {
    final Uri url = Uri.parse(urlString);
    try {
      if (await canLaunchUrl(url)) {
        await launchUrl(url);
      } else {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Could not launch dialer')),
          );
        }
      }
    } catch (e) {
      debugPrint('Error launching URL: $e');
    }
  }

  void _copyToClipboard(String text) {
    Clipboard.setData(ClipboardData(text: text));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
          content: Text(tr('පිටපත් කරන ලදී', 'Copied'))), // Copied to clipboard
    );
  }

  void _editCustomer(CustomerEntity customer) {
    context.pushNamed('customerEdit', pathParameters: {'id': customer.id});
  }

  Future<void> _deleteCustomer(CustomerEntity customer) async {
    final confirmed = await ConfirmationDialog.showDelete(
      context,
      title: tr('ගනුදෙනුකරු මකා දමන්නද?', 'Delete this customer?'),
      itemName: customer.name,
    );

    if (!confirmed || !mounted) return;
    final deleted =
        await context.read<CustomersCubit>().deleteCustomer(customer.id);
    if (!deleted || !mounted) return;
    if (GoRouter.of(context).canPop()) {
      context.pop();
    } else {
      context.go(RouteNames.customers);
    }
  }

  void _continueToBuy(CustomerEntity customer) {
    final customerModel = CustomerModel.fromEntity(customer, 'current_company');
    context.read<BuyCubit>().selectCustomer(customerModel);
    context.pushNamed('buyProcess');
  }

  void _continueToSell(CustomerEntity customer) {
    final customerModel = CustomerModel.fromEntity(customer, 'current_company');
    context.read<SellCubit>().selectCustomer(customerModel);
    context.pushNamed('sellProcess');
  }
}

class _TabBarDelegate extends SliverPersistentHeaderDelegate {
  final Widget child;
  _TabBarDelegate({required this.child});

  @override
  Widget build(
          BuildContext context, double shrinkOffset, bool overlapsContent) =>
      child;

  @override
  double get maxExtent => 48;
  @override
  double get minExtent => 48;
  @override
  bool shouldRebuild(covariant SliverPersistentHeaderDelegate oldDelegate) =>
      false;
}
