import 'package:flutter/material.dart';

import '../../../../core/constants/enums.dart';
import '../../../../core/constants/si_strings.dart';
import '../../../../core/network/api_service.dart';
import '../../../../core/shared_widgets/app_page_scaffold.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_text_styles.dart';
import '../../../../injection_container.dart';

const _path = '/companies/users';

String _roleName(UserRole role) => role == UserRole.company
    ? tr('හිමිකරු', 'Owner')
    : tr(role.sinhalaName, role.displayName);

String _roleRights(UserRole role) => switch (role) {
      UserRole.manager => tr('සියලු දෛනික වැඩ, තොග නිවැරදි කිරීම සහ මකා දැමීම',
          'Daily work, plus stock corrections, cancelling and deleting'),
      UserRole.operator => tr('මිලදී ගැනීම, විකිණීම, ගෙවීම්, කෙටීම සහ වියදම්',
          'Buying, selling, payments, milling and expenses'),
      _ => tr('බැලීම පමණි', 'Can only look'),
    };

class _Staff {
  final String id, name, phone;
  final UserRole role;
  final bool isActive;

  _Staff.fromJson(Map<String, dynamic> json)
      : id = json['id'] as String,
        name = json['name'] as String? ?? '',
        phone = json['phone'] as String? ?? '',
        role = UserRole.fromString(json['role'] as String? ?? ''),
        isActive = json['isActive'] as bool? ?? false;

  bool get isOwner => role == UserRole.company || role == UserRole.admin;
}

/// Where the owner adds staff logins, changes a role or turns one off.
class StaffScreen extends StatefulWidget {
  const StaffScreen({super.key});

  @override
  State<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends State<StaffScreen> {
  List<_Staff>? _staff;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final result = await sl<ApiService>().get(_path, useCache: false);
    if (!mounted) return;
    setState(() => result.fold((failure) => _error = failure.message, (r) {
          _error = null;
          _staff = [
            for (final row in r.data['users'] as List)
              _Staff.fromJson(row as Map<String, dynamic>)
          ];
        }));
  }

  Future<void> _edit([_Staff? person]) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: AppColors.white,
      builder: (_) => _StaffForm(person: person),
    );
    if (saved != true || !mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(tr('සුරැකිණි', 'Saved')),
      backgroundColor: AppColors.success,
      behavior: SnackBarBehavior.floating,
    ));
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final staff = _staff;
    return AppPageScaffold(
      title: tr('සේවක ගිණුම්', 'Staff accounts'),
      onRefresh: _load,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _edit,
        backgroundColor: AppColors.primary,
        foregroundColor: AppColors.white,
        icon: const Icon(Icons.person_add_alt_1_rounded),
        label: Text(tr('සේවකයෙක් එක් කරන්න', 'Add staff')),
      ),
      body: staff == null && _error == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
              children: [
                if (_error != null) ...[
                  Text(_error!,
                      style: AppTextStyles.bodyLarge
                          .copyWith(color: AppColors.error)),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton(
                      onPressed: _load,
                      child: Text(tr('නැවත උත්සාහ කරන්න', 'Try again')),
                    ),
                  ),
                ],
                for (final person in staff ?? const <_Staff>[])
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: _tile(person),
                  ),
              ],
            ),
    );
  }

  Widget _tile(_Staff person) {
    final muted = person.isActive ? null : AppColors.textHint;
    return Material(
      color: AppColors.white,
      borderRadius: BorderRadius.circular(16),
      clipBehavior: Clip.antiAlias,
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        leading: CircleAvatar(
          backgroundColor:
              person.isActive ? AppColors.primary : AppColors.textHint,
          foregroundColor: AppColors.white,
          child: Text(person.name.isEmpty
              ? '?'
              : person.name.characters.first.toUpperCase()),
        ),
        title: Text(
          person.name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: AppTextStyles.titleMedium
              .copyWith(fontWeight: FontWeight.bold, color: muted),
        ),
        subtitle: Text(
          [
            _roleName(person.role),
            if (person.phone.isNotEmpty) person.phone,
            if (!person.isActive) tr('අක්‍රියයි', 'Turned off'),
          ].join(' · '),
          style: AppTextStyles.bodyMedium
              .copyWith(color: muted ?? AppColors.textPrimary),
        ),
        // Owners change their own account on the profile page
        trailing: person.isOwner ? null : const Icon(Icons.chevron_right),
        onTap: person.isOwner ? null : () => _edit(person),
      ),
    );
  }
}

class _StaffForm extends StatefulWidget {
  final _Staff? person;

  const _StaffForm({this.person});

  @override
  State<_StaffForm> createState() => _StaffFormState();
}

