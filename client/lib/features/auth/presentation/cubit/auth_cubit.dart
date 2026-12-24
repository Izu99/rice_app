// lib/features/auth/presentation/cubit/auth_cubit.dart

import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_sign_in/google_sign_in.dart';
import '../../../../domain/entities/user_entity.dart';
import '../../../../domain/repositories/auth_repository.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../../injection_container.dart' as di;
import '../../../home/presentation/cubit/dashboard_cubit.dart';
import '../../../profile/presentation/cubit/profile_cubit.dart';
import '../../../buy/presentation/cubit/buy_cubit.dart';
import '../../../buy/presentation/cubit/customer_cubit.dart';
import '../../../sell/presentation/cubit/sell_cubit.dart';
import '../../../stock/presentation/cubit/stock_cubit.dart';
import '../../../stock/presentation/cubit/milling_cubit.dart';
import '../../../reports/presentation/cubit/reports_cubit.dart';
import '../../../super_admin/presentation/cubit/admin_cubit.dart';
import '../../../customers/presentation/cubit/customers_cubit.dart';
import '../../../expenses/presentation/cubit/expenses_cubit.dart';
import '../../../price_management/presentation/cubit/price_management_cubit.dart';
import '../../../../core/network/api_service.dart';
import '../../../../core/utils/logger_utils.dart';
import 'auth_state.dart';

/// Auth Cubit - Manages authentication business logic
class AuthCubit extends Cubit<AuthState> {
  final AuthRepository _authRepository;
  final GoogleSignIn _googleSignIn = GoogleSignIn.instance;
  late final Future<void> _googleReady = _googleSignIn.initialize(
    // The "web client" id: with it Google gives a token the server can check.
    serverClientId:
        '816656670559-ucfdqo2gn4h9gst50rtfi9sjlm8428ja.apps.googleusercontent.com',
  );

  AuthCubit({
    required AuthRepository authRepository,
  })  : _authRepository = authRepository,
        super(AuthState.initial()) {
    if (di.sl.isRegistered<ApiService>()) {
      di.sl<ApiService>().onTokenExpired = _sessionExpired;
    }
    checkAuthStatus();
  }

  // checkAuthStatus (and other methods here) await network/storage calls
  // before emitting. If this cubit gets closed while one of those awaits is
  // still pending (e.g. the widget tree is torn down mid-request), the
  // eventual emit() would otherwise throw "Cannot emit new states after
  // calling close". Guard it once here instead of at every call site.
  @override
  void emit(AuthState state) {
    if (isClosed) return;
    super.emit(state);
  }

  /// Google Sign-In exists on phones and web, not on Windows and Linux.
  bool get _googleSupported =>
      kIsWeb || !(Platform.isWindows || Platform.isLinux);

  /// The server refused the login: expired, password changed or suspended.
  Future<void> _sessionExpired(String? message) async {
    if (state.authStatus == AuthStatus.unauthenticated) return;
    await _authRepository.logout();
    _resetAllCubits();
    emit(state.copyWith(
      authStatus: AuthStatus.unauthenticated,
      loginStatus: LoginStatus.failure,
      clearUser: true,
      errorMessage: message ?? SiStrings.sessionExpired,
    ));
  }

  /// Open the app with the last known user at once, then ask the server.
  Future<void> checkAuthStatus() async {
    final loggedIn =
        (await _authRepository.isLoggedIn()).fold((_) => false, (ok) => ok);
    if (!loggedIn) {
      final saved = _authRepository.savedIdentifier;
      emit(state.copyWith(
        authStatus: AuthStatus.unauthenticated,
        savedIdentifier: saved,
        rememberMe: saved != null,
        clearUser: true,
      ));
      return;
    }

    emit(state.copyWith(
      authStatus: AuthStatus.authenticated,
      user: _authRepository.cachedUser,
      company: _authRepository.cachedCompany,
    ));

    // A new token at every start, so daily users are not asked to log in. When
    // the old one is refused _sessionExpired runs; without internet the last
    // known user stays.
    final user =
        (await _authRepository.refreshToken()).fold((_) => null, (u) => u);
    if (user == null || !state.isAuthenticated) return;
    emit(state.copyWith(user: user));
    final company =
        (await _authRepository.getCompany()).fold((_) => null, (c) => c);
    if (company != null && state.isAuthenticated) {
      emit(state.copyWith(company: company));
    }
  }

