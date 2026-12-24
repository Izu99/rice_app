import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../data/models/company_model.dart';
import '../../data/models/user_model.dart';
import '../../domain/entities/user_entity.dart';

/// The one place where the login lives: the token in the phone's encrypted
/// storage, the user and company as plain cached data.
class TokenStorage {
  final FlutterSecureStorage _secure;
  final SharedPreferences _prefs;

  static const String _tokenKey = 'auth_token';
  static const String _userKey = 'cached_user';
  static const String _companyKey = 'cached_company';
  static const String _identifierKey = 'saved_identifier';

  static const _androidOptions = AndroidOptions(
    encryptedSharedPreferences: true,
  );

  // Encrypted storage is slow and the token is needed for every request.
  String? _token;
  bool _loaded = false;

  TokenStorage(this._prefs)
      : _secure = const FlutterSecureStorage(aOptions: _androidOptions) {
    // Older versions also kept the token here, readable without a key.
    _prefs.remove(_tokenKey);
  }

  Future<void> saveToken(String token) async {
    _token = token;
    _loaded = true;
    await _secure.write(key: _tokenKey, value: token);
  }

  Future<String?> getToken() async {
    if (_loaded) return _token;
    String? stored;
    try {
      stored = await _secure.read(key: _tokenKey);
    } catch (e) {
      // The phone lost the key (restored backup, reset lock): log in again.
      debugPrint('Stored login cannot be read: $e');
      await clearToken();
    }
    if (!_loaded) {
      _token = stored;
      _loaded = true;
    }
    return _token;
  }

  Future<void> clearToken() async {
    _token = null;
    _loaded = true;
    try {
      await _secure.delete(key: _tokenKey);
    } catch (e) {
      debugPrint('Stored login cannot be removed: $e');
    }
  }

  Future<void> saveUser(UserEntity user) =>
      _prefs.setString(_userKey, jsonEncode(UserModel.fromEntity(user).toJson()));

  UserEntity? getUser() {
    final json = _prefs.getString(_userKey);
    if (json == null) return null;
    try {
      return UserModel.fromJson(jsonDecode(json)).toEntity();
    } catch (_) {
      return null;
    }
  }

  Future<void> saveCompany(CompanyModel company) =>
      _prefs.setString(_companyKey, jsonEncode(company.toJson()));

  CompanyModel? getCompany() {
    final json = _prefs.getString(_companyKey);
    if (json == null) return null;
    try {
      return CompanyModel.fromJson(jsonDecode(json));
    } catch (_) {
      return null;
    }
  }

  /// The email or phone of "remember me". The password is never kept.
  String? get savedIdentifier => _prefs.getString(_identifierKey);

  Future<void> saveIdentifier(String? identifier) => identifier == null
      ? _prefs.remove(_identifierKey)
      : _prefs.setString(_identifierKey, identifier);

  /// Forget the login. The remembered email or phone stays.
  Future<void> clearAll() async {
    await clearToken();
    await _prefs.remove(_userKey);
    await _prefs.remove(_companyKey);
  }
}