class _StaffFormState extends State<_StaffForm> {
  final _form = GlobalKey<FormState>();
  late final _name = TextEditingController(text: widget.person?.name);
  late final _phone = TextEditingController(text: widget.person?.phone);
  final _password = TextEditingController();
  late UserRole _role = widget.person?.role ?? UserRole.operator;
  late bool _isActive = widget.person?.isActive ?? true;
  bool _hidden = true;
  bool _saving = false;
  String? _error;

  bool get _isNew => widget.person == null;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_saving || !_form.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    final data = {
      'name': _name.text.trim(),
      'phone': _phone.text.trim(),
      'role': _role.value,
      if (_password.text.isNotEmpty) 'password': _password.text,
      if (!_isNew) 'isActive': _isActive,
    };
    final api = sl<ApiService>();
    final result = _isNew
        ? await api.post(_path, data: data)
        : await api.put('$_path/${widget.person!.id}', data: data);
    if (!mounted) return;
    result.fold(
      (failure) => setState(() {
        _saving = false;
        _error = failure.message;
      }),
      (_) => Navigator.pop(context, true),
    );
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
          20, 24, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: Form(
        key: _form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              _isNew
                  ? tr('නව සේවක ගිණුමක්', 'New staff account')
                  : tr('සේවක ගිණුම වෙනස් කරන්න', 'Change staff account'),
              style: AppTextStyles.titleLarge
                  .copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 20),
            TextFormField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.next,
              decoration: InputDecoration(labelText: tr('නම', 'Name')),
              validator: (v) => (v ?? '').trim().isEmpty
                  ? tr('නම ඇතුළත් කරන්න', 'Enter a name')
                  : null,
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              textInputAction: TextInputAction.next,
              decoration: InputDecoration(
                labelText: tr('දුරකථන අංකය', 'Phone number'),
                helperText:
                    tr('මෙයින් ඇතුළු වේ', 'They log in with this number'),
              ),
              validator: (v) =>
                  (v ?? '').replaceAll(RegExp(r'\D'), '').length < 9
                      ? tr('නිවැරදි අංකයක් ඇතුළත් කරන්න',
                          'Enter a correct phone number')
                      : null,
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _password,
              obscureText: _hidden,
              autocorrect: false,
              enableSuggestions: false,
              decoration: InputDecoration(
                labelText: _isNew
                    ? tr('මුරපදය', 'Password')
                    : tr('නව මුරපදය', 'New password'),
                helperText: _isNew
                    ? tr('අවම අක්ෂර 8ක්', 'At least 8 characters')
                    : tr('වෙනස් නොකරන්නේ නම් හිස්ව තබන්න',
                        'Leave empty to keep the old one'),
                suffixIcon: IconButton(
                  icon: Icon(_hidden ? Icons.visibility : Icons.visibility_off),
                  tooltip: tr('පෙන්වන්න', 'Show'),
                  onPressed: () => setState(() => _hidden = !_hidden),
                ),
              ),
              validator: (v) => (v ?? '').length < 8 && (_isNew || v != '')
                  ? tr('අවම අක්ෂර 8ක්', 'At least 8 characters')
                  : null,
            ),
            const SizedBox(height: 20),
            Text(tr('කළ හැකි දේ', 'What they may do'),
                style: AppTextStyles.titleMedium
                    .copyWith(fontWeight: FontWeight.bold)),
            for (final role in const [
              UserRole.operator,
              UserRole.manager,
              UserRole.viewer
            ])
              ListTile(
                contentPadding: EdgeInsets.zero,
                selected: _role == role,
                selectedColor: AppColors.primary,
                leading: Icon(_role == role
                    ? Icons.check_circle_rounded
                    : Icons.circle_outlined),
                title: Text(_roleName(role)),
                subtitle: Text(_roleRights(role)),
                onTap: () => setState(() => _role = role),
              ),
            if (!_isNew)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _isActive,
                activeTrackColor: AppColors.primary,
                title: Text(tr('ඇතුළු විය හැක', 'Can log in')),
                subtitle: Text(tr('අක්‍රිය කළ විගස ඔවුන් ඉවත් වේ',
                    'Turning this off logs them out at once')),
                onChanged: (v) => setState(() => _isActive = v),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_error!,
                    style: AppTextStyles.bodyMedium
                        .copyWith(color: AppColors.error)),
              ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _saving ? null : _save,
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.primary,
                minimumSize: const Size.fromHeight(52),
              ),
              child: _saving
                  ? const SizedBox.square(
                      dimension: 22,
                      child: CircularProgressIndicator(
                          strokeWidth: 2, color: AppColors.white))
                  : Text(tr('සුරකින්න', 'Save')),
            ),
          ],
        ),
      ),
    );
  }
}
