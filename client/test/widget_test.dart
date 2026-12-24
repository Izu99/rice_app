import 'package:flutter_test/flutter_test.dart';
import 'package:rice_mill_erp/core/constants/enums.dart';

void main() {
  test('an unknown role gets the fewest rights', () {
    final role = UserRole.fromString('something new');
    expect(role, UserRole.viewer);
    expect(role.canManageStock, isFalse);
    expect(role.canCreateTransactions, isFalse);
    expect(role.canManageUsers, isFalse);
  });

  test('only the platform admin manages companies', () {
    expect(
        UserRole.values.where((r) => r.canManageCompanies), [UserRole.admin]);
  });
}