  /// Login with identifier (email or phone) and password
  Future<void> login({
    required String identifier, // Can be email or phone
    required String password,
    bool rememberMe = false,
  }) async {
    // Validate input
    final fieldErrors = _validateLoginInput(identifier, password);
    if (fieldErrors.isNotEmpty) {
      emit(state.copyWith(
        loginStatus: LoginStatus.failure,
        fieldErrors: fieldErrors,
      ));
      return;
    }

    emit(state.copyWith(
      loginStatus: LoginStatus.loading,
      clearError: true,
    ));

    final result = await _authRepository.login(
      phone: identifier, // an email works too
      password: password,
      rememberMe: rememberMe,
    );

    await result.fold(
      (failure) async {
        emit(state.copyWith(
          loginStatus: LoginStatus.failure,
          errorMessage: failure.message,
          authStatus: AuthStatus.unauthenticated,
        ));
      },
      (user) async {
        emit(state.copyWith(
          rememberMe: rememberMe,
          savedIdentifier: rememberMe ? identifier : null,
        ));
        await _loggedIn(user);
      },
    );
  }

  /// Login with Google
  Future<void> googleLogin() async {
    void fail(String message) => emit(state.copyWith(
        loginStatus: LoginStatus.failure, errorMessage: message));

    if (state.loginStatus == LoginStatus.loading) return;
    emit(state.copyWith(loginStatus: LoginStatus.loading, clearError: true));
    try {
      if (!_googleSupported) return fail(SiStrings.googleNotAvailable);
      await _googleReady;
      if (!_googleSignIn.supportsAuthenticate()) {
        return fail(SiStrings.googleNotAvailable);
      }

      final account = await _googleSignIn.authenticate(
        scopeHint: ['email', 'profile'],
      );
      final idToken = account.authentication.idToken;
      if (idToken == null) return fail(SiStrings.googleNotAvailable);

      final result = await _authRepository.googleLogin(idToken: idToken);
      await result.fold(
        (failure) async => fail(failure.message.contains('Account not found')
            ? SiStrings.accountNotFound
            : failure.message),
        _loggedIn,
      );
    } on GoogleSignInException catch (e) {
      Log.w('Google Sign-In: ${e.code} ${e.description}', tag: 'AUTH');
      // Android also says "canceled" when the app is not registered with
      // Google, so staying silent would hide that.
      fail(e.code == GoogleSignInExceptionCode.canceled
          ? SiStrings.googleCancelled
          : SiStrings.googleNotAvailable);
    } catch (e) {
      Log.w('Google Sign-In failed: $e', tag: 'AUTH');
      fail(SiStrings.googleNotAvailable);
    }
  }

  Future<void> _loggedIn(UserEntity user) async {
    final company =
        (await _authRepository.getCompany()).fold((_) => null, (c) => c);
    emit(state.copyWith(
      loginStatus: LoginStatus.success,
      authStatus: AuthStatus.authenticated,
      user: user,
      company: company,
      clearError: true,
    ));
  }

  /// Validate login input
  Map<String, String> _validateLoginInput(String identifier, String password) {
    final errors = <String, String>{};

    // Validate identifier (email or phone)
    if (identifier.isEmpty) {
      errors['identifier'] = 'Email or phone number is required';
    } else {
      // Check if it's an email
      final emailRegex = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
      final isEmail = emailRegex.hasMatch(identifier);

      if (isEmail) {
        // Email validation - already done by regex
      } else {
        // Phone validation
        final cleanPhone = identifier.replaceAll(RegExp(r'[^\d]'), '');
        if (cleanPhone.length < 9 || cleanPhone.length > 12) {
          errors['identifier'] = 'Invalid phone number format';
        }
      }
    }

    // Validate password
    if (password.isEmpty) {
      errors['password'] = 'Password is required';
    }

    return errors;
  }

