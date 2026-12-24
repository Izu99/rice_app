import 'package:dartz/dartz.dart';
import '../../core/constants/enums.dart';
import '../../core/errors/exceptions.dart';
import '../../core/errors/failures.dart';
import '../../core/network/network_info.dart';
import '../../core/utils/logger_utils.dart';
import '../../domain/entities/user_entity.dart';
import '../../domain/repositories/auth_repository.dart';
import '../../core/security/token_storage.dart';
import '../datasources/remote/auth_remote_ds.dart';
import '../models/company_model.dart';

class AuthRepositoryImpl implements AuthRepository {
  final AuthRemoteDataSource remoteDataSource;
  final NetworkInfo networkInfo;
  final TokenStorage tokenStorage;

  AuthRepositoryImpl(
      {required this.remoteDataSource,
      required this.networkInfo,
      required this.tokenStorage});

  @override
  Future<Either<Failure, UserEntity>> login(
      {required String phone,
      required String password,
      bool rememberMe = false}) async {
    if (!await networkInfo.isConnected) {
      return const Left(NetworkFailure(message: 'No internet connection'));
    }
    try {
      final authResponse =
          await remoteDataSource.login(identifier: phone, password: password);
      await tokenStorage.saveToken(authResponse.accessToken);

      await tokenStorage.saveIdentifier(rememberMe ? phone : null);

      final userEntity = authResponse.user.toEntity();
      await tokenStorage.saveUser(userEntity);

      if (authResponse.company != null) {
        await tokenStorage.saveCompany(authResponse.company!);
      }

      Log.auth(
          'Login success: user=${userEntity.name}, companyId=${userEntity.companyId}');
      return Right(userEntity);
    } catch (e) {
      if (e is AuthException) {
        return Left(AuthFailure(message: e.message, code: e.statusCode));
      }
      if (e is ServerException) return Left(ServerFailure(message: e.message));
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, UserEntity>> googleLogin({
    required String idToken,
  }) async {
    if (!await networkInfo.isConnected) {
      return const Left(NetworkFailure(message: 'No internet connection'));
    }
    try {
      final authResponse = await remoteDataSource.googleLogin(idToken: idToken);
      await tokenStorage.saveToken(authResponse.accessToken);

      final userEntity = authResponse.user.toEntity();
      await tokenStorage.saveUser(userEntity);

      if (authResponse.company != null) {
        await tokenStorage.saveCompany(authResponse.company!);
      }

      return Right(userEntity);
    } catch (e) {
      if (e is AuthException) {
        return Left(AuthFailure(message: e.message, code: e.statusCode));
      }
      if (e is ServerException) return Left(ServerFailure(message: e.message));
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, UserEntity>> register(
      {required String name,
      required String phone,
      required String password,
      required String companyId,
      UserRole role = UserRole.operator}) async {
    if (!await networkInfo.isConnected) {
      return const Left(NetworkFailure(message: 'No internet connection'));
    }
    try {
      final authResponse = await remoteDataSource.register(
          name: name,
          phone: phone,
          password: password,
          companyId: companyId,
          role: role);
      await tokenStorage.saveToken(authResponse.accessToken);

      final userEntity = authResponse.user.toEntity();
      await tokenStorage.saveUser(userEntity);

      if (authResponse.company != null) {
        await tokenStorage.saveCompany(authResponse.company!);
      }

      return Right(userEntity);
    } catch (e) {
      if (e is AuthException) {
        return Left(AuthFailure(message: e.message, code: e.statusCode));
      }
      if (e is ValidationException) {
        return Left(
            ValidationFailure(message: e.message, fieldErrors: e.errors));
      }
      if (e is NetworkException) return const Left(NetworkFailure());
      if (e is ServerException) return Left(ServerFailure(message: e.message));
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, void>> logout() async {
    await tokenStorage.clearAll();
    return const Right(null);
  }

  @override
  Future<Either<Failure, bool>> isLoggedIn() async {
    final token = await tokenStorage.getToken();
    final user = tokenStorage.getUser();
    return Right(token != null && token.isNotEmpty && user != null);
  }

  @override
  UserEntity? get cachedUser => tokenStorage.getUser();

  @override
  CompanyModel? get cachedCompany => tokenStorage.getCompany();

  @override
  String? get savedIdentifier => tokenStorage.savedIdentifier;

  @override
  Future<Either<Failure, UserEntity>> getCurrentUser() async {
    final cached = tokenStorage.getUser();
    try {
      final user = (await remoteDataSource.getCurrentUser()).toEntity();
      await tokenStorage.saveUser(user);
      return Right(user);
    } catch (e) {
      // Without a connection the last known user is right; without a login
      // it is not.
      if (cached != null && !(e is AuthException && e.statusCode == 401)) {
        return Right(cached);
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, UserEntity>> updateProfile(
      {String? name, String? email, String? avatar}) async {
    if (!await networkInfo.isConnected) {
      return const Left(NetworkFailure(message: 'No internet connection'));
    }
    try {
      final updatedUser = await remoteDataSource.updateProfile(
          name: name, email: email, avatar: avatar);
      final entity = updatedUser.toEntity();
      await tokenStorage.saveUser(entity);
      return Right(entity);
    } catch (e) {
      if (e is AuthException) return Left(AuthFailure(message: e.message));
      if (e is ServerException) return Left(ServerFailure(message: e.message));
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, bool>> changePassword(
      {required String currentPassword, required String newPassword}) async {
    if (!await networkInfo.isConnected) {
      return const Left(NetworkFailure(message: 'No internet connection'));
    }
    try {
      // The old token ends with the old password.
      final token = await remoteDataSource.changePassword(
          currentPassword: currentPassword, newPassword: newPassword);
      await tokenStorage.saveToken(token);
      return const Right(true);
    } catch (e) {
      if (e is AuthException) {
        return Left(AuthFailure(message: e.message, code: e.statusCode));
      }
      if (e is ServerException) return Left(ServerFailure(message: e.message));
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, String?>> getToken() async {
    final token = await tokenStorage.getToken();
    return Right(token);
  }

  @override
  Future<Either<Failure, UserEntity>> refreshToken() async {
    try {
      final authResponse = await remoteDataSource.refreshToken();
      // Logged out while the answer was on its way
      if (await tokenStorage.getToken() == null) {
        return const Left(AuthFailure(code: 401));
      }
      await tokenStorage.saveToken(authResponse.accessToken);
      final user = authResponse.user.toEntity();
      await tokenStorage.saveUser(user);
      return Right(user);
    } catch (e) {
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, CompanyModel?>> getCompany() async {
    final cached = tokenStorage.getCompany();
    try {
      final companyId = tokenStorage.getUser()?.companyId ?? '';
      if (companyId.isEmpty) return const Right(null);
      final company = await remoteDataSource.getCompanyDetails(companyId);
      await tokenStorage.saveCompany(company);
      return Right(company);
    } catch (e) {
      if (cached != null) return Right(cached);
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, CompanyModel>> updateCompany(
      {required CompanyModel company}) async {
    try {
      final updated = await remoteDataSource.updateCompany(company);
      await tokenStorage.saveCompany(updated);
      return Right(updated);
    } catch (e) {
      if (e is ServerException) return Left(ServerFailure(message: e.message));
      if (e is AuthException) {
        return Left(AuthFailure(message: e.message, code: e.statusCode));
      }
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, bool>> updateFcmToken(String fcmToken) async {
    try {
      await remoteDataSource.updateFcmToken(fcmToken);
      return const Right(true);
    } catch (e) {
      return const Right(false); // Fail silently for FCM
    }
  }

  @override
  Future<Either<Failure, bool>> isPhoneRegistered(String phone) async {
    try {
      final exists = await remoteDataSource.isPhoneRegistered(phone);
      return Right(exists);
    } catch (e) {
      return Left(failureOf(e));
    }
  }

  @override
  Future<Either<Failure, DateTime?>> getLastSyncTime() async {
    // Local storage
    return const Right(null);
  }

  @override
  Future<Either<Failure, void>> saveLastSyncTime(DateTime dateTime) async {
    // Local storage
    return const Right(null);
  }

  @override
  Future<Either<Failure, CompanyModel>> publicRegisterCompany({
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
    if (!await networkInfo.isConnected) {
      return const Left(NetworkFailure(message: 'No internet connection'));
    }
    try {
      final company = await remoteDataSource.publicRegisterCompany(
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
      return Right(company);
    } catch (e) {
      if (e is ValidationException) {
        return Left(ValidationFailure(message: e.message));
      }
      if (e is AuthException) {
        return Left(AuthFailure(message: e.message, code: e.statusCode));
      }
      if (e is ServerException) return Left(ServerFailure(message: e.message));
      return Left(failureOf(e));
    }
  }
}