  /// Logout user
  Future<void> logout() async {
    await _authRepository.logout();
    _resetAllCubits();
    emit(state.copyWith(
      authStatus: AuthStatus.unauthenticated,
      loginStatus: LoginStatus.initial,
      clearUser: true,
      clearError: true,
    ));

    if (!_googleSupported) return;
    try {
      await _googleReady;
      await _googleSignIn.signOut();
    } catch (e) {
      Log.w('Google Sign-Out error: $e', tag: 'AUTH');
    }
  }

  /// Reset all Cubits that might contain user-specific data
  void _resetAllCubits() {
    try {
      // Clear API cache first to prevent stale role/user data on next login
      if (di.sl.isRegistered<ApiService>()) di.sl<ApiService>().clearCache();

      if (di.sl.isRegistered<DashboardCubit>()) di.sl<DashboardCubit>().reset();
      if (di.sl.isRegistered<ProfileCubit>()) di.sl<ProfileCubit>().reset();
      if (di.sl.isRegistered<BuyCubit>()) di.sl<BuyCubit>().reset();
      if (di.sl.isRegistered<CustomerCubit>()) di.sl<CustomerCubit>().reset();
      if (di.sl.isRegistered<CustomersCubit>()) di.sl<CustomersCubit>().reset();
      if (di.sl.isRegistered<SellCubit>()) di.sl<SellCubit>().reset();
      if (di.sl.isRegistered<StockCubit>()) di.sl<StockCubit>().reset();
      if (di.sl.isRegistered<MillingCubit>()) di.sl<MillingCubit>().reset();
      if (di.sl.isRegistered<ReportsCubit>()) di.sl<ReportsCubit>().reset();
      if (di.sl.isRegistered<AdminCubit>()) di.sl<AdminCubit>().reset();
      if (di.sl.isRegistered<ExpensesCubit>()) di.sl<ExpensesCubit>().reset();
      if (di.sl.isRegistered<PriceManagementCubit>())
        di.sl<PriceManagementCubit>().reset();
    } catch (e) {
      Log.w('Error resetting cubits: $e', tag: 'AUTH');
    }
  }

  /// Toggle password visibility
  void togglePasswordVisibility() {
    emit(state.copyWith(isPasswordVisible: !state.isPasswordVisible));
  }

  /// Toggle confirm password visibility
  void toggleConfirmPasswordVisibility() {
    emit(state.copyWith(
      isConfirmPasswordVisible: !state.isConfirmPasswordVisible,
    ));
  }

  /// Toggle remember me
  void toggleRememberMe(bool value) {
    emit(state.copyWith(rememberMe: value));
  }

  /// Clear error
  void clearError() {
    emit(state.copyWith(clearError: true));
  }

  /// Register a new company (Public)
  Future<void> registerCompany({
    required String name,
    required String address,
    required String phone,
    required String ownerName,
    required String ownerPhone,
    required String ownerPassword,
    String? email,
    String? registrationNumber,
    String? district,
  }) async {
    emit(state.copyWith(
      registerStatus: RegisterStatus.loading,
      clearError: true,
    ));

    final result = await _authRepository.publicRegisterCompany(
      name: name,
      address: address,
      phone: phone,
      ownerName: ownerName,
      ownerPhone: ownerPhone,
      ownerPassword: ownerPassword,
      email: email,
      registrationNumber: registrationNumber,
      district: district,
    );

    result.fold(
      (failure) {
        emit(state.copyWith(
          registerStatus: RegisterStatus.failure,
          errorMessage: failure.message,
        ));
      },
      (company) {
        emit(state.copyWith(
          registerStatus: RegisterStatus.success,
          successMessage:
              'Company "${company.name}" registered successfully! Your account is pending admin approval.',
          clearError: true,
        ));
      },
    );
  }
}
